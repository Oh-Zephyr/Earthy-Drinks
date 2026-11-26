import { fail, clientIp } from './http.js';
import { sha256 } from './auth.js';

/** Fixed-window limiter stored in the database so it works across serverless instances. */
export async function limit(db, req, bucket, max, seconds, extra = '') {
  const key = `${bucket}:${sha256(`${clientIp(req)}|${extra}`).slice(0, 32)}`;
  const [row] = await db.query(
    `INSERT INTO rate_limits (key, window_start, count) VALUES ($1, now(), 1)
     ON CONFLICT (key) DO UPDATE SET
       count = CASE WHEN rate_limits.window_start < now() - make_interval(secs => $2) THEN 1 ELSE rate_limits.count + 1 END,
       window_start = CASE WHEN rate_limits.window_start < now() - make_interval(secs => $2) THEN now() ELSE rate_limits.window_start END
     RETURNING count`,
    [key, seconds],
  );
  if (row.count > max) fail(429, 'Too many attempts. Please wait a few minutes and try again.');
}
