export class HttpError extends Error {
  constructor(status, message, details) { super(message); this.status = status; this.details = details; }
}
export const fail = (status, message, details) => { throw new HttpError(status, message, details); };

const PAYSTACK_HOSTS = 'https://checkout.paystack.com';
export function securityHeaders(res) {
  res.setHeader('Content-Security-Policy', [
    "default-src 'self'", "img-src 'self' data: blob:", "style-src 'self' 'unsafe-inline'", "script-src 'self'",
    "connect-src 'self'", "font-src 'self'", "object-src 'none'", "base-uri 'self'", `form-action 'self' ${PAYSTACK_HOSTS}`,
    "frame-ancestors 'none'",
  ].join('; '));
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (isProduction()) res.setHeader('Strict-Transport-Security', 'max-age=63072000; includeSubDomains');
}

export const isProduction = () => process.env.VERCEL_ENV === 'production' || process.env.NODE_ENV === 'production';

export function send(res, status, body, type = 'application/json; charset=utf-8', headers = {}) {
  const payload = type.startsWith('application/json') && !Buffer.isBuffer(body) ? JSON.stringify(body) : body;
  res.statusCode = status;
  res.setHeader('Content-Type', type);
  if (!res.hasHeader('Cache-Control')) res.setHeader('Cache-Control', 'no-store');
  for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
  res.end(payload);
}

export async function rawBody(req, limit = 100_000) {
  const tooBig = () => fail(413, 'That request is too large.');
  if (Buffer.isBuffer(req.rawBody)) { if (req.rawBody.length > limit) tooBig(); return req.rawBody; }
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) tooBig();
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export async function jsonBody(req, limit) {
  if (!String(req.headers['content-type'] || '').startsWith('application/json')) fail(415, 'Send JSON.');
  const buf = await rawBody(req, limit);
  let data;
  try { data = JSON.parse(buf.toString('utf8') || '{}'); } catch { fail(400, 'That request was not valid JSON.'); }
  if (!data || typeof data !== 'object' || Array.isArray(data)) fail(400, 'That request was not valid.');
  return data;
}

export function clientIp(req) {
  // x-real-ip is set by Vercel's proxy; x-forwarded-for is only trusted there.
  if (process.env.VERCEL) return String(req.headers['x-real-ip'] || req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return req.socket?.remoteAddress || 'local';
}

/** Public base URL used in payment callbacks and emails. Never taken from request headers in production. */
export function siteUrl(req) {
  if (process.env.SITE_URL) return process.env.SITE_URL.replace(/\/+$/, '');
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  if (isProduction()) throw new Error('SITE_URL must be set in production.');
  return `http://${req.headers.host || 'localhost:3000'}`;
}

export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
