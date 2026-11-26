// Create or reset an owner account:  ADMIN_EMAIL=... ADMIN_PASSWORD=... npm run create-admin
import { getDb, closeDb } from '../src/db.js';
import { hashPassword } from '../src/lib/auth.js';
try { process.loadEnvFile(); } catch { /* no .env file */ }
const email = String(process.env.ADMIN_EMAIL || '').trim().toLowerCase();
const password = String(process.env.ADMIN_PASSWORD || '');
if (!email || password.length < 12) { console.error('Set ADMIN_EMAIL and an ADMIN_PASSWORD of at least 12 characters.'); process.exit(1); }
const db = await getDb();
await db.query(
  `INSERT INTO users (email,password_hash,role) VALUES ($1,$2,'owner')
   ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash, role = 'owner', active = true`,
  [email, await hashPassword(password)]);
await db.query('DELETE FROM sessions WHERE user_id = (SELECT id FROM users WHERE email = $1)', [email]);
console.log(`Owner account ready for ${email}.`);
await closeDb();
