// Boots the real app against a fresh in-memory Postgres with SAMPLE data.
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';

// Optional: TEST_DATABASE_URL runs the same tests on a real Postgres server (it is wiped first).
const realUrl = process.env.TEST_DATABASE_URL;
Object.assign(process.env, { PGLITE_DIR: 'memory://', DATABASE_URL: '', RESEND_API_KEY: '', NOTIFY_FROM: '', PAYSTACK_SECRET_KEY: '', PAYSTACK_WEBHOOK_SECRET: '', PAYMENT_SANDBOX: '1', NODE_ENV: 'test', VERCEL: '', VERCEL_ENV: '', DEMO_MODE: '' });
delete process.env.DATABASE_URL;
if (realUrl) {
  const { default: pg } = await import('pg');
  const client = new pg.Client({ connectionString: realUrl });
  await client.connect();
  await client.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public');
  await client.end();
  process.env.DATABASE_URL = realUrl;
}

const { getDb, closeDb } = await import('../src/db.js');
const { createApp } = await import('../server.js');
const { loadDemoData } = await import('../scripts/demo-data.js');
export const payments = await import('../src/lib/payments.js');
export const PASSWORD = 'test-password-123';

export async function start() {
  const db = await getDb();
  await loadDemoData(db, PASSWORD);
  // Always-open weekly date, so results do not depend on the day the tests run.
  await db.query('UPDATE fulfilment_options SET opens_days_before = NULL');
  const server = createApp();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  process.env.SITE_URL = base;

  const call = async (path, { method = 'GET', body, headers = {}, raw } = {}) => {
    const res = await fetch(base + path, { method, redirect: 'manual', headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers }, body: raw ?? (body === undefined ? undefined : JSON.stringify(body)) });
    const text = await res.text();
    let data = text; try { data = JSON.parse(text); } catch { /* not JSON */ }
    return { status: res.status, data, headers: res.headers };
  };
  const catalog = async () => (await call('/api/catalog')).data;

  let keys = 0;
  const newKey = () => `test-key-${String(++keys).padStart(6, '0')}-${'x'.repeat(30)}`;
  async function orderBody(items, extra = {}) {
    const c = await catalog();
    const d = c.dates.open[extra.dateIndex || 0];
    const fulfilment = { optionId: d.optionId, date: d.date };
    const quote = (await call('/api/quote', { method: 'POST', body: { items, fulfilment } })).data;
    return { idempotencyKey: newKey(), items, fulfilment, expectedTotal: quote.total, customer: { name: 'Test Person', phone: '0801 234 5678', email: 'buyer@example.com' }, ...extra.body };
  }
  async function checkout(items, extra) {
    await db.query('DELETE FROM rate_limits');
    const body = await orderBody(items, extra);
    const res = await call('/api/checkout', { method: 'POST', body });
    return { ...res, body };
  }
  const order = async (ref) => (await db.query('SELECT * FROM orders WHERE reference = $1', [ref]))[0];
  const variant = async (id) => (await db.query('SELECT * FROM variants WHERE id = $1', [id]))[0];

  async function login(email = 'demo@example.com', password = PASSWORD) {
    await db.query('DELETE FROM rate_limits');
    const res = await call('/api/admin/login', { method: 'POST', body: { email, password }, headers: { 'X-Requested-With': 'earthy-admin' } });
    assert.equal(res.status, 200, JSON.stringify(res.data));
    const cookie = res.headers.get('set-cookie').split(';')[0];
    return (path, opts = {}) => call(`/api/admin/${path}`, { ...opts, headers: { Cookie: cookie, 'X-Requested-With': 'earthy-admin', ...opts.headers } });
  }
  const stop = async () => { server.closeAllConnections(); server.close(); await closeDb(); };
  return { db, base, call, catalog, orderBody, checkout, order, variant, login, stop, newKey };
}

/** Pretend Paystack: records calls; tests decide what verification returns. */
export function fakePaystack() {
  process.env.PAYSTACK_SECRET_KEY = 'sk_test_example';
  const state = { initialised: [], results: new Map(), initialiseFails: false, url: null };
  const reply = (ok, body) => ({ ok, json: async () => body });
  payments.transport.fetch = async (url, init) => {
    if (url.endsWith('/transaction/initialize')) {
      if (state.initialiseFails) return reply(false, { status: false });
      const sent = JSON.parse(init.body);
      state.initialised.push(sent);
      return reply(true, { status: true, data: { authorization_url: state.url || `https://checkout.paystack.com/${sent.reference}` } });
    }
    const ref = decodeURIComponent(url.split('/verify/')[1]);
    const r = state.results.get(ref);
    return reply(true, { status: true, data: r || { status: 'abandoned', reference: ref } });
  };
  state.succeed = (ref, over = {}) => {
    const sent = state.initialised.find((i) => i.reference === ref);
    state.results.set(ref, { status: 'success', reference: ref, amount: sent.amount, currency: 'NGN', ...over });
  };
  return state;
}

export const legacySignature = (raw) => ({ 'x-paystack-signature': createHmac('sha512', process.env.PAYSTACK_SECRET_KEY).update(raw).digest('hex') });
export const signedHeader = (raw, secret, t = Math.floor(Date.now() / 1000)) => ({ 'paystack-signature': `t=${t},v1=key1:${createHmac('sha512', secret).update(`${t}.${raw}`).digest('hex')}` });
