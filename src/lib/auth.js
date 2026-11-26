import { randomBytes, scrypt as scryptCb, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
const scrypt = promisify(scryptCb);

export const sha256 = (s) => createHash('sha256').update(s).digest('hex');
export const randomToken = (n = 24) => randomBytes(n).toString('base64url');

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await scrypt(password, salt, 64);
  return `scrypt$${salt.toString('hex')}$${key.toString('hex')}`;
}

export async function checkPassword(password, stored) {
  const [, salt, hex] = String(stored).split('$');
  if (!salt || !hex) return false;
  const expected = Buffer.from(hex, 'hex');
  const key = await scrypt(password, Buffer.from(salt, 'hex'), expected.length);
  return timingSafeEqual(key, expected);
}

export const safeEqual = (a, b) => {
  const x = Buffer.from(String(a)); const y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
};
