import { fail, send, jsonBody, isProduction } from '../lib/http.js';
import { str, int, EMAIL } from '../lib/validate.js';
import { limit } from '../lib/ratelimit.js';
import { checkPassword, hashPassword, randomToken, sha256 } from '../lib/auth.js';
import { getSettings, saveSetting, DEFAULTS } from '../settings.js';
import { lockOrders } from '../db.js';
import { assertStillAvailable, commitStock, reconcile } from '../lib/orders.js';
import { providerName } from '../lib/payments.js';
import { emailConfigured, flush } from '../lib/notify.js';
import { loadCatalog } from '../lib/pricing.js';

const SESSION_HOURS = 12;
const DUMMY_HASH = await hashPassword(randomToken());
const cookieName = () => (isProduction() ? '__Host-ed_admin' : 'ed_admin');
const readCookie = (req, name) => String(req.headers.cookie || '').split(';').map((c) => c.trim().split('=')).find(([k]) => k === name)?.[1];
const setCookie = (res, value, maxAge) => res.setHeader('Set-Cookie',
  `${cookieName()}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${isProduction() ? '; Secure' : ''}`);

const audit = (q, user, action, entity = '', entityId = '', details = {}) => q.query(
  'INSERT INTO audit_log (actor, action, entity, entity_id, details) VALUES ($1,$2,$3,$4,$5::jsonb)',
  [user.email, action, entity, String(entityId), JSON.stringify(details)]);

