import test from 'node:test';
import assert from 'node:assert/strict';
import { start, PASSWORD, payments } from './helpers.js';

const app = await start();
test.after(app.stop);
const owner = await app.login();
const c0 = await app.catalog();
const v = c0.products[0].variants[0];
const post = (as, path, body) => as(path, { method: 'POST', body });

async function paidOrder(qty = 1, over = {}) {
  const res = await app.checkout([{ kind: 'product', variantId: v.id, qty }], over);
  assert.equal(res.status, 200, JSON.stringify(res.data));
  payments.sandboxResults.set(`${res.data.reference}-1`, { state: 'success', amount: (await app.order(res.data.reference)).total_kobo, currency: 'NGN', reference: `${res.data.reference}-1` });
  await app.call(`/api/orders/${res.data.reference}/refresh`, { method: 'POST', body: {}, headers: { 'x-order-token': res.data.token } });
  return app.order(res.data.reference);
}

test('every dashboard address requires a session', async () => {
  for (const path of ['me', 'overview', 'orders', 'orders.csv', 'settings', 'users', 'audit', 'feedback', 'data/products']) {
    assert.equal((await app.call(`/api/admin/${path}`)).status, 401, path);
  }
  assert.equal((await app.call('/api/admin/me', { headers: { Cookie: 'ed_admin=forged' } })).status, 401);
});

test('changes without the dashboard header, or from another site, are blocked', async () => {
  assert.equal((await owner('settings', { method: 'PUT', body: {}, headers: { 'X-Requested-With': '' } })).status, 403);
  assert.equal((await owner('settings', { method: 'PUT', body: {}, headers: { Origin: 'https://evil.example' } })).status, 403);
});

test('sign-in cookie is protected and repeated wrong passwords are slowed down', async () => {
  await app.db.query('DELETE FROM rate_limits');
  const headers = { 'X-Requested-With': 'earthy-admin' };
  const good = await app.call('/api/admin/login', { method: 'POST', body: { email: 'demo@example.com', password: PASSWORD }, headers });
  assert.match(good.headers.get('set-cookie'), /HttpOnly; SameSite=Strict/);
  const codes = [];
  for (let i = 0; i < 8; i += 1) codes.push((await app.call('/api/admin/login', { method: 'POST', body: { email: 'demo@example.com', password: 'wrong' }, headers })).status);
  assert.ok(codes.includes(401));
  assert.equal(codes.at(-1), 429);
});

test('staff can run orders but cannot change prices, settings, money records or people', async () => {
  assert.equal((await post(owner, 'users', { email: 'staff@example.com', password: PASSWORD, role: 'staff' })).status, 200);
  const staff = await app.login('staff@example.com');
  const o = await paidOrder();
  assert.equal((await staff('orders')).status, 200);
  assert.equal((await post(staff, `orders/${o.id}/status`, { status: 'preparing' })).status, 200);
  for (const [path, opts] of [
    ['settings'], ['settings', { method: 'PUT', body: { business_name: 'x' } }], ['orders.csv'], ['users'], ['audit'], ['data/products'],
    [`data/variants/${v.id}`, { method: 'PATCH', body: { price_kobo: 1 } }], [`orders/${o.id}/refund`, { method: 'POST', body: { note: 'refund please' } }],
    [`orders/${o.id}/status`, { method: 'POST', body: { status: 'cancelled' } }], ['media', { method: 'POST', body: { dataUrl: 'x' } }],
  ]) assert.equal((await staff(path, opts)).status, 403, path);
  const users = (await owner('users')).data;
  assert.ok(users.every((u) => !('password_hash' in u)));
  const staffRow = users.find((u) => u.email === 'staff@example.com');
  await owner(`users/${staffRow.id}`, { method: 'PATCH', body: { active: false } });
  assert.equal((await staff('orders')).status, 401);
});

test('unpaid orders cannot be marked paid or progressed', async () => {
  const res = await app.checkout([{ kind: 'product', variantId: v.id, qty: 1 }]);
  const o = await app.order(res.data.reference);
  assert.equal((await post(owner, `orders/${o.id}/status`, { status: 'completed' })).status, 409);
  assert.equal((await post(owner, `orders/${o.id}/status`, { status: 'paid' })).status, 422);
  assert.equal((await post(owner, `orders/${o.id}/accept`, { note: 'trust me' })).status, 409);
  assert.equal((await app.order(o.reference)).payment_status, 'awaiting');
});

test('cancelling or refunding returns stock exactly once', async () => {
  const stock = async () => (await app.variant(v.id)).stock;
  const start0 = await stock();
  const a = await paidOrder(2);
  assert.equal(await stock(), start0 - 2);
  await post(owner, `orders/${a.id}/status`, { status: 'cancelled' });
  await post(owner, `orders/${a.id}/status`, { status: 'cancelled' });
  assert.equal(await stock(), start0);
  assert.equal((await post(owner, `orders/${a.id}/refund`, { note: 'Refund ref 001' })).status, 200);
  assert.equal(await stock(), start0);
  assert.equal((await post(owner, `orders/${a.id}/refund`, { note: 'Refund ref 001' })).status, 409);
});

