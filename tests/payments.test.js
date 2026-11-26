import test from 'node:test';
import assert from 'node:assert/strict';
import { start, fakePaystack, legacySignature, signedHeader } from './helpers.js';

const app = await start();
const paystack = fakePaystack();
test.after(app.stop);

const buy = async (qty = 1) => {
  const c = await app.catalog();
  const v = c.products[0].variants[0];
  const res = await app.checkout([{ kind: 'product', variantId: v.id, qty }]);
  assert.equal(res.status, 200, JSON.stringify(res.data));
  return { ...res.data, variantId: v.id, payRef: `${res.data.reference}-1`, body: res.body };
};
const webhook = (reference, headers) => {
  const raw = JSON.stringify({ event: 'charge.success', data: { reference, amount: 1, status: 'success' } });
  return app.call('/api/webhooks/paystack', { method: 'POST', raw, headers: { 'Content-Type': 'application/json', ...(headers ? headers(raw) : legacySignature(raw)) } });
};
const view = (o) => app.call(`/api/orders/${o.reference}`, { headers: { 'x-order-token': o.token } });
const refresh = (o) => app.call(`/api/orders/${o.reference}/refresh`, { method: 'POST', body: {}, headers: { 'x-order-token': o.token } });
const pay = (o) => app.call(`/api/orders/${o.reference}/pay`, { method: 'POST', body: {}, headers: { 'x-order-token': o.token } });
const stock = async (id) => (await app.variant(id)).stock;
const count = async (sql) => (await app.db.query(sql))[0].n;

test('checkout sends the server total in kobo and does not mark anything paid', async () => {
  const o = await buy(2);
  const sent = paystack.initialised.at(-1);
  assert.equal(sent.amount, 200000);
  assert.equal(sent.currency, 'NGN');
  assert.ok(sent.callback_url.endsWith(`/order/${o.reference}/${o.token}`));
  assert.equal((await view(o)).data.state, 'awaiting');
});

test('unsigned, wrongly signed and stale webhooks are rejected', async () => {
  const o = await buy();
  paystack.succeed(o.payRef);
  assert.equal((await webhook(o.payRef, () => ({}))).status, 401);
  assert.equal((await webhook(o.payRef, () => ({ 'x-paystack-signature': 'a'.repeat(128) }))).status, 401);
  process.env.PAYSTACK_WEBHOOK_SECRET = 'whsec_example';
  assert.equal((await webhook(o.payRef, (raw) => signedHeader(raw, 'whsec_wrong'))).status, 401);
  assert.equal((await webhook(o.payRef, (raw) => signedHeader(raw, 'whsec_example', Math.floor(Date.now() / 1000) - 3600))).status, 401);
  assert.equal((await app.order(o.reference)).payment_status, 'awaiting');
  assert.equal((await webhook(o.payRef, (raw) => signedHeader(raw, 'whsec_example'))).status, 200);
  assert.equal((await app.order(o.reference)).payment_status, 'paid');
  process.env.PAYSTACK_WEBHOOK_SECRET = '';
});

test('a verified payment confirms once, takes stock once and records one purchase, even when replayed', async () => {
  const o = await buy(3);
  const before = await stock(o.variantId);
  paystack.succeed(o.payRef);
  const events = await count("SELECT count(*)::int AS n FROM events WHERE name = 'purchase'");
  await Promise.all([webhook(o.payRef), webhook(o.payRef), refresh(o)]);
  await webhook(o.payRef);
  const row = await app.order(o.reference);
  assert.equal(row.payment_status, 'paid');
  assert.equal(row.needs_review, false);
  assert.equal(await stock(o.variantId), before - 3);
  assert.equal(await count("SELECT count(*)::int AS n FROM events WHERE name = 'purchase'"), events + 1);
  assert.equal(await count(`SELECT count(*)::int AS n FROM notifications WHERE dedupe_key = 'customer-paid-${row.id}'`), 1);
});

test('a success webhook is not believed until the provider confirms it', async () => {
  const o = await buy();
  assert.equal((await webhook(o.payRef)).status, 503);
  assert.equal((await app.order(o.reference)).payment_status, 'awaiting');
});

for (const [label, over] of [['amount', { amount: 100 }], ['currency', { currency: 'USD' }], ['reference', { reference: 'ED-SOMEONE-1' }]]) {
  test(`a payment with the wrong ${label} is not accepted and is flagged`, async () => {
    const o = await buy();
    const before = await stock(o.variantId);
    paystack.succeed(o.payRef, over);
    await webhook(o.payRef);
    const row = await app.order(o.reference);
    assert.equal(row.payment_status, 'awaiting');
    assert.equal(row.needs_review, true);
    assert.equal(await stock(o.variantId), before);
    assert.equal((await view(o)).data.state, 'review');
    assert.equal((await pay(o)).status, 409);
  });
}

test('a pending payment re-uses the same payment page instead of opening a second charge', async () => {
  const o = await buy();
  const n = paystack.initialised.length;
  const again = await pay(o);
  assert.equal(again.data.paymentUrl, o.paymentUrl);
  const repeat = await app.call('/api/checkout', { method: 'POST', body: o.body });
  assert.equal(repeat.data.reference, o.reference);
  assert.equal(paystack.initialised.length, n);
});

