// Local server: static files from /public, everything else through the app.
import { createServer } from 'node:http';
import { createReadStream, statSync } from 'node:fs';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { handle } from './src/app.js';
import { securityHeaders } from './src/lib/http.js';
import { closeDb } from './src/db.js';

const PUBLIC = fileURLToPath(new URL('./public', import.meta.url));
const TYPES = { '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.webmanifest': 'application/manifest+json' };

/** Close the local database cleanly on Ctrl+C; cutting it off mid-write can damage the files. */
export function shutdownCleanly() {
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => closeDb().catch(() => {}).finally(() => process.exit(0)));
  }
}

export function createApp() {
  return createServer((req, res) => {
    let pathname = '/';
    try { pathname = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { /* falls through to the app */ }
    const file = normalize(join(PUBLIC, pathname));
    if ((req.method === 'GET' || req.method === 'HEAD') && file.startsWith(PUBLIC + sep) && TYPES[extname(file)] && pathname !== '/robots.txt') {
      try {
        if (statSync(file).isFile()) {
          securityHeaders(res);
          res.writeHead(200, { 'Content-Type': TYPES[extname(file)], 'Cache-Control': 'public, max-age=3600' });
          return createReadStream(file).pipe(res);
        }
      } catch { /* not a static file */ }
    }
    return handle(req, res);
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  // Only when run directly, so that the demo and tests never pick up real credentials from .env.
  try { process.loadEnvFile(); } catch { /* no .env file */ }
  const port = Number(process.env.PORT || 3000);
  shutdownCleanly();
  createApp().listen(port, () => console.log(`Earthy Drinks is running at http://localhost:${port}`));
}
