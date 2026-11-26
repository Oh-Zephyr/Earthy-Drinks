import test from 'node:test';
import assert from 'node:assert/strict';
import { start, payments } from './helpers.js';

const app = await start();
test.after(app.stop);
const c0 = await app.catalog();
const watermelon = c0.products[0].variants[0];
const fruit = (slug) => c0.fruits.find((f) => f.slug === slug).id;
const mixSize = c0.mix.sizes[0];
const item = (qty = 1, variantId = watermelon.id) => ({ kind: 'product', variantId, qty });
const mix = (fruitIds, qty = 1) => ({ kind: 'mix', sizeId: mixSize.id, fruitIds, qty });
const quote = async (items) => (await app.call('/api/quote', { method: 'POST', body: { items } })).data;
const clearOrders = () => app.db.query('DELETE FROM orders');

test('prices come from the database, whatever the browser sends', async () => {
  const q = await quote([{ ...item(2), unitPrice: 1, price: 1 }]);
  assert.equal(q.total, watermelon.price * 2);
  const res = await app.checkout([item()], { body: { expectedTotal: 1 } });
  assert.equal(res.status, 409);
  assert.equal(res.data.details.code, 'total');
});

test('quantities must be whole and positive', async () => {
  for (const qty of [0, -1, 1.5, '2; DROP TABLE orders', 100000]) {
    assert.equal((await app.call('/api/quote', { method: 'POST', body: { items: [item(qty)] } })).status, 422, String(qty));
  }
  assert.match((await quote([item(51)])).lines[0].error, /only|most/i);
});

test('a mix must respect the fruit minimum, maximum and availability', async () => {
  const [w, p, o, mango] = ['watermelon', 'pineapple', 'orange', 'mango'].map(fruit);
  assert.match((await quote([mix([w])])).lines[0].error, /needs 2 to 3/);
  assert.match((await quote([mix([w, w])])).lines[0].error, /needs 2 to 3/);
  assert.match((await quote([mix([w, mango])])).lines[0].error, /no longer available/);
  assert.equal((await quote([mix([w, p, o])])).ok, true);
  await app.db.query('UPDATE fruits SET enabled = true WHERE slug = $1', ['mango']);
  assert.match((await quote([mix([w, p, o, mango])])).lines[0].error, /needs 2 to 3/);
});

test('fruit surcharges are added per bottle', async () => {
  await app.db.query("UPDATE fruits SET surcharge_kobo = 5000 WHERE slug = 'orange'");
  const q = await quote([mix([fruit('watermelon'), fruit('orange')], 3)]);
  assert.equal(q.total, (mixSize.price + 5000) * 3);
});

test('two shoppers cannot both buy the last bottle', async () => {
  await clearOrders();
  await app.db.query('UPDATE variants SET stock = 1 WHERE id = $1', [watermelon.id]);
  await app.db.query('DELETE FROM rate_limits');
  const bodies = [await app.orderBody([item()]), await app.orderBody([item()])];
  const results = await Promise.all(bodies.map((body) => app.call('/api/checkout', { method: 'POST', body })));
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
});

test('a reservation holds stock, then releases it when it expires', async () => {
  await clearOrders();
  await app.db.query('UPDATE variants SET stock = 2 WHERE id = $1', [watermelon.id]);
  assert.equal((await app.checkout([item(2)])).status, 200);
  assert.match((await quote([item()])).lines[0].error, /sold out/i);
  await app.db.query("UPDATE orders SET hold_expires_at = now() - interval '1 second'");
  assert.equal((await quote([item(2)])).ok, true);
});

test('editing an unpaid order releases the old reservation', async () => {
  await clearOrders();
  await app.db.query('UPDATE variants SET stock = 2 WHERE id = $1', [watermelon.id]);
  const first = await app.checkout([item(2)]);
  await app.db.query('DELETE FROM rate_limits');
  const body = { ...first.body, idempotencyKey: app.newKey(), replacesKey: first.body.idempotencyKey, customer: { ...first.body.customer, notes: 'changed' } };
  const second = await app.call('/api/checkout', { method: 'POST', body });
  assert.equal(second.status, 200, JSON.stringify(second.data));
});

