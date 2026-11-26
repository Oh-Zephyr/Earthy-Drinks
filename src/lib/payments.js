// Payment providers. "paystack" when a secret key is configured; "sandbox" only for
// local testing (never in production); otherwise online payment is switched off.
import { createHmac } from 'node:crypto';
import { safeEqual } from './auth.js';
import { fail, isProduction } from './http.js';

export function providerName() {
  if (process.env.PAYSTACK_SECRET_KEY) return 'paystack';
  if (process.env.PAYMENT_SANDBOX === '1' && !isProduction() && !process.env.VERCEL) return 'sandbox';
  return null;
}

// Replaceable in tests.
export const transport = { fetch: (...args) => fetch(...args) };
export const sandboxResults = new Map();

async function paystack(path, init = {}) {
  let res; let json;
  try {
    res = await transport.fetch(`https://api.paystack.co${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${process.env.PAYSTACK_SECRET_KEY}`, 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(12000),
    });
    json = await res.json();
  } catch {
    fail(502, 'The payment service did not respond. Nothing has been confirmed. Please try again.');
  }
  return { res, json };
}

export async function initialise({ reference, amount, email, callbackUrl, orderReference, siteOrigin }) {
  const provider = providerName();
  if (provider === 'sandbox') {
    return { provider, url: `${siteOrigin}/sandbox-pay/${encodeURIComponent(reference)}?return=${encodeURIComponent(callbackUrl)}` };
  }
  const { res, json } = await paystack('/transaction/initialize', {
    method: 'POST',
    body: JSON.stringify({ reference, amount, email, currency: 'NGN', callback_url: callbackUrl, metadata: { order_reference: orderReference } }),
  });
  const url = json?.data?.authorization_url;
  if (!res.ok || !json?.status || !/^https:\/\/checkout\.paystack\.com\//.test(url || '')) {
    fail(502, 'Payment could not be started. You have not been charged. Please try again.');
  }
  return { provider, url };
}

/** Ask the provider what really happened. Returns {state:'success'|'failed'|'pending', amount, currency, reference}. */
export async function verify(provider, reference) {
  if (provider === 'sandbox') {
    if (providerName() !== 'sandbox') return { state: 'pending' };
    return sandboxResults.get(reference) || { state: 'pending' };
  }
  const { res, json } = await paystack(`/transaction/verify/${encodeURIComponent(reference)}`);
  const d = json?.data;
  if (!res.ok || !json?.status || !d) return { state: 'pending' };
  // "abandoned"/"ongoing"/"pending" can still be completed, so only definite outcomes are final.
  const state = d.status === 'success' ? 'success' : ['failed', 'reversed'].includes(d.status) ? 'failed' : 'pending';
  return { state, amount: Number(d.amount), currency: d.currency, reference: d.reference };
}

/**
 * Check a Paystack webhook. Supports the signed-secret header (Paystack-Signature: t=..,v1=keyid:hex)
 * when PAYSTACK_WEBHOOK_SECRET is set, and the older x-paystack-signature (secret key) header.
 */
export function validWebhook(headers, raw, now = Date.now()) {
  const key = process.env.PAYSTACK_SECRET_KEY;
  if (!key) return false;
  const signing = process.env.PAYSTACK_WEBHOOK_SECRET;
  const modern = headers['paystack-signature'];
  if (signing && modern) {
    const parts = String(modern).split(',').map((p) => p.trim());
    const t = parts.find((p) => p.startsWith('t='))?.slice(2);
    if (!t || !/^\d+$/.test(t) || Math.abs(now / 1000 - Number(t)) > 300) return false;
    const expected = createHmac('sha512', signing).update(`${t}.`).update(raw).digest('hex');
    return parts.filter((p) => p.startsWith('v1=')).some((p) => safeEqual(p.slice(3).split(':').slice(1).join(':'), expected));
  }
  const legacy = headers['x-paystack-signature'];
  if (!legacy) return false;
  return safeEqual(String(legacy), createHmac('sha512', key).update(raw).digest('hex'));
}
