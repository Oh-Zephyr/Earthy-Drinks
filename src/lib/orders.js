import { randomInt } from 'node:crypto';
import { lockOrders } from '../db.js';
import { fail } from './http.js';
import { str, nigerianPhone, EMAIL } from './validate.js';
import { sha256, safeEqual } from './auth.js';
import { loadCatalog, normaliseItems, priceCart, resolveFulfilment, heldStock, bookedCapacity } from './pricing.js';
import * as payments from './payments.js';
import { queue } from './notify.js';
import { getSettings } from '../settings.js';
import { naira, longDate } from '../format.js';

const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const newReference = () => `ED-${Array.from({ length: 8 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('')}`;

function customerFrom(body, method) {
  const c = body.customer || {};
  const errors = {};
  const name = str(c.name, 'name', { max: 80, label: 'Name' });
  const phone = nigerianPhone(c.phone);
  const email = str(c.email, 'email', { max: 120, label: 'Email' }).toLowerCase();
  const address = method === 'delivery' ? str(c.address, 'address', { max: 300, label: 'Delivery address' }) : '';
  const notes = str(c.notes, 'notes', { max: 500, label: 'Order notes' });
  if (name.length < 2) errors.name = 'Enter your full name.';
  if (!phone) errors.phone = 'Enter a Nigerian phone number, e.g. 0801 234 5678.';
  if (!EMAIL.test(email)) errors.email = 'Enter an email address. The payment receipt goes there.';
  if (method === 'delivery' && address.length < 8) errors.address = 'Enter the full delivery address.';
  if (Object.keys(errors).length) fail(422, 'Please check the highlighted details.', errors);
  return { name, phone, email, address, notes };
}

/**
 * Create (or safely re-use) an order and start its payment. The idempotency key is made by the
 * browser per checkout attempt and doubles as the secret that opens the order page.
 */
