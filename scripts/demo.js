// Try the whole flow on your own computer with SAMPLE prices and pretend payments.
// Uses a throwaway database held in memory (reset on every start). Refuses to touch a real one.
if (process.env.DATABASE_URL || process.env.VERCEL || process.env.NODE_ENV === 'production') {
  console.error('Demo mode only runs locally without DATABASE_URL.'); process.exit(1);
}
const password = process.env.DEMO_ADMIN_PASSWORD || (await import('node:crypto')).randomBytes(12).toString('base64url');
Object.assign(process.env, { PGLITE_DIR: process.env.PGLITE_DIR || 'memory://', DEMO_MODE: '1', PAYMENT_SANDBOX: '1', PAYSTACK_SECRET_KEY: '', RESEND_API_KEY: '' });
const { getDb } = await import('../src/db.js');
const { loadDemoData } = await import('./demo-data.js');
const { createApp, shutdownCleanly } = await import('../server.js');
const db = await getDb();
await loadDemoData(db, password);
const port = Number(process.env.PORT || 3000);
shutdownCleanly();
createApp().listen(port, () => console.log(`
Demo running:  http://localhost:${port}
Dashboard:     http://localhost:${port}/admin
Sign in:       demo@example.com / ${password}
All prices are samples. Payments are pretend. Everything resets when you stop it.`));
