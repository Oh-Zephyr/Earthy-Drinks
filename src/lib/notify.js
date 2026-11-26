// Email outbox. A unique dedupe_key means each event is queued exactly once.
// Emails send only when RESEND_API_KEY and NOTIFY_FROM are set; otherwise they stay
// queued ("pending") and the dashboard says so. WhatsApp links are never treated as notifications.
export const emailConfigured = () => Boolean(process.env.RESEND_API_KEY && process.env.NOTIFY_FROM);

export async function queue(q, dedupeKey, recipient, subject, body) {
  if (!recipient) return;
  await q.query(
    'INSERT INTO notifications (dedupe_key, recipient, subject, body) VALUES ($1,$2,$3,$4) ON CONFLICT (dedupe_key) DO NOTHING',
    [dedupeKey, recipient, subject, body]);
}

export async function flush(db, fetchImpl = fetch) {
  if (!emailConfigured()) return;
  // Claim rows first so two concurrent requests cannot send the same email.
  const rows = await db.query(
    `UPDATE notifications SET status = 'sending', attempts = attempts + 1, updated_at = now()
     WHERE id IN (SELECT id FROM notifications WHERE attempts < 5 AND (status IN ('pending','failed')
       OR (status = 'sending' AND updated_at < now() - interval '10 minutes')) ORDER BY id LIMIT 10 FOR UPDATE SKIP LOCKED)
     RETURNING *`);
  for (const n of rows) {
    let ok = false;
    try {
      const res = await fetchImpl('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json',
          'Idempotency-Key': `ed-${n.dedupe_key}`,
        },
        body: JSON.stringify({ from: process.env.NOTIFY_FROM, to: [n.recipient], subject: n.subject, text: n.body }),
        signal: AbortSignal.timeout(8000),
      });
      ok = res.ok;
    } catch { ok = false; }
    await db.query('UPDATE notifications SET status = $2, updated_at = now() WHERE id = $1', [n.id, ok ? 'sent' : 'failed']);
  }
}
