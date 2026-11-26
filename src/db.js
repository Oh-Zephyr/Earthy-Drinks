// One tiny database interface over two Postgres engines:
//  - production: `pg` against DATABASE_URL (Supabase, Neon, etc.)
//  - local/dev/test: PGlite (real Postgres compiled to WASM, stored on disk)
import { readFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { seed, bootstrapOwner } from './seed.js';

let ready;

export function getDb() {
  ready ??= connect().catch((err) => { ready = undefined; throw err; });
  return ready;
}

async function connect() {
  const db = process.env.DATABASE_URL ? await pgDriver() : await pgliteDriver();
  await migrate(db);
  if (process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD) {
    await db.tx(async (q) => {
      await q.query('SELECT pg_advisory_xact_lock(727001)');
      await bootstrapOwner(q);
    });
  }
  return db;
}

/**
 * Create or update the tables, but only when schema.sql has changed. Re-running table
 * changes on every cold start would lock tables while customers are ordering.
 */
async function migrate(db) {
  const schema = readFileSync(new URL('./schema.sql', import.meta.url), 'utf8');
  const version = createHash('sha256').update(schema).digest('hex');
  const current = async (q) => {
    const [{ found }] = await q.query("SELECT to_regclass('public.schema_meta') IS NOT NULL AS found");
    return found && (await q.query('SELECT 1 FROM schema_meta WHERE version = $1', [version])).length > 0;
  };
  if (await current(db)) return;
  await db.tx(async (q) => {
    await q.query('SELECT pg_advisory_xact_lock(727001)');
    if (await current(q)) return; // another instance did it while we waited
    await q.exec(schema);
    await seed(q);
    await q.exec('CREATE TABLE IF NOT EXISTS schema_meta (version text PRIMARY KEY); ALTER TABLE schema_meta ENABLE ROW LEVEL SECURITY');
    await q.query('INSERT INTO schema_meta (version) VALUES ($1) ON CONFLICT (version) DO NOTHING', [version]);
  });
}

async function pgDriver() {
  const { default: pg } = await import('pg');
  pg.types.setTypeParser(1082, (v) => v);            // DATE stays 'YYYY-MM-DD'
  pg.types.setTypeParser(20, (v) => Number(v));      // BIGINT (kobo, counts)
  const url = new URL(process.env.DATABASE_URL);
  const local = ['localhost', '127.0.0.1'].includes(url.hostname);
  url.searchParams.delete('sslmode');
  // Set DATABASE_CA_CERT (PEM) to verify the server certificate.
  const ca = process.env.DATABASE_CA_CERT;
  const pool = new pg.Pool({
    connectionString: url.toString(),
    max: Number(process.env.DATABASE_POOL_MAX || 3),
    ssl: local ? false : ca ? { ca, rejectUnauthorized: true } : { rejectUnauthorized: false },
  });
  const wrap = (c) => ({
    query: async (sql, params) => (await c.query(sql, params)).rows,
    exec: async (sql) => { await c.query(sql); },
  });
  return {
    query: wrap(pool).query,
    async tx(fn) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const out = await fn(wrap(client));
        await client.query('COMMIT');
        return out;
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    },
    close: () => pool.end(),
  };
}

async function pgliteDriver() {
  if (process.env.VERCEL) throw new Error('DATABASE_URL is required in production.');
  const { PGlite, types } = await import('@electric-sql/pglite');
  const dir = process.env.PGLITE_DIR || '.data/pglite';
  if (dir !== 'memory://') mkdirSync(dir, { recursive: true });
  // Always pass the path as a string: with `undefined`, PGlite silently ignores the options.
  const lite = new PGlite(dir, {
    parsers: { [types.DATE]: (v) => v, [types.INT8]: (v) => Number(v) },
  });
  await lite.waitReady;
  const wrap = (c) => ({
    query: async (sql, params) => (await c.query(sql, params)).rows,
    exec: async (sql) => { await c.exec(sql); },
  });
  return {
    query: wrap(lite).query,
    tx: (fn) => lite.transaction((t) => fn(wrap(t))),
    close: () => lite.close(),
  };
}

/** Serialises everything that spends stock or capacity (checkout, payment commit). */
export const lockOrders = (q) => q.query('SELECT pg_advisory_xact_lock(727002)');

export async function closeDb() {
  if (!ready) return;
  const db = await ready;
  ready = undefined;
  await db.close();
}