test('re-using a checkout key with different contents is refused', async () => {
  const o = await buy();
  const res = await app.call('/api/checkout', { method: 'POST', body: { ...o.body, customer: { ...o.body.customer, name: 'Someone Else' } } });
  assert.equal(res.status, 409);
  assert.equal(res.data.details.code, 'changed');
});

test('after a failed payment the shopper can retry with a new payment reference', async () => {
  const o = await buy();
  paystack.results.set(o.payRef, { status: 'failed', reference: o.payRef });
  assert.equal((await refresh(o)).data.state, 'failed');
  const next = await pay(o);
  assert.ok(next.data.paymentUrl.endsWith(`${o.reference}-2`));
  paystack.succeed(`${o.reference}-2`);
  assert.equal((await refresh(o)).data.state, 'paid');
});

test('if the provider cannot start a payment the order stays unpaid and can be retried', async () => {
  paystack.initialiseFails = true;
  const c = await app.catalog();
  const res = await app.checkout([{ kind: 'product', variantId: c.products[0].variants[0].id, qty: 1 }]);
  assert.equal(res.status, 502);
  paystack.initialiseFails = false;
  const retry = await app.call('/api/checkout', { method: 'POST', body: res.body });
  assert.equal(retry.status, 200);
});

test('a payment page on an unexpected domain is refused', async () => {
  paystack.url = 'https://evil.example/pay';
  const c = await app.catalog();
  const res = await app.checkout([{ kind: 'product', variantId: c.products[0].variants[0].id, qty: 1 }]);
  assert.equal(res.status, 502);
  paystack.url = null;
});

test('late payment is recorded but held for the owner, without taking stock until accepted', async () => {
  const o = await buy(2);
  const before = await stock(o.variantId);
  await app.db.query("UPDATE orders SET hold_expires_at = now() - interval '1 minute' WHERE reference = $1", [o.reference]);
  paystack.succeed(o.payRef);
  await webhook(o.payRef);
  let row = await app.order(o.reference);
  assert.deepEqual([row.payment_status, row.needs_review, row.stock_committed], ['paid', true, false]);
  assert.equal(await stock(o.variantId), before);
  const admin = await app.login();
  assert.equal((await admin(`orders/${row.id}/status`, { method: 'POST', body: { status: 'preparing' } })).status, 409);
  assert.equal((await admin(`orders/${row.id}/accept`, { method: 'POST', body: { note: 'Can still make it' } })).status, 200);
  row = await app.order(o.reference);
  assert.deepEqual([row.needs_review, row.stock_committed], [false, true]);
  assert.equal(await stock(o.variantId), before - 2);
});

test('a second successful charge on one order is flagged for refund', async () => {
  const o = await buy();
  paystack.results.set(o.payRef, { status: 'failed', reference: o.payRef });
  await refresh(o);
  await pay(o);
  paystack.succeed(`${o.reference}-2`);
  await webhook(`${o.reference}-2`);
  const before = await stock(o.variantId);
  paystack.succeed(o.payRef);
  await webhook(o.payRef);
  const row = await app.order(o.reference);
  assert.equal(row.needs_review, true);
  assert.match(row.review_reason, /second successful payment/i);
  assert.equal(await stock(o.variantId), before);
});

test('an order cannot be opened without its secret', async () => {
  const o = await buy();
  assert.equal((await app.call(`/api/orders/${o.reference}`)).status, 404);
  assert.equal((await view({ ...o, token: 'y'.repeat(43) })).status, 404);
  assert.equal((await pay({ ...o, token: 'y'.repeat(43) })).status, 404);
  const mine = (await view(o)).data;
  assert.equal(mine.phone, undefined);
  assert.equal(mine.email, undefined);
});

test('with payments switched off nothing can be charged', async () => {
  const key = process.env.PAYSTACK_SECRET_KEY;
  process.env.PAYSTACK_SECRET_KEY = ''; process.env.PAYMENT_SANDBOX = '';
  assert.equal((await app.catalog()).store.payment, null);
  const c = await app.catalog();
  assert.equal((await app.checkout([{ kind: 'product', variantId: c.products[0].variants[0].id, qty: 1 }])).status, 503);
  process.env.PAYSTACK_SECRET_KEY = key; process.env.PAYMENT_SANDBOX = '1';
});

test('the test payment page does not exist in production', async () => {
  const key = process.env.PAYSTACK_SECRET_KEY;
  process.env.PAYSTACK_SECRET_KEY = ''; process.env.NODE_ENV = 'production';
  assert.equal((await app.call('/sandbox-pay/ED-ABCDEFGH-1')).status, 404);
  assert.equal((await app.catalog()).store.payment, null);
  process.env.PAYSTACK_SECRET_KEY = key; process.env.NODE_ENV = 'test';
});

test('the reconcile job needs its secret and settles missed payments', async () => {
  const o = await buy();
  paystack.succeed(o.payRef);
  assert.equal((await app.call('/api/cron/reconcile')).status, 401);
  process.env.CRON_SECRET = 'cron-example';
  assert.equal((await app.call('/api/cron/reconcile', { headers: { Authorization: 'Bearer cron-example' } })).status, 200);
  assert.equal((await app.order(o.reference)).payment_status, 'paid');
});
