import { fail, send, jsonBody, rawBody, siteUrl, esc } from '../lib/http.js';
import { str, int } from '../lib/validate.js';
import { limit } from '../lib/ratelimit.js';
import { loadCatalog, normaliseItems, priceCart, resolveFulfilment } from '../lib/pricing.js';
import { checkout, startPayment, readOrder, reconcile, applyResult } from '../lib/orders.js';
import * as payments from '../lib/payments.js';
import { queue, flush } from '../lib/notify.js';
import { getSettings } from '../settings.js';
import { safeEqual } from '../lib/auth.js';

export function publicCatalog(c) {
  const s = c.settings;
  return {
    products: c.products.map((p) => ({
      id: p.id, slug: p.slug, name: p.name, category: p.category, image: p.image, accent: p.accent, status: p.status, variants: p.variants,
    })),
    fruits: c.fruits, mix: c.mix, dates: c.dates, zones: c.zones,
    store: {
      whatsapp: s.whatsapp, orderingOpen: s.ordering_open, maxQty: s.max_qty_per_line,
      pickupLocation: s.pickup_location, payment: payments.providerName(),
    },
  };
}

const CATEGORIES = { 'fruit-suggestion': 'Fruit suggestion', flavour: 'New flavour request', order: 'Feedback on an order', availability: 'Interest in an unavailable drink', other: 'Something else' };

// Analytics: only these event names and these non-personal properties are stored.
const EVENTS = new Set(['view_item_list', 'view_item', 'add_to_cart', 'remove_from_cart', 'custom_mix_started', 'fruit_selected',
  'custom_mix_completed', 'begin_checkout', 'add_payment_info', 'payment_failed', 'whatsapp_click', 'fruit_suggestion']);
const PROPS = new Set(['item', 'kind', 'qty', 'value', 'fruit', 'place']);