export async function checkout(db, body, siteOrigin) {
  const provider = payments.providerName();
  if (!provider) fail(503, 'Online payment is not switched on yet. Please send your order on WhatsApp.');
  const key = str(body.idempotencyKey, 'idempotencyKey', { min: 32, max: 80, label: 'Checkout key' });
  if (!/^[A-Za-z0-9_-]+$/.test(key)) fail(422, 'Please refresh the page and try again.');
  const items = normaliseItems(body.items);
  if (body.replacesKey && body.replacesKey !== key) await releaseHold(db, body.replacesKey);
  const requestHash = sha256(JSON.stringify([items, body.fulfilment, body.customer]));

  const order = await db.tx(async (q) => {
    await lockOrders(q);
    const [existing] = await q.query('SELECT * FROM orders WHERE idempotency_key = $1', [sha256(key)]);
    if (existing) {
      if (existing.request_hash !== requestHash) fail(409, 'Your order changed. Please review it and pay again.', { code: 'changed' });
      return existing;
    }
    const catalog = await loadCatalog(q);
    if (!catalog.settings.ordering_open) fail(409, 'Ordering is paused for now. Please check back soon.');
    const cart = priceCart(catalog, items);
    if (!cart.ok) fail(409, cart.lines.find((l) => l.error).error, { code: 'cart', lines: cart.lines });
    const { date, zone, fee } = resolveFulfilment(catalog, body.fulfilment, cart.bottles);
    const total = cart.subtotal + fee;
    // The customer saw a total. If prices moved since, make them look again before paying.
    if (body.expectedTotal !== total) fail(409, 'Prices or fees changed. Please review the new total.', { code: 'total', total });
    const customer = customerFrom(body, date.method);
    const [row] = await q.query(
      `INSERT INTO orders (reference, token_hash, customer_name, phone, email, address, notes, method, option_id, option_label, time_window,
         fulfil_date, zone_name, subtotal_kobo, delivery_fee_kobo, total_kobo, hold_expires_at, idempotency_key, request_hash)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16, now() + make_interval(mins => $17), $18,$19) RETURNING *`,
      [newReference(), sha256(key), customer.name, customer.phone, customer.email, customer.address, customer.notes, date.method,
        date.optionId, date.label, date.timeWindow, date.date, zone?.name || '', cart.subtotal, fee, total,
        catalog.settings.hold_minutes, sha256(key), requestHash]);
    for (const l of cart.lines) {
      await q.query(
        `INSERT INTO order_items (order_id,kind,variant_id,mix_size_id,fruit_ids,name,size_label,fruit_names,unit_price_kobo,quantity,line_total_kobo)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [row.id, l.kind, l.variantId ?? null, l.sizeId ?? null, l.fruitIds || [], l.name, l.size, l.fruitNames, l.unitPrice, l.qty, l.total]);
    }
    return row;
  });

  const url = await startPayment(db, order.reference, siteOrigin, key);
  return { reference: order.reference, token: key, paymentUrl: url };
}

/**
 * Start or resume payment for an order. Never opens a second charge while an earlier one could
 * still succeed: earlier attempts are verified first and a pending checkout link is re-used.
 */
export async function startPayment(db, reference, siteOrigin, token) {
  await reconcile(db, reference);
  const [order] = await db.query('SELECT * FROM orders WHERE reference = $1', [reference]);
  const orderUrl = `${siteOrigin}/order/${order.reference}/${encodeURIComponent(token)}`;
  if (order.payment_status !== 'awaiting') return orderUrl;
  if (order.fulfilment_status === 'cancelled') fail(409, 'This order was cancelled. Please place a new one.');

  const attempt = await db.tx(async (q) => {
    await lockOrders(q);
    const [o] = await q.query('SELECT * FROM orders WHERE id = $1', [order.id]);
    if (o.payment_status !== 'awaiting') return { url: orderUrl };
    const attempts = await q.query(
      "SELECT *, (created_at > now() - interval '30 seconds') AS fresh FROM payments WHERE order_id = $1 ORDER BY id", [o.id]);
    if (attempts.some((p) => p.status === 'mismatch')) fail(409, 'A payment for this order needs checking. Please contact us before paying again.');
    // Re-check that what is being paid for can still be made, then renew the hold.
    await assertStillAvailable(q, o);
    const settings = await getSettings(q);
    await q.query('UPDATE orders SET hold_expires_at = now() + make_interval(mins => $2), updated_at = now() WHERE id = $1', [o.id, settings.hold_minutes]);
    const provider = payments.providerName();
    if (!provider) fail(503, 'Online payment is not switched on.');
    const pending = attempts.filter((p) => p.status === 'pending' && p.provider === provider);
    const live = pending.find((p) => p.checkout_url);
    if (live) return { url: live.checkout_url };
    if (pending.some((p) => p.fresh)) fail(409, 'Your payment is already being started. Try again in a few seconds.');
    const payRef = `${o.reference}-${attempts.length + 1}`;
    await q.query('INSERT INTO payments (order_id, provider, reference, amount_kobo) VALUES ($1,$2,$3,$4)', [o.id, provider, payRef, o.total_kobo]);
    return { payRef, order: o };
  });
  if (attempt.url) return attempt.url;

  // The provider is called outside the database lock so a slow network never blocks other shoppers.
  let started;
  try {
    started = await payments.initialise({
      reference: attempt.payRef, amount: attempt.order.total_kobo, email: attempt.order.email,
      orderReference: attempt.order.reference, siteOrigin, callbackUrl: orderUrl,
    });
  } catch (err) {
    await db.query("UPDATE payments SET status = 'failed' WHERE reference = $1 AND status = 'pending'", [attempt.payRef]);
    throw err;
  }
  await db.query('UPDATE payments SET checkout_url = $2 WHERE reference = $1', [attempt.payRef, started.url]);
  return started.url;
}

/** Free the reservation of an unpaid order the shopper has replaced with an edited one. */
export async function releaseHold(db, key) {
  if (typeof key !== 'string' || key.length < 32 || key.length > 80) return;
  await db.query("UPDATE orders SET hold_expires_at = LEAST(hold_expires_at, now()), updated_at = now() WHERE idempotency_key = $1 AND payment_status = 'awaiting'", [sha256(key)]);
}

/** Throws unless stock, fruit, date and capacity still allow this order. */
export async function assertStillAvailable(q, order, { ignoreCutoff = false } = {}) {
  const items = await q.query('SELECT * FROM order_items WHERE order_id = $1', [order.id]);
  const held = await heldStock(q, order.id);
  const need = new Map();
  for (const i of items) {
    const keys = i.kind === 'product' ? [['v', i.variant_id]] : i.fruit_ids.map((f) => ['f', f]);
    for (const [t, id] of keys) need.set(`${t}${id}`, (need.get(`${t}${id}`) || 0) + i.quantity);
  }
  for (const [k, qty] of need) {
    const isVariant = k[0] === 'v'; const id = Number(k.slice(1));
    const [row] = await q.query(
      isVariant
        ? 'SELECT v.stock, (v.enabled AND p.enabled) AS enabled FROM variants v JOIN products p ON p.id = v.product_id WHERE v.id = $1'
        : 'SELECT stock, enabled FROM fruits WHERE id = $1', [id]);
    const taken = (isVariant ? held.variants : held.fruits).get(id) || 0;
    if (!row?.enabled || (row.stock != null && row.stock - taken < qty)) {
      fail(409, 'Part of this order is no longer available. Please start a new order or ask us on WhatsApp.');
    }
  }
  const [option] = await q.query('SELECT * FROM fulfilment_options WHERE id = $1', [order.option_id]);
  const bottles = items.reduce((s, i) => s + i.quantity, 0);
  const booked = (await bookedCapacity(q, order.id)).get(`${order.option_id}:${order.fulfil_date}`) || 0;
  if (option?.capacity_bottles != null && booked + bottles > option.capacity_bottles) fail(409, 'That date is now fully booked. Please start a new order.');
  if (!ignoreCutoff) {
    const catalog = await loadCatalog(q);
    if (!catalog.dates.open.some((d) => d.optionId === order.option_id && d.date === order.fulfil_date)) {
      fail(409, 'Ordering for that date has closed. Please start a new order.');
    }
  }
}

/** Take stock for a paid order and queue low-stock alerts. Caller holds the order lock. */
export async function commitStock(q, order, direction = -1) {
  const settings = await getSettings(q);
  const items = await q.query('SELECT * FROM order_items WHERE order_id = $1', [order.id]);
  for (const i of items) {
    if (i.kind === 'product') {
      const [v] = await q.query(
        `UPDATE variants SET stock = GREATEST(0, stock + $2) WHERE id = $1 AND stock IS NOT NULL
         RETURNING id, stock, low_stock_threshold, size_label`, [i.variant_id, direction * i.quantity]);
      if (direction < 0 && v?.low_stock_threshold != null && v.stock <= v.low_stock_threshold) {
        await queue(q, `low-stock-${v.id}-${order.id}`, settings.owner_email, `Low stock: ${i.name} ${v.size_label}`,
          `${i.name} (${v.size_label}) has ${v.stock} left.`);
      }
    } else {
      for (const f of i.fruit_ids) await q.query('UPDATE fruits SET stock = GREATEST(0, stock + $2) WHERE id = $1 AND stock IS NOT NULL', [f, direction * i.quantity]);
    }
  }
  await q.query('UPDATE orders SET stock_committed = $2 WHERE id = $1', [order.id, direction < 0]);
}

async function flag(q, order, reason, settings, key) {
  await q.query(
    `UPDATE orders SET needs_review = true, review_reason = CASE WHEN review_reason = '' THEN $2 ELSE review_reason || ' ' || $2 END, updated_at = now() WHERE id = $1`,
    [order.id, reason]);
  await queue(q, `review-${key}`, settings.owner_email, `Check order ${order.reference}`, `Order ${order.reference} needs your attention.\n\n${reason}`);
}

/** Apply a verified provider result exactly once. Safe to call any number of times. */
export async function applyResult(db, paymentReference, result) {
  await db.tx(async (q) => {
    await lockOrders(q);
    const [pay] = await q.query('SELECT * FROM payments WHERE reference = $1', [paymentReference]);
    if (!pay || ['success', 'duplicate', 'mismatch'].includes(pay.status)) return;
    const [order] = await q.query('SELECT * FROM orders WHERE id = $1', [pay.order_id]);
    const settings = await getSettings(q);
    if (result.state === 'failed') {
      await q.query("UPDATE payments SET status = 'failed', verified_at = now() WHERE id = $1", [pay.id]);
      return;
    }
    if (result.state !== 'success') return;
    const setStatus = (s) => q.query('UPDATE payments SET status = $2, verified_at = now() WHERE id = $1', [pay.id, s]);
    if (result.amount !== order.total_kobo || result.currency !== order.currency || result.reference !== pay.reference) {
      await setStatus('mismatch');
      await flag(q, order, `A payment (${pay.reference}) did not match this order's amount or currency. Check it in the payment dashboard.`, settings, pay.reference);
      return;
    }
    if (order.payment_status !== 'awaiting') {
      await setStatus('duplicate');
      await flag(q, order, `A second successful payment (${pay.reference}) arrived. Refund it from the payment dashboard.`, settings, pay.reference);
      return;
    }
    await setStatus('success');
    const [{ late }] = await q.query('SELECT (hold_expires_at <= now()) AS late FROM orders WHERE id = $1', [order.id]);
    await q.query("UPDATE orders SET payment_status = 'paid', paid_at = now(), updated_at = now() WHERE id = $1", [order.id]);
    if (late || order.fulfilment_status === 'cancelled') {
      await flag(q, order, late
        ? 'Payment arrived after the reservation expired. Confirm you can still make it, or refund.'
        : 'Payment arrived for a cancelled order. Refund it or reinstate the order.', settings, pay.reference);
    } else {
      await commitStock(q, order);
    }
    await q.query("INSERT INTO events (name, props, dedupe_key) VALUES ('purchase', $1::jsonb, $2) ON CONFLICT (dedupe_key) DO NOTHING",
      [JSON.stringify({ value: order.total_kobo }), `purchase-${order.id}`]);

    const items = await q.query('SELECT * FROM order_items WHERE order_id = $1 ORDER BY id', [order.id]);
    const list = items.map((i) => `${i.quantity} x ${i.name} (${i.size_label})${i.fruit_names ? `: ${i.fruit_names}` : ''}`).join('\n');
    const when = `${order.option_label}, ${longDate(order.fulfil_date)}${order.time_window ? `, ${order.time_window}` : ''}`;
    const isMix = items.some((i) => i.kind === 'mix');
    await queue(q, `owner-paid-${order.id}`, settings.owner_email, `${isMix ? 'Paid fruit mix preorder' : 'New paid order'} ${order.reference}`,
      `${order.customer_name}, ${order.phone}\n${when}\n\n${list}\n\nTotal paid: ${naira(order.total_kobo)}`);
    await queue(q, `customer-paid-${order.id}`, order.email, `Payment received for order ${order.reference}`,
      `Hello ${order.customer_name},\n\nWe have received your payment of ${naira(order.total_kobo)}.${late ? ' We are checking your date and will contact you.' : ''}\n\nOrder: ${order.reference}\n${when}\n\n${list}\n\nQuestions? WhatsApp https://wa.me/${settings.whatsapp}\n\nEarthy Drinks`);
  });
}

/** Verify every unresolved payment attempt for an order with the provider. */
export async function reconcile(db, reference) {
  const attempts = await db.query(
    `SELECT p.* FROM payments p JOIN orders o ON o.id = p.order_id
     WHERE o.reference = $1 AND p.status IN ('pending','failed') AND p.created_at > now() - interval '7 days' ORDER BY p.id`, [reference]);
  for (const p of attempts) {
    const result = await payments.verify(p.provider, p.reference);
    if (result.state !== 'pending' && !(p.status === 'failed' && result.state === 'failed')) await applyResult(db, p.reference, result);
  }
}

export async function readOrder(db, reference, token) {
  const [o] = await db.query('SELECT *, (hold_expires_at > now()) AS hold_live FROM orders WHERE reference = $1', [reference]);
  if (!o || !token || !safeEqual(sha256(String(token)), o.token_hash)) fail(404, 'We could not find that order.');
  const items = await db.query('SELECT * FROM order_items WHERE order_id = $1 ORDER BY id', [o.id]);
  const attempts = await db.query('SELECT status FROM payments WHERE order_id = $1 ORDER BY id DESC', [o.id]);
  let state = o.payment_status;
  if (o.fulfilment_status === 'cancelled' && state === 'awaiting') state = 'cancelled';
  else if (state === 'awaiting' && attempts[0]?.status === 'failed') state = 'failed';
  else if (state === 'awaiting' && attempts[0]?.status === 'mismatch') state = 'review';
  return {
    reference: o.reference, state, review: o.needs_review, fulfilmentStatus: o.fulfilment_status, holdLive: o.hold_live,
    method: o.method, label: o.option_label, date: o.fulfil_date, timeWindow: o.time_window, zone: o.zone_name,
    name: o.customer_name, subtotal: o.subtotal_kobo, fee: o.delivery_fee_kobo, total: o.total_kobo,
    items: items.map((i) => ({
      kind: i.kind, name: i.name, size: i.size_label, fruitNames: i.fruit_names, qty: i.quantity, total: i.line_total_kobo,
      reorder: i.kind === 'product' ? { kind: 'product', variantId: i.variant_id, qty: i.quantity }
        : { kind: 'mix', sizeId: i.mix_size_id, fruitIds: i.fruit_ids, qty: i.quantity },
    })),
  };
}
