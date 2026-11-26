import { fail } from './http.js';

export function str(v, field, { min = 0, max = 200, label = field } = {}) {
  if (v == null) v = '';
  if (typeof v !== 'string') fail(422, `${label} is not valid.`, { [field]: 'Not valid.' });
  const s = v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
  if (s.length < min) fail(422, `${label} is required.`, { [field]: min > 1 ? `Enter at least ${min} characters.` : 'This field is required.' });
  if (s.length > max) fail(422, `${label} is too long.`, { [field]: `Keep it under ${max} characters.` });
  return s;
}

export function int(v, field, { min = 0, max = 2_000_000_000, label = field, nullable = false } = {}) {
  if (v === null || v === undefined || v === '') {
    if (nullable) return null;
    fail(422, `${label} is required.`, { [field]: 'This field is required.' });
  }
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isInteger(n) || n < min || n > max) fail(422, `${label} must be a whole number from ${min} to ${max}.`, { [field]: 'Not a valid number.' });
  return n;
}

export const EMAIL = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]{2,}$/;

/** Accepts 080..., +23480... or 23480... and returns +234XXXXXXXXXX. */
export function nigerianPhone(v) {
  const d = String(v || '').replace(/[\s().-]/g, '');
  const m = d.match(/^(?:\+?234|0)([789]\d{9})$/);
  return m ? `+234${m[1]}` : null;
}