// ---- Field types for the editable tables ----
const text = (max, { required = false } = {}) => (v, f) => str(v, f, { max, min: required ? 1 : 0 });
const number = (min, max, nullable = false) => (v, f) => int(v, f, { min, max, nullable });
const bool = (v) => v === true || v === 'true' || v === 'on';
const oneOf = (...list) => (v, f) => (list.includes(v) ? v : fail(422, `${f} is not valid.`));
const time = (v, f) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : fail(422, 'Enter a time such as 12:00.', { [f]: 'Use HH:MM.' }));
const date = (v, f) => (/^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) ? v : fail(422, 'Choose a date.', { [f]: 'Choose a date.' }));
const colour = (v, f) => (/^#[0-9a-fA-F]{6}$/.test(v) ? v : fail(422, 'Use a colour like #A8CB85.', { [f]: 'Use #RRGGBB.' }));
const image = (v, f) => {
  const s = str(v, f, { max: 200 });
  return s === '' || /^\/api\/media\/\d+$/.test(s) || /^\/img\/[a-z0-9/_-]+(\.svg)?$/.test(s) ? s : fail(422, 'Upload an image.', { [f]: 'Upload an image.' });
};
const slugify = (s) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'item';
const MONEY = [1, 100_000_000];

const RESOURCES = {
  products: {
    table: 'products', order: 'sort, id', slug: true, touch: true,
    fields: {
      name: text(80, { required: true }), category: oneOf('fruit-juice', 'tigernut', 'zobo', 'seasonal'), description: text(400),
      ingredients: text(400), allergens: text(400), storage: text(400), image, accent: colour, enabled: bool, featured: bool, sort: number(0, 9999),
    },
  },
  variants: {
    table: 'variants', order: 'product_id, sort, id',
    fields: { product_id: number(1, 1e9), size_label: text(40, { required: true }), price_kobo: number(...MONEY), stock: number(0, 100000, true), low_stock_threshold: number(0, 100000, true), enabled: bool, sort: number(0, 9999) },
  },
  fruits: {
    table: 'fruits', order: 'sort, id', slug: true,
    fields: { name: text(60, { required: true }), image, accent: colour, surcharge_kobo: number(0, 100_000_000), stock: number(0, 100000, true), enabled: bool, sort: number(0, 9999) },
  },
  'mix-sizes': { table: 'mix_sizes', order: 'sort, id', fields: { size_label: text(40, { required: true }), price_kobo: number(...MONEY), enabled: bool, sort: number(0, 9999) } },
  options: {
    table: 'fulfilment_options', order: 'weekday, id',
    fields: {
      method: oneOf('pickup', 'delivery'), label: text(80, { required: true }), weekday: number(0, 6), time_window: text(60),
      opens_days_before: number(0, 60, true), opens_time: time, cutoff_days_before: number(0, 30), cutoff_time: time,
      capacity_bottles: number(0, 100000, true), enabled: bool,
    },
  },
  blackouts: { table: 'blackouts', order: 'day', fields: { day: date, note: text(120) } },
  zones: { table: 'zones', order: 'name', fields: { name: text(80, { required: true }), fee_kobo: number(0, 100_000_000), enabled: bool } },
};

const SETTING_TYPES = Object.fromEntries(Object.entries(DEFAULTS).map(([k, v]) => [k, typeof v]));
function cleanSetting(key, value) {
  if (key === 'faqs') {
    if (!Array.isArray(value) || value.length > 20) fail(422, 'FAQs are not valid.');
    return value.map((f) => ({ q: str(f?.q, 'q', { min: 3, max: 160, label: 'Question' }), a: str(f?.a, 'a', { min: 3, max: 900, label: 'Answer' }) }));
  }
  if (key === 'mix_min' || key === 'mix_max') return int(value, key, { min: 1, max: 10 });
  if (key === 'hold_minutes') return int(value, key, { min: 10, max: 180, label: 'Reservation minutes' });
  if (key === 'max_qty_per_line') return int(value, key, { min: 1, max: 1000, label: 'Largest quantity' });
  if (SETTING_TYPES[key] === 'boolean') return bool(value);
  const s = str(value, key, { max: key.startsWith('policy_') ? 8000 : 300 });
  if (key.endsWith('_url') && s && !/^https:\/\/[^\s<>"']+$/.test(s)) fail(422, 'Links must start with https://', { [key]: 'Start with https://' });
  if (key.endsWith('email') && s && !EMAIL.test(s)) fail(422, 'Enter a valid email address.', { [key]: 'Not a valid email.' });
  if (key === 'whatsapp' && !/^\d{10,15}$/.test(s)) fail(422, 'WhatsApp number: digits only, with country code.', { whatsapp: 'e.g. 2349012704049' });
  return s;
}

function cleanRow(def, body, { partial }) {
  const out = {};
  for (const [name, check] of Object.entries(def.fields)) {
    if (!Object.hasOwn(body, name)) { if (partial) continue; if (check === bool) { out[name] = false; continue; } }
    const value = check(body[name], name);
    out[name] = value;
  }
  return out;
}

const ORDER_SELECT = `SELECT o.id, o.reference, o.payment_status, o.fulfilment_status, o.stock_committed, o.needs_review, o.review_reason,
  o.customer_name, o.phone, o.email, o.address, o.notes, o.method, o.option_label, o.time_window, o.fulfil_date, o.zone_name,
  o.subtotal_kobo, o.delivery_fee_kobo, o.total_kobo, o.paid_at, o.created_at, (o.hold_expires_at > now()) AS hold_live,
  (SELECT string_agg(i.quantity || ' x ' || i.name || ' (' || i.size_label || ')' || CASE WHEN i.fruit_names <> '' THEN ': ' || i.fruit_names ELSE '' END, '; ' ORDER BY i.id)
     FROM order_items i WHERE i.order_id = o.id) AS items,
  (SELECT string_agg(p.reference || ' ' || p.status, ', ' ORDER BY p.id) FROM payments p WHERE p.order_id = o.id) AS payment_refs
  FROM orders o`;

function orderFilter(params) {
  const where = []; const args = [];
  const add = (sql, v) => { args.push(v); where.push(sql.replace('?', `$${args.length}`)); };
  const view = params.get('view') || 'paid';
  if (view === 'paid') where.push("o.payment_status = 'paid'");
  if (view === 'awaiting') where.push("o.payment_status = 'awaiting'");
  if (view === 'review') where.push('o.needs_review');
  if (view === 'refunded') where.push("o.payment_status = 'refunded'");
  if (/^\d{4}-\d{2}-\d{2}$/.test(params.get('date') || '')) add('o.fulfil_date = ?', params.get('date'));
  const s = (params.get('search') || '').trim().slice(0, 80);
  if (s) { args.push(`%${s.replace(/[%_\\]/g, '\\$&')}%`); const n = `$${args.length}`; where.push(`(o.reference ILIKE ${n} OR o.customer_name ILIKE ${n} OR o.phone ILIKE ${n})`); }
  return { sql: where.length ? ` WHERE ${where.join(' AND ')}` : '', args };
}

// Spreadsheet programs run cells that start with = + - @ as formulas, so neutralise them.
export const csvCell = (v) => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; return `"${s.replace(/"/g, '""')}"`; };

export async function adminRoutes({ db, req, res, path, url }) {
  if (!path.startsWith('/api/admin/')) return false;
  const { method } = req;
  if (method !== 'GET') {
    // Cross-site forms cannot set a custom header, and the cookie is SameSite=Strict.
    if (req.headers['x-requested-with'] !== 'earthy-admin') fail(403, 'Request blocked.');
    const origin = req.headers.origin;
    if (origin && new URL(origin).host !== req.headers.host) fail(403, 'Request blocked.');
  }

  if (path === '/api/admin/login' && method === 'POST') {
    const body = await jsonBody(req);
    const email = str(body.email, 'email', { max: 120 }).toLowerCase();
    await limit(db, req, 'login-ip', 30, 900);
    await limit(db, req, 'login', 6, 900, email);
    const [user] = await db.query('SELECT * FROM users WHERE email = $1 AND active', [email]);
    const ok = await checkPassword(String(body.password || '').slice(0, 200), user?.password_hash || DUMMY_HASH);
    if (!user || !ok) fail(401, 'That email and password do not match.');
    const token = randomToken(32);
    await db.query(`INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1,$2, now() + interval '${SESSION_HOURS} hours')`, [sha256(token), user.id]);
    await audit(db, user, 'login');
    setCookie(res, token, SESSION_HOURS * 3600);
    return send(res, 200, { email: user.email, role: user.role });
  }

  const token = readCookie(req, cookieName());
  const [user] = token ? await db.query(
    'SELECT u.id, u.email, u.role FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = $1 AND s.expires_at > now() AND u.active', [sha256(token)]) : [];
  if (!user) fail(401, 'Please sign in.');
  const ownerOnly = () => { if (user.role !== 'owner') fail(403, 'Only the owner can do that.'); };
  const sub = path.slice('/api/admin/'.length);

  if (sub === 'me' && method === 'GET') return send(res, 200, { email: user.email, role: user.role });
  if (sub === 'logout' && method === 'POST') { await db.query('DELETE FROM sessions WHERE token_hash = $1', [sha256(token)]); setCookie(res, '', 0); return send(res, 200, { ok: true }); }
  if (sub === 'password' && method === 'POST') {
    const body = await jsonBody(req);
    await limit(db, req, 'password', 6, 900, user.email);
    const [row] = await db.query('SELECT password_hash FROM users WHERE id = $1', [user.id]);
    if (!(await checkPassword(String(body.current || ''), row.password_hash))) fail(422, 'Your current password is not right.', { current: 'Not right.' });
    const next = String(body.next || '');
    if (next.length < 12 || next.length > 200) fail(422, 'Use at least 12 characters.', { next: 'Use at least 12 characters.' });
    await db.query('UPDATE users SET password_hash = $2 WHERE id = $1', [user.id, await hashPassword(next)]);
    await db.query('DELETE FROM sessions WHERE user_id = $1 AND token_hash <> $2', [user.id, sha256(token)]);
    await audit(db, user, 'password-changed');
    return send(res, 200, { ok: true });
  }

  if (sub === 'overview' && method === 'GET') {
    const [counts] = await db.query(`SELECT
      count(*) FILTER (WHERE payment_status = 'paid' AND fulfilment_status NOT IN ('completed','cancelled'))::int AS to_fulfil,
      count(*) FILTER (WHERE payment_status = 'awaiting' AND hold_expires_at > now() AND fulfilment_status <> 'cancelled')::int AS awaiting,
      count(*) FILTER (WHERE needs_review)::int AS review,
      coalesce(sum(total_kobo) FILTER (WHERE payment_status = 'paid' AND paid_at > now() - interval '30 days'), 0)::bigint AS revenue30,
      count(*) FILTER (WHERE payment_status = 'paid' AND paid_at > now() - interval '30 days')::int AS paid30
      FROM orders`);
    const production = await db.query(`SELECT o.fulfil_date, o.option_label, i.name, i.size_label, i.fruit_names, sum(i.quantity)::int AS bottles
      FROM orders o JOIN order_items i ON i.order_id = o.id
      WHERE o.payment_status = 'paid' AND o.stock_committed AND o.fulfilment_status NOT IN ('completed','cancelled')
      GROUP BY 1,2,3,4,5 ORDER BY 1,3,4,5`);
    const lowStock = await db.query(`SELECT p.name, v.size_label, v.stock FROM variants v JOIN products p ON p.id = v.product_id
      WHERE v.enabled AND v.stock IS NOT NULL AND v.stock <= coalesce(v.low_stock_threshold, 0) ORDER BY v.stock`);
    const funnel = await db.query(`SELECT name, device, count(*)::int AS n FROM events WHERE at > now() - interval '30 days' GROUP BY 1,2`);
    const fruitDemand = await db.query(`SELECT props->>'fruit' AS fruit, count(*)::int AS n FROM events WHERE name = 'fruit_selected' AND at > now() - interval '30 days' AND props ? 'fruit' GROUP BY 1 ORDER BY 2 DESC LIMIT 8`);
    const [fb] = await db.query("SELECT count(*)::int AS n FROM feedback WHERE status = 'new'");
    const [mail] = await db.query("SELECT count(*) FILTER (WHERE status <> 'sent')::int AS waiting FROM notifications");
    const c = await loadCatalog(db);
    const s = c.settings;
    const sellable = c.products.filter((p) => p.variants.length);
    const checklist = [
      { label: 'Add approved sizes and prices for your drinks', done: sellable.length > 0, note: `${sellable.length} of ${c.products.length} visible drinks priced` },
      { label: 'Add mix bottle sizes and prices', done: c.mix.sizes.length > 0 },
      { label: 'Confirm the fruits available for mixes', done: c.fruits.filter((f) => f.selectable).length >= s.mix_min },
      { label: 'Confirm collection day, opening and cut-off times, and capacity (Schedule screen)', done: s.schedule_confirmed },
      { label: 'Add the collection point', done: Boolean(s.pickup_location) },
      { label: 'Add ingredients, allergens and storage for each drink', done: sellable.length > 0 && sellable.every((p) => p.ingredients && p.allergens && p.storage) },
      { label: 'Upload clean photos for every visible drink', done: c.products.every((p) => p.image) },
      { label: 'Publish privacy, terms, refund and collection policies', done: Boolean(s.policy_privacy && s.policy_terms && s.policy_refunds && s.policy_delivery) },
      { label: 'Connect a live Paystack account', done: providerName() === 'paystack' && String(process.env.PAYSTACK_SECRET_KEY).startsWith('sk_live_') },
      { label: 'Set the owner email and connect email sending', done: Boolean(s.owner_email) && emailConfigured() },
    ];
    return send(res, 200, { counts, production, lowStock, funnel, fruitDemand, newFeedback: fb.n, mail: { configured: emailConfigured(), waiting: mail.waiting }, payment: providerName(), checklist });
  }

  if (sub === 'orders' && method === 'GET') {
    const f = orderFilter(url.searchParams);
    return send(res, 200, await db.query(`${ORDER_SELECT}${f.sql} ORDER BY o.fulfil_date DESC, o.id DESC LIMIT 200`, f.args));
  }
  if (sub === 'orders.csv' && method === 'GET') {
    ownerOnly();
    const f = orderFilter(url.searchParams);
    const rows = await db.query(`${ORDER_SELECT}${f.sql} ORDER BY o.fulfil_date, o.id LIMIT 5000`, f.args);
    const cols = ['reference', 'fulfil_date', 'option_label', 'customer_name', 'phone', 'email', 'method', 'zone_name', 'address', 'items', 'total_naira', 'payment_status', 'fulfilment_status', 'payment_refs', 'notes'];
    // Local, spaced phone numbers stay text in a spreadsheet and keep their leading zero.
    const value = (r, c) => (c === 'total_naira' ? (r.total_kobo / 100).toFixed(2) : c === 'phone' ? r.phone.replace(/^\+234(\d{3})(\d{3})(\d{4})$/, '0$1 $2 $3') : r[c]);
    const csv = [cols.join(','), ...rows.map((r) => cols.map((c) => csvCell(value(r, c))).join(','))].join('\r\n');
    await audit(db, user, 'orders-exported', 'orders', '', { count: rows.length });
    return send(res, 200, `﻿${csv}`, 'text/csv; charset=utf-8', { 'Content-Disposition': 'attachment; filename="earthy-drinks-orders.csv"' });
  }
  const om = sub.match(/^orders\/(\d{1,9})\/(status|verify|accept|refund)$/);
  if (om && method === 'POST') {
    const id = Number(om[1]); const action = om[2];
    const body = await jsonBody(req);
    const [found] = await db.query('SELECT * FROM orders WHERE id = $1', [id]);
    if (!found) fail(404, 'Order not found.');
    if (action === 'verify') {
      await reconcile(db, found.reference);
      await audit(db, user, 'payment-rechecked', 'orders', found.reference);
    } else {
      if (action !== 'status') ownerOnly();
      await db.tx(async (q) => {
        await lockOrders(q);
        const [o] = await q.query('SELECT * FROM orders WHERE id = $1', [id]);
        if (action === 'status') {
          const next = oneOf('not_started', 'preparing', 'ready', 'out_for_delivery', 'completed', 'cancelled')(body.status, 'status');
          if (!['not_started', 'cancelled'].includes(next)) {
            if (o.payment_status !== 'paid') fail(409, 'This order has not been paid for.');
            if (!o.stock_committed) fail(409, 'Accept or refund this order before preparing it.');
          }
          if (next === 'cancelled') { ownerOnly(); if (o.stock_committed && o.fulfilment_status !== 'completed') await commitStock(q, o, 1); }
          if (o.fulfilment_status === 'cancelled' && next !== 'cancelled' && o.payment_status === 'paid') fail(409, 'Use "Accept order" to reinstate a cancelled paid order.');
          await q.query('UPDATE orders SET fulfilment_status = $2, updated_at = now() WHERE id = $1', [id, next]);
          await audit(q, user, 'order-status', 'orders', o.reference, { from: o.fulfilment_status, to: next });
        }
        if (action === 'accept') {
          if (o.payment_status !== 'paid') fail(409, 'Only a verified paid order can be accepted.');
          if (!o.stock_committed) {
            const note = str(body.note, 'note', { min: 3, max: 300, label: 'Reason' });
            await assertStillAvailable(q, o, { ignoreCutoff: true });
            await commitStock(q, o);
            await audit(q, user, 'order-accepted', 'orders', o.reference, { note });
          } else await audit(q, user, 'review-cleared', 'orders', o.reference, { note: str(body.note, 'note', { max: 300 }) });
          await q.query(`UPDATE orders SET needs_review = false, review_reason = '', fulfilment_status = CASE WHEN fulfilment_status = 'cancelled' THEN 'not_started' ELSE fulfilment_status END, updated_at = now() WHERE id = $1`, [id]);
        }
        if (action === 'refund') {
          if (o.payment_status !== 'paid') fail(409, 'Only a paid order can be marked refunded.');
          const note = str(body.note, 'note', { min: 6, max: 300, label: 'Refund reference or note' });
          if (o.stock_committed && o.fulfilment_status !== 'completed' && o.fulfilment_status !== 'cancelled') await commitStock(q, o, 1);
          await q.query("UPDATE orders SET payment_status = 'refunded', fulfilment_status = 'cancelled', stock_committed = false, needs_review = false, review_reason = '', updated_at = now() WHERE id = $1", [id]);
          await audit(q, user, 'refund-recorded', 'orders', o.reference, { note });
        }
      });
    }
    await flush(db);
    return send(res, 200, (await db.query(`${ORDER_SELECT} WHERE o.id = $1`, [id]))[0]);
  }

  if (sub === 'feedback' && method === 'GET') return send(res, 200, await db.query('SELECT * FROM feedback ORDER BY id DESC LIMIT 300'));
  const fm = sub.match(/^feedback\/(\d{1,9})$/);
  if (fm && method === 'PATCH') {
    const body = await jsonBody(req);
    await db.query('UPDATE feedback SET status = $2 WHERE id = $1', [Number(fm[1]), oneOf('new', 'read', 'done')(body.status, 'status')]);
    return send(res, 200, { ok: true });
  }

  // ----- Owner-only from here -----
  ownerOnly();

  if (sub === 'settings' && method === 'GET') return send(res, 200, await getSettings(db));
  if (sub === 'settings' && method === 'PUT') {
    const body = await jsonBody(req, 200_000);
    await db.tx(async (q) => {
      const next = await getSettings(q);
      const changed = [];
      for (const [k, v] of Object.entries(body)) {
        if (!Object.hasOwn(DEFAULTS, k)) continue;
        const clean = cleanSetting(k, v);
        if (JSON.stringify(clean) !== JSON.stringify(next[k])) { next[k] = clean; changed.push(k); }
      }
      if (next.mix_min > next.mix_max) fail(422, 'The smallest number of fruits cannot exceed the largest.', { mix_min: 'Too high.' });
      for (const k of changed) await saveSetting(q, k, next[k]);
      if (changed.length) await audit(q, user, 'settings-updated', 'settings', '', { changed });
    });
    return send(res, 200, await getSettings(db));
  }

  if (sub === 'media' && method === 'POST') {
    const body = await jsonBody(req, 2_200_000);
    const m = String(body.dataUrl || '').match(/^data:(image\/(?:webp|png|jpeg));base64,([A-Za-z0-9+/=]+)$/);
    if (!m) fail(422, 'Upload a JPG, PNG or WebP image.');
    const buf = Buffer.from(m[2], 'base64');
    const real = (m[1] === 'image/png' && buf.subarray(1, 4).toString() === 'PNG') || (m[1] === 'image/jpeg' && buf[0] === 0xff && buf[1] === 0xd8)
      || (m[1] === 'image/webp' && buf.subarray(0, 4).toString() === 'RIFF' && buf.subarray(8, 12).toString() === 'WEBP');
    if (!real || buf.length > 1_500_000) fail(422, 'That image is not valid or is larger than 1.5 MB.');
    const [row] = await db.query('INSERT INTO media (mime, data) VALUES ($1,$2) RETURNING id', [m[1], m[2]]);
    await audit(db, user, 'image-uploaded', 'media', row.id);
    return send(res, 200, { url: `/api/media/${row.id}` });
  }

  if (sub === 'audit' && method === 'GET') return send(res, 200, await db.query('SELECT * FROM audit_log ORDER BY id DESC LIMIT 200'));

  if (sub === 'users' && method === 'GET') return send(res, 200, await db.query('SELECT id, email, role, active FROM users ORDER BY id'));
  if (sub === 'users' && method === 'POST') {
    const body = await jsonBody(req);
    const email = str(body.email, 'email', { max: 120 }).toLowerCase();
    if (!EMAIL.test(email)) fail(422, 'Enter a valid email address.', { email: 'Not valid.' });
    if (String(body.password || '').length < 12) fail(422, 'Use at least 12 characters.', { password: 'Use at least 12 characters.' });
    const [exists] = await db.query('SELECT 1 FROM users WHERE email = $1', [email]);
    if (exists) fail(409, 'That person already has an account.');
    await db.query('INSERT INTO users (email,password_hash,role) VALUES ($1,$2,$3)', [email, await hashPassword(String(body.password).slice(0, 200)), oneOf('owner', 'staff')(body.role, 'role')]);
    await audit(db, user, 'user-added', 'users', email);
    return send(res, 200, { ok: true });
  }
  const um = sub.match(/^users\/(\d{1,9})$/);
  if (um && method === 'PATCH') {
    const body = await jsonBody(req);
    if (Number(um[1]) === user.id) fail(409, 'You cannot disable your own account.');
    await db.query('UPDATE users SET active = $2 WHERE id = $1', [Number(um[1]), bool(body.active)]);
    if (!bool(body.active)) await db.query('DELETE FROM sessions WHERE user_id = $1', [Number(um[1])]);
    await audit(db, user, bool(body.active) ? 'user-enabled' : 'user-disabled', 'users', um[1]);
    return send(res, 200, { ok: true });
  }

  const rm = sub.match(/^data\/([a-z-]+)(?:\/(\d{1,9}))?$/);
  if (rm && Object.hasOwn(RESOURCES, rm[1])) {
    const def = RESOURCES[rm[1]]; const id = rm[2] ? Number(rm[2]) : null;
    if (method === 'GET' && !id) return send(res, 200, await db.query(`SELECT * FROM ${def.table} ORDER BY ${def.order}`));
    if (method === 'POST' && !id) {
      const row = cleanRow(def, await jsonBody(req), { partial: false });
      const out = await db.tx(async (q) => {
        if (def.slug) {
          let slug = slugify(row.name); let n = 1;
          while ((await q.query(`SELECT 1 FROM ${def.table} WHERE slug = $1`, [slug])).length) slug = `${slugify(row.name)}-${++n}`;
          row.slug = slug;
        }
        if (rm[1] === 'blackouts' && (await q.query('SELECT 1 FROM blackouts WHERE day = $1', [row.day])).length) fail(409, 'That date is already blocked.');
        if (rm[1] === 'variants' && !(await q.query('SELECT 1 FROM products WHERE id = $1', [row.product_id])).length) fail(422, 'Choose a drink.');
        const keys = Object.keys(row);
        const [created] = await q.query(`INSERT INTO ${def.table} (${keys.join(',')}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(',')}) RETURNING *`, keys.map((k) => row[k]));
        await audit(q, user, 'created', rm[1], created.id, row);
        return created;
      });
      return send(res, 200, out);
    }
    if (method === 'PATCH' && id) {
      const row = cleanRow(def, await jsonBody(req), { partial: true });
      const keys = Object.keys(row);
      if (!keys.length) fail(422, 'Nothing to change.');
      const out = await db.tx(async (q) => {
        await lockOrders(q); // stock edits must not race with a payment taking stock
        const [updated] = await q.query(`UPDATE ${def.table} SET ${keys.map((k, i) => `${k} = $${i + 2}`).join(', ')}${def.touch ? ', updated_at = now()' : ''} WHERE id = $1 RETURNING *`, [id, ...keys.map((k) => row[k])]);
        if (!updated) fail(404, 'Not found.');
        await audit(q, user, 'updated', rm[1], id, row);
        return updated;
      });
      return send(res, 200, out);
    }
    if (method === 'DELETE' && id) {
      // Past orders keep their own copy of names and prices, so deleting is safe for history.
      if (rm[1] === 'options') {
        const [open] = await db.query("SELECT 1 FROM orders WHERE option_id = $1 AND fulfilment_status NOT IN ('completed','cancelled') AND payment_status <> 'refunded' LIMIT 1", [id]);
        if (open) fail(409, 'Orders are booked on this schedule. Switch it off instead of deleting it.');
      }
      await db.query(`DELETE FROM ${def.table} WHERE id = $1`, [id]);
      await audit(db, user, 'deleted', rm[1], id);
      return send(res, 200, { ok: true });
    }
  }
  return false;
}
