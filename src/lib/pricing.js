// The only place money is calculated. All amounts are integer kobo. The browser's
// numbers are never trusted: every quote and checkout is recalculated from the database.
import { fail } from './http.js';
import { int } from './validate.js';
import { getSettings } from '../settings.js';
import { upcomingDates } from './schedule.js';

const HELD = `(o.payment_status = 'awaiting' AND o.fulfilment_status <> 'cancelled' AND o.hold_expires_at > now())`;

/** Bottles reserved by live, unpaid orders, per variant and per fruit. */
export async function heldStock(q, excludeOrderId = 0) {
  const rows = await q.query(
    `SELECT i.kind, i.variant_id, i.fruit_ids, i.quantity FROM order_items i JOIN orders o ON o.id = i.order_id
     WHERE ${HELD} AND o.id <> $1`, [excludeOrderId]);
  const variants = new Map(); const fruits = new Map();
  for (const r of rows) {
    if (r.kind === 'product') variants.set(r.variant_id, (variants.get(r.variant_id) || 0) + r.quantity);
    else for (const f of r.fruit_ids) fruits.set(f, (fruits.get(f) || 0) + r.quantity);
  }
  return { variants, fruits };
}

/** Bottles already promised per "optionDay": live holds plus paid orders that took their slot. */
export async function bookedCapacity(q, excludeOrderId = 0) {
  const rows = await q.query(
    `SELECT o.option_id, o.fulfil_date, sum(i.quantity)::int AS n FROM orders o JOIN order_items i ON i.order_id = o.id
     WHERE o.id <> $1 AND o.fulfil_date >= (now() - interval '2 days')::date
       AND (${HELD} OR (o.payment_status = 'paid' AND o.stock_committed AND o.fulfilment_status <> 'cancelled'))
     GROUP BY o.option_id, o.fulfil_date`, [excludeOrderId]);
  return new Map(rows.map((r) => [`${r.option_id}:${r.fulfil_date}`, r.n]));
}

export async function loadCatalog(q, now = Date.now()) {
  const settings = await getSettings(q);
  const [products, variants, fruits, mixSizes, options, blackouts, zones] = [
    await q.query('SELECT * FROM products WHERE enabled ORDER BY sort, id'),
    await q.query('SELECT * FROM variants WHERE enabled ORDER BY sort, price_kobo, id'),
    await q.query('SELECT * FROM fruits ORDER BY sort, id'),
    await q.query('SELECT * FROM mix_sizes WHERE enabled ORDER BY sort, price_kobo, id'),
    await q.query('SELECT * FROM fulfilment_options WHERE enabled ORDER BY id'),
    await q.query('SELECT day FROM blackouts'),
    await q.query('SELECT * FROM zones WHERE enabled ORDER BY name'),
  ];
  const held = await heldStock(q);
  const booked = await bookedCapacity(q);
  const withRemaining = (d) => ({
    ...d, remaining: d.capacity == null ? null : Math.max(0, d.capacity - (booked.get(`${d.optionId}:${d.date}`) || 0)),
  });
  const usable = options.filter((o) => o.method === 'pickup' || zones.length);
  const dates = upcomingDates(usable, blackouts.map((b) => b.day), now);

  for (const p of products) {
    p.variants = variants.filter((v) => v.product_id === p.id).map((v) => {
      const available = v.stock == null ? null : Math.max(0, v.stock - (held.variants.get(v.id) || 0));
      return { id: v.id, size: v.size_label, price: v.price_kobo, available, inStock: available == null || available > 0 };
    });
    p.status = !p.variants.length ? 'unpriced' : p.variants.some((v) => v.inStock) ? 'available' : 'sold-out';
  }
  const fruitList = fruits.map((f) => {
    const available = f.stock == null ? null : Math.max(0, f.stock - (held.fruits.get(f.id) || 0));
    return {
      id: f.id, slug: f.slug, name: f.name, image: f.image, accent: f.accent, surcharge: f.surcharge_kobo,
      available, selectable: f.enabled && (available == null || available > 0),
    };
  });
  return {
    settings,
    products,
    fruits: fruitList,
    mix: {
      enabled: settings.mix_enabled, min: settings.mix_min, max: settings.mix_max,
      sizes: mixSizes.map((s) => ({ id: s.id, size: s.size_label, price: s.price_kobo })),
    },
    dates: { open: dates.open.map(withRemaining), upcoming: dates.upcoming },
    zones: zones.map((z) => ({ id: z.id, name: z.name, fee: z.fee_kobo })),
  };
}

