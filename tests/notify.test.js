import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { start } from './helpers.js';
import { queue, flush } from '../src/lib/notify.js';

let app;
before(async () => { app = await start(); });
after(async () => { await app.stop(); });

const rows = () => app.db.query('SELECT dedupe_key, status, attempts FROM notifications ORDER BY id');

test('without email settings, messages stay queued and nothing is sent', async () => {
  await queue(app.db, 'event-1', 'owner@example.com', 'Subject', 'Body');
  await queue(app.db, 'event-1', 'owner@example.com', 'Subject', 'Body');
  let calls = 0;
  await flush(app.db, async () => { calls += 1; return { ok: true }; });
  assert.equal(calls, 0);
  assert.deepEqual(await rows(), [{ dedupe_key: 'event-1', status: 'pending', attempts: 0 }]);
});

test('a failed send is retried with the same idempotency key, then not sent again', async () => {
  Object.assign(process.env, { RESEND_API_KEY: 're_test_example', NOTIFY_FROM: 'orders@example.com' });
  const sent = [];
  let ok = false;
  const fake = async (url, init) => { sent.push({ url, key: init.headers['Idempotency-Key'], body: JSON.parse(init.body) }); return { ok }; };
  await flush(app.db, fake);
  assert.equal((await rows())[0].status, 'failed');
  ok = true;
  await flush(app.db, fake);
  await flush(app.db, fake);
  assert.equal(sent.length, 2);
  assert.equal(sent[0].key, sent[1].key);
  assert.equal(sent[1].url, 'https://api.resend.com/emails');
  assert.deepEqual(sent[1].body.to, ['owner@example.com']);
  assert.deepEqual(await rows(), [{ dedupe_key: 'event-1', status: 'sent', attempts: 2 }]);
});