test('capacity for a date is never exceeded', async () => {
  await clearOrders();
  await app.db.query('UPDATE variants SET stock = NULL WHERE id = $1', [watermelon.id]);
  await app.db.query('UPDATE fulfilment_options SET capacity_bottles = 3');
  assert.equal((await app.checkout([item(2)])).status, 200);
  assert.equal((await app.checkout([item(2)])).status, 409);
  assert.equal((await app.checkout([item(1)])).status, 200);
  assert.equal((await app.catalog()).dates.open[0].remaining, 0);
  assert.equal((await app.checkout([item(2)], { dateIndex: 1 })).status, 200);
  await app.db.query('UPDATE fulfilment_options SET capacity_bottles = NULL');
});

test('a closed or invented date cannot be ordered', async () => {
  const body = await app.orderBody([item()]);
  await app.db.query('DELETE FROM rate_limits');
  const res = await app.call('/api/checkout', { method: 'POST', body: { ...body, fulfilment: { ...body.fulfilment, date: '2020-01-05' } } });
  assert.equal(res.status, 409);
  await app.db.query('INSERT INTO blackouts (day) VALUES ($1)', [body.fulfilment.date]);
  assert.equal((await app.call('/api/checkout', { method: 'POST', body })).status, 409);
  await app.db.query('DELETE FROM blackouts');
});

test('pausing orders stops checkout', async () => {
  await app.db.query("INSERT INTO settings (key,value) VALUES ('ordering_open','false'::jsonb) ON CONFLICT (key) DO UPDATE SET value = 'false'::jsonb");
  assert.equal((await app.checkout([item()])).status, 409);
  await app.db.query("DELETE FROM settings WHERE key = 'ordering_open'");
});

test('delivery needs an area and an address, and adds the fee on the server', async () => {
  await app.db.query("INSERT INTO fulfilment_options (method,label,weekday,opens_time,cutoff_days_before,cutoff_time,enabled) VALUES ('delivery','Test delivery',3,'09:00',1,'12:00',true)");
  assert.ok((await app.catalog()).dates.open.every((d) => d.method === 'pickup'), 'delivery stays hidden without areas');
  const [zone] = await app.db.query("INSERT INTO zones (name,fee_kobo) VALUES ('Sample area', 70000) RETURNING id");
  const d = (await app.catalog()).dates.open.find((x) => x.method === 'delivery');
  const base = { idempotencyKey: app.newKey(), items: [item()], fulfilment: { optionId: d.optionId, date: d.date }, expectedTotal: watermelon.price, customer: { name: 'Test Person', phone: '08012345678', email: 'a@example.com' } };
  await app.db.query('DELETE FROM rate_limits');
  const noZone = await app.call('/api/checkout', { method: 'POST', body: base });
  assert.equal(noZone.status, 422);
  const withZone = { ...base, fulfilment: { ...base.fulfilment, zoneId: zone.id }, expectedTotal: watermelon.price + 70000 };
  const noAddress = await app.call('/api/checkout', { method: 'POST', body: withZone });
  assert.ok(noAddress.data.details.address);
  const ok = await app.call('/api/checkout', { method: 'POST', body: { ...withZone, customer: { ...base.customer, address: '1 Sample Street, Sample Town' } } });
  assert.equal(ok.status, 200);
  assert.equal((await app.order(ok.data.reference)).delivery_fee_kobo, 70000);
});

test('contact details are validated', async () => {
  const res = await app.checkout([item()], { body: { customer: { name: 'A', phone: '12345', email: 'nope' } } });
  assert.equal(res.status, 422);
  assert.deepEqual(Object.keys(res.data.details).sort(), ['email', 'name', 'phone']);
});

test('the sandbox flow confirms only after the pretend provider succeeds', async () => {
  const res = await app.checkout([item()]);
  const url = new URL(res.data.paymentUrl);
  assert.equal((await app.order(res.data.reference)).payment_status, 'awaiting');
  const post = await app.call(url.pathname + url.search, { method: 'POST', raw: 'outcome=success', headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
  assert.equal(post.status, 303);
  const seen = await app.call(`/api/orders/${res.data.reference}/refresh`, { method: 'POST', body: {}, headers: { 'x-order-token': res.data.token } });
  assert.equal(seen.data.state, 'paid');
  assert.equal(payments.providerName(), 'sandbox');
});