export function normaliseItems(items) {
  if (!Array.isArray(items) || items.length === 0) fail(422, 'Your cart is empty.');
  if (items.length > 30) fail(422, 'That cart has too many different items.');
  return items.map((it) => {
    if (it?.kind === 'product') return { kind: 'product', variantId: int(it.variantId, 'variantId', { min: 1 }), qty: int(it.qty, 'qty', { min: 1, max: 1000, label: 'Quantity' }) };
    if (it?.kind === 'mix') {
      if (!Array.isArray(it.fruitIds) || it.fruitIds.length > 20) fail(422, 'Choose the fruits for your mix.');
      const fruitIds = [...new Set(it.fruitIds.map((f) => int(f, 'fruitIds', { min: 1 })))].sort((a, b) => a - b);
      return { kind: 'mix', sizeId: int(it.sizeId, 'sizeId', { min: 1 }), fruitIds, qty: int(it.qty, 'qty', { min: 1, max: 1000, label: 'Quantity' }) };
    }
    return fail(422, 'One of the cart items is not valid.');
  });
}

/** Price a cart against the catalog. Each line carries its own `error` when it cannot be bought. */
export function priceCart(catalog, items) {
  const used = new Map();
  const take = (key, qty) => { const n = (used.get(key) || 0) + qty; used.set(key, n); return n; };
  const max = catalog.settings.max_qty_per_line;
  const lines = items.map((it, index) => {
    const line = { index, ...it, name: '', size: '', fruitNames: '', unitPrice: 0, total: 0, image: '', error: null };
    if (it.kind === 'product') {
      const product = catalog.products.find((p) => p.variants.some((v) => v.id === it.variantId));
      const variant = product?.variants.find((v) => v.id === it.variantId);
      if (!variant) { line.name = 'Unavailable drink'; line.error = 'This drink or size is no longer available. Please remove it.'; return line; }
      Object.assign(line, { name: product.name, size: variant.size, unitPrice: variant.price, image: product.image, slug: product.slug, accent: product.accent });
      const wanted = take(`v${variant.id}`, it.qty);
      if (variant.available != null && wanted > variant.available) {
        line.error = variant.available === 0 ? 'Sold out. Please remove it.' : `Only ${variant.available} left. Lower the quantity.`;
      }
    } else {
      const { mix } = catalog;
      const size = mix.sizes.find((s) => s.id === it.sizeId);
      const chosen = it.fruitIds.map((id) => catalog.fruits.find((f) => f.id === id));
      line.name = 'Custom fruit mix';
      line.fruitNames = chosen.map((f) => f?.name || 'Unavailable fruit').join(' + ');
      if (!mix.enabled || !size) { line.error = 'This mix size is no longer available. Please build it again.'; return line; }
      line.size = size.size;
      const gone = chosen.filter((f) => !f?.selectable);
      if (gone.length) line.error = `${gone.map((f) => f?.name || 'A fruit').join(', ')} is no longer available. Edit this mix to swap it.`;
      else if (chosen.length < mix.min || chosen.length > mix.max) line.error = `A mix needs ${mix.min === mix.max ? mix.min : `${mix.min} to ${mix.max}`} fruits. Please edit it.`;
      line.unitPrice = size.price + chosen.reduce((sum, f) => sum + (f?.surcharge || 0), 0);
      line.image = chosen[0]?.image || '';
      for (const f of chosen) {
        if (!f || f.available == null) continue;
        if (take(`f${f.id}`, it.qty) > f.available && !line.error) line.error = `Only enough ${f.name.toLowerCase()} for ${f.available} more bottles.`;
      }
    }
    if (!line.error && it.qty > max) line.error = `The most you can order of one item is ${max}.`;
    line.total = line.unitPrice * it.qty;
    return line;
  });
  return {
    lines,
    subtotal: lines.reduce((s, l) => s + (l.error ? 0 : l.total), 0),
    bottles: items.reduce((s, i) => s + i.qty, 0),
    ok: lines.every((l) => !l.error),
  };
}

/** Resolve the chosen date, method and delivery zone, or explain why it cannot be used. */
export function resolveFulfilment(catalog, f, bottles) {
  const date = catalog.dates.open.find((d) => d.optionId === Number(f?.optionId) && d.date === f?.date);
  if (!date) fail(409, 'That date is no longer open for orders. Please choose another.', { date: 'Choose an open date.' });
  if (date.remaining != null && bottles > date.remaining) {
    fail(409, date.remaining === 0 ? 'That date is fully booked. Please choose another.' : `Only ${date.remaining} bottles can still be prepared for that date.`, { date: 'Not enough capacity.' });
  }
  let zone = null;
  if (date.method === 'delivery') {
    zone = catalog.zones.find((z) => z.id === Number(f.zoneId));
    if (!zone) fail(422, 'Choose your delivery area.', { zoneId: 'Choose a delivery area.' });
  }
  return { date, zone, fee: zone ? zone.fee : 0 };
}