test('the spreadsheet export cannot run formulas', async () => {
  await paidOrder(1, { body: { customer: { name: '=HYPERLINK("http://x")', phone: '08012345678', email: 'f@example.com', notes: '@cmd' } } });
  const res = await owner('orders.csv?view=all');
  assert.equal(res.status, 200);
  assert.match(res.data, /"'=HYPERLINK\(""http:\/\/x""\)"/);
  assert.match(res.data, /"'@cmd"/);
  assert.match(res.data, /"0801 234 5678"/);
});

test('search treats wildcards and quotes as plain text', async () => {
  assert.equal((await owner(`orders?view=all&search=${encodeURIComponent('%')}`)).data.length, 0);
  assert.equal((await owner(`orders?view=all&search=${encodeURIComponent("' OR 1=1 --")}`)).data.length, 0);
});

test('price and setting changes are validated, shown to shoppers and logged', async () => {
  assert.equal((await owner(`data/variants/${v.id}`, { method: 'PATCH', body: { price_kobo: -5 } })).status, 422);
  assert.equal((await owner(`data/variants/${v.id}`, { method: 'PATCH', body: { price_kobo: 123400 } })).status, 200);
  assert.equal((await app.catalog()).products[0].variants.find((x) => x.id === v.id).price, 123400);
  assert.equal((await owner('settings', { method: 'PUT', body: { instagram_url: 'javascript:alert(1)' } })).status, 422);
  assert.equal((await owner('settings', { method: 'PUT', body: { mix_min: 5, mix_max: 2 } })).status, 422);
  const log = (await owner('audit')).data;
  assert.ok(log.some((a) => a.entity === 'variants' && a.actor === 'demo@example.com'));
});

test('owner text is escaped on public pages', async () => {
  const name = '<img src=x onerror=alert(1)>';
  const created = await post(owner, 'data/products', { name, category: 'seasonal', description: name, ingredients: '', allergens: '', storage: '', image: '', accent: '#A8CB85', enabled: true, featured: true, sort: 1 });
  assert.equal(created.status, 200, JSON.stringify(created.data));
  for (const path of ['/', '/shop', `/shop/${created.data.slug}`]) {
    const html = (await app.call(path)).data;
    assert.ok(!html.includes(name), path);
  }
  await owner(`data/products/${created.data.id}`, { method: 'DELETE' });
});

test('only real, small images can be uploaded', async () => {
  const bad = await post(owner, 'media', { dataUrl: `data:image/png;base64,${Buffer.from('<svg onload=1>').toString('base64')}` });
  assert.equal(bad.status, 422);
  assert.equal((await post(owner, 'media', { dataUrl: 'data:image/svg+xml;base64,AAAA' })).status, 422);
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const ok = await post(owner, 'media', { dataUrl: `data:image/png;base64,${png}` });
  assert.equal(ok.status, 200);
  const img = await app.call(ok.data.url);
  assert.equal(img.headers.get('content-type'), 'image/png');
});

test('analytics keeps no personal details', async () => {
  await app.call('/api/events', { method: 'POST', body: { name: 'add_to_cart', props: { item: 'someone@example.com', fruit: '08012345678', email: 'x@y.com', qty: 2 } } });
  await app.call('/api/events', { method: 'POST', body: { name: 'purchase', props: { value: 999999 } } });
  const rows = await app.db.query("SELECT * FROM events WHERE name = 'add_to_cart'");
  assert.deepEqual(rows.at(-1).props, { qty: 2 });
  assert.equal((await app.db.query("SELECT count(*)::int AS n FROM events WHERE props->>'value' = '999999'"))[0].n, 0);
});

test('feedback is stored once, and bot submissions are ignored', async () => {
  await app.db.query('DELETE FROM rate_limits');
  const n = async () => (await owner('feedback')).data.length;
  const before = await n();
  await app.call('/api/feedback', { method: 'POST', body: { category: 'other', message: 'Hello there' } });
  await app.call('/api/feedback', { method: 'POST', body: { category: 'other', message: 'spam spam', website: 'http://spam' } });
  assert.equal(await n(), before + 1);
});

test('pages send security headers and every internal link resolves', async () => {
  const seen = new Set(); const queue = ['/'];
  while (queue.length) {
    const path = queue.shift();
    const res = await app.call(path);
    assert.equal(res.status, 200, path);
    assert.match(res.headers.get('content-security-policy'), /script-src 'self'/);
    for (const m of String(res.data).matchAll(/(?:href|src)="(\/[^"#?]*)/g)) {
      const next = m[1];
      if (!seen.has(next)) { seen.add(next); queue.push(next); }
    }
  }
  assert.ok(seen.size > 20);
});