export async function publicRoutes({ db, req, res, path, url }) {
  const { method } = req;

  if (method === 'GET' && path === '/api/catalog') return send(res, 200, publicCatalog(await loadCatalog(db)));

  if (method === 'POST' && path === '/api/quote') {
    await limit(db, req, 'quote', 120, 60);
    const body = await jsonBody(req);
    const catalog = await loadCatalog(db);
    const cart = priceCart(catalog, normaliseItems(body.items));
    let fulfilment = null; let fulfilmentError = null; let fee = 0;
    if (body.fulfilment?.date) {
      try { const r = resolveFulfilment(catalog, body.fulfilment, cart.bottles); fee = r.fee; fulfilment = { ...r.date, zone: r.zone?.name || '' }; }
      catch (err) { if (!err.status) throw err; fulfilmentError = err.message; }
    }
    return send(res, 200, { lines: cart.lines, subtotal: cart.subtotal, bottles: cart.bottles, ok: cart.ok, fee, total: cart.subtotal + fee, fulfilment, fulfilmentError });
  }

  if (method === 'POST' && path === '/api/checkout') {
    await limit(db, req, 'checkout', 12, 600);
    const body = await jsonBody(req);
    return send(res, 200, await checkout(db, body, siteUrl(req)));
  }

  const orderMatch = path.match(/^\/api\/orders\/(ED-[A-Z0-9]{8})(\/refresh|\/pay)?$/);
  if (orderMatch) {
    const [, reference, action] = orderMatch;
    await limit(db, req, 'order', 60, 300);
    const token = req.headers['x-order-token'];
    await readOrder(db, reference, token); // authorise before doing anything
    if (method === 'GET' && !action) return send(res, 200, await readOrder(db, reference, token));
    if (method === 'POST' && action === '/refresh') {
      await reconcile(db, reference);
      await flush(db);
      return send(res, 200, await readOrder(db, reference, token));
    }
    if (method === 'POST' && action === '/pay') {
      return send(res, 200, { paymentUrl: await startPayment(db, reference, siteUrl(req), token) });
    }
  }

  if (method === 'POST' && path === '/api/webhooks/paystack') {
    const raw = await rawBody(req, 500_000);
    if (!payments.validWebhook(req.headers, raw)) fail(401, 'Invalid signature.');
    let event; try { event = JSON.parse(raw.toString('utf8')); } catch { fail(400, 'Invalid body.'); }
    if (event?.event === 'charge.success' && typeof event.data?.reference === 'string') {
      const [pay] = await db.query("SELECT reference, provider FROM payments WHERE reference = $1 AND provider = 'paystack'", [event.data.reference]);
      if (pay) {
        // The webhook is only a prompt: the amount and status come from the verify call.
        const result = await payments.verify('paystack', pay.reference);
        if (result.state === 'pending') fail(503, 'Not verifiable yet.'); // Paystack will retry.
        await applyResult(db, pay.reference, result);
        await flush(db);
      }
    }
    return send(res, 200, { received: true });
  }

  if (method === 'GET' && path === '/api/cron/reconcile') {
    const secret = process.env.CRON_SECRET;
    if (!secret || !safeEqual(req.headers.authorization || '', `Bearer ${secret}`)) fail(401, 'Not allowed.');
    const rows = await db.query(
      `SELECT DISTINCT o.reference FROM orders o JOIN payments p ON p.order_id = o.id
       WHERE p.status = 'pending' AND p.created_at > now() - interval '3 days' LIMIT 50`);
    for (const r of rows) await reconcile(db, r.reference).catch(() => {});
    await db.query("DELETE FROM sessions WHERE expires_at < now()");
    await db.query("DELETE FROM rate_limits WHERE window_start < now() - interval '1 day'");
    await flush(db);
    return send(res, 200, { checked: rows.length });
  }

  if (method === 'POST' && path === '/api/feedback') {
    await limit(db, req, 'feedback', 6, 600);
    const body = await jsonBody(req);
    if (body.website) return send(res, 200, { ok: true }); // honeypot
    const category = Object.hasOwn(CATEGORIES, body.category) ? body.category : fail(422, 'Choose what this is about.', { category: 'Choose a topic.' });
    const message = str(body.message, 'message', { min: 4, max: 1500, label: 'Message' });
    const name = str(body.name, 'name', { max: 80, label: 'Name' });
    const contact = str(body.contact, 'contact', { max: 120, label: 'Contact' });
    await db.tx(async (q) => {
      const [row] = await q.query('INSERT INTO feedback (category,message,name,contact) VALUES ($1,$2,$3,$4) RETURNING id', [category, message, name, contact]);
      const s = await getSettings(q);
      await queue(q, `feedback-${row.id}`, s.owner_email, `Customer feedback: ${CATEGORIES[category]}`, `${message}\n\nFrom: ${name || 'not given'}\nContact: ${contact || 'not given'}`);
    });
    await flush(db);
    return send(res, 200, { ok: true });
  }

  if (method === 'POST' && path === '/api/events') {
    await limit(db, req, 'events', 200, 300);
    const body = await jsonBody(req, 2000);
    if (EVENTS.has(body.name)) {
      const props = {};
      for (const [k, v] of Object.entries(body.props || {})) {
        if (PROPS.has(k) && (typeof v === 'number' || (typeof v === 'string' && /^[a-z0-9 +_-]{0,60}$/i.test(v) && !/\d{7,}/.test(v)))) props[k] = v;
      }
      await db.query('INSERT INTO events (name, props, device) VALUES ($1,$2::jsonb,$3)', [body.name, JSON.stringify(props), body.device === 'mobile' ? 'mobile' : 'desktop']);
    }
    res.statusCode = 204; return res.end();
  }

  const media = path.match(/^\/api\/media\/(\d{1,9})$/);
  if (method === 'GET' && media) {
    const [m] = await db.query('SELECT * FROM media WHERE id = $1', [int(media[1], 'id')]);
    if (!m) fail(404, 'Not found.');
    return send(res, 200, Buffer.from(m.data, 'base64'), m.mime, { 'Cache-Control': 'public, max-age=31536000, immutable' });
  }

  // Local test payment page. Unreachable unless the sandbox provider is active (never in production).
  const sandbox = path.match(/^\/sandbox-pay\/(ED-[A-Z0-9]{8}-\d+)$/);
  if (sandbox && payments.providerName() === 'sandbox') {
    const ref = sandbox[1];
    const [p] = await db.query('SELECT p.*, o.total_kobo FROM payments p JOIN orders o ON o.id = p.order_id WHERE p.reference = $1', [ref]);
    const back = url.searchParams.get('return') || '';
    if (!p || !back.startsWith(`${siteUrl(req)}/order/`)) fail(404, 'Not found.');
    if (method === 'POST') {
      const form = new URLSearchParams((await rawBody(req, 1000)).toString());
      const outcome = form.get('outcome');
      if (outcome === 'success') payments.sandboxResults.set(ref, { state: 'success', amount: p.amount_kobo, currency: 'NGN', reference: ref });
      if (outcome === 'failed') payments.sandboxResults.set(ref, { state: 'failed' });
      res.statusCode = 303; res.setHeader('Location', back); return res.end();
    }
    return send(res, 200, `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Test payment</title><link rel="stylesheet" href="/css/site.css">
<body class="plain"><main class="wrap narrow section"><p class="eyebrow">Test mode</p><h1 class="h2">No real money moves here</h1><p>This stands in for the payment page while you try the site on your own computer.</p><p><strong>${esc(ref)}</strong></p>
<form method="post" class="row"><button class="btn" name="outcome" value="success">Simulate successful payment</button><button class="btn btn-outline" name="outcome" value="failed">Simulate failed payment</button><button class="btn btn-outline" name="outcome" value="pending">Leave without paying</button></form></main></body></html>`, 'text/html; charset=utf-8');
  }

  return false;
}
