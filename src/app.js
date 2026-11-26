import { getDb } from './db.js';
import { send, securityHeaders, siteUrl, HttpError, esc } from './lib/http.js';
import { loadCatalog } from './lib/pricing.js';
import { publicRoutes } from './routes/public.js';
import { adminRoutes } from './routes/admin.js';
import { layout } from './views/layout.js';
import * as pages from './views/pages.js';

const HTML = 'text/html; charset=utf-8';
const POLICIES = { privacy: ['Privacy', 'policy_privacy'], terms: ['Terms', 'policy_terms'], refunds: ['Refunds and cancellations', 'policy_refunds'], delivery: ['Collection and delivery', 'policy_delivery'] };

async function page(ctx) {
  const { db, req, res, path, url } = ctx;
  if (path === '/admin') {
    return send(res, 200, `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Owner dashboard | Earthy Drinks</title><link rel="icon" href="/img/favicon-32.png"><link rel="stylesheet" href="/css/site.css"><link rel="stylesheet" href="/css/admin.css"><script type="module" src="/js/admin.js"></script></head><body class="admin"><div id="app"><p class="wrap section">Loading…</p></div><div class="toast-region" role="status" aria-live="polite"></div></body></html>`, HTML);
  }
  const origin = siteUrl(req);
  if (path === '/robots.txt') return send(res, 200, `User-agent: *\nDisallow: /admin\nDisallow: /api/\nDisallow: /checkout\nDisallow: /order/\nDisallow: /cart\nSitemap: ${origin}/sitemap.xml\n`, 'text/plain; charset=utf-8');

  const catalog = await loadCatalog(db);
  const settings = catalog.settings;
  if (path === '/sitemap.xml') {
    const urls = ['/', '/shop', '/customize', '/about', ...catalog.products.map((p) => `/shop/${p.slug}`), ...Object.entries(POLICIES).filter(([, [, k]]) => settings[k]).map(([s]) => `/policies/${s}`)];
    return send(res, 200, `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.map((u) => `<url><loc>${esc(origin + u)}</loc></url>`).join('')}</urlset>`, 'application/xml');
  }
  const render = (status, o) => send(res, status, layout({ settings, path, origin, demo: process.env.DEMO_MODE === '1', ...o }), HTML);

  if (path === '/') return render(200, { title: 'Earthy Drinks | Natural fruit juices, tigernut, zobo and custom mixes', description: 'Order watermelon, pineapple and orange juice, tigernut drink and zobo, or build your own fruit mix and preorder it from Earthy Drinks.', body: pages.home(catalog), script: 'shop' });
  if (path === '/shop') return render(200, { title: 'Shop natural drinks | Earthy Drinks', description: 'Browse Earthy Drinks fruit juices, tigernut drink and zobo, with sizes, prices and availability.', body: pages.shop(catalog, url.searchParams.get('category')), script: 'shop' });
  const prod = path.match(/^\/shop\/([a-z0-9-]+)$/);
  if (prod) {
    const p = catalog.products.find((x) => x.slug === prod[1]);
    if (p) {
      const jsonLd = p.variants.length && process.env.DEMO_MODE !== '1' ? {
        '@context': 'https://schema.org', '@type': 'Product', name: `Earthy Drinks ${p.name}`, description: p.description,
        ...(p.image ? { image: origin + (/^\/img\/[a-z-]+$/.test(p.image) ? `${p.image}-800.webp` : p.image) } : {}),
        offers: p.variants.map((v) => ({ '@type': 'Offer', name: v.size, price: (v.price / 100).toFixed(2), priceCurrency: 'NGN', availability: `https://schema.org/${v.inStock ? 'InStock' : 'OutOfStock'}`, url: `${origin}${path}` })),
      } : null;
      return render(200, { title: `${p.name} | Earthy Drinks`, description: p.description || `Order ${p.name} from Earthy Drinks.`, body: pages.product(catalog, p), script: 'shop', jsonLd, bodyClass: 'has-sticky' });
    }
  }
  if (path === '/customize') return render(200, { title: 'Create your own fruit mix | Earthy Drinks', description: 'Choose from the fruits available now, pick your bottles and preorder your own Earthy Drinks blend.', body: pages.customize(catalog), script: 'customize', bodyClass: 'has-sticky' });
  if (path === '/about') return render(200, { title: 'About and contact | Earthy Drinks', description: 'Meet Earthy Drinks, call or WhatsApp us, read common questions and suggest your next flavour.', body: pages.about(catalog), script: 'about' });
  if (path === '/cart') return render(200, { title: 'Your cart | Earthy Drinks', description: 'Review your Earthy Drinks order.', body: pages.cartPage(), noindex: true });
  if (path === '/checkout') return render(200, { title: 'Checkout | Earthy Drinks', description: 'Complete your Earthy Drinks order.', body: pages.checkoutPage(), script: 'checkout', noindex: true, chrome: false });
  const order = path.match(/^\/order\/(ED-[A-Z0-9]{8})\/[A-Za-z0-9_-]{32,80}$/);
  if (order) return render(200, { title: `Order ${order[1]} | Earthy Drinks`, description: 'Your Earthy Drinks order.', body: pages.orderPage(order[1]), script: 'order', noindex: true });
  const pol = path.match(/^\/policies\/([a-z]+)$/);
  if (pol && POLICIES[pol[1]] && settings[POLICIES[pol[1]][1]]) {
    const [title, key] = POLICIES[pol[1]];
    return render(200, { title: `${title} | Earthy Drinks`, description: `${title} information for Earthy Drinks customers.`, body: pages.policy(title, settings[key]) });
  }
  return render(404, { title: 'Page not found | Earthy Drinks', description: 'This page could not be found.', body: pages.notFound(), noindex: true });
}

export async function handle(req, res) {
  securityHeaders(res);
  let path = '/';
  try {
    const url = new URL(req.url, 'http://internal');
    // Vercel rewrites every non-file request to /api/index and passes the original path along.
    if (url.searchParams.has('__path')) {
      path = `/${url.searchParams.get('__path')}`;
      url.searchParams.delete('__path');
    } else path = url.pathname;
    if (path.length > 1) path = path.replace(/\/+$/, '') || '/';
    const db = await getDb();
    const ctx = { db, req, res, path, url };
    if ((await publicRoutes(ctx)) !== false) return;
    if ((await adminRoutes(ctx)) !== false) return;
    if (path.startsWith('/api/')) return send(res, 404, { error: 'Not found.' });
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'Method not allowed.' });
    await page(ctx);
  } catch (err) {
    if (err instanceof HttpError) return send(res, err.status, { error: err.message, details: err.details });
    // Never log request bodies, tokens or customer details.
    console.error('Request failed:', req.method, path.replace(/^\/order\/.*/, '/order/…'), err.message);
    if (res.headersSent) return res.end();
    if (path.startsWith('/api/')) return send(res, 500, { error: 'Something went wrong on our side. Please try again.' });
    return send(res, 500, '<!doctype html><meta charset="utf-8"><title>Earthy Drinks</title><p>Something went wrong. Please refresh, or WhatsApp us on <a href="https://wa.me/2349012704049">+234 901 270 4049</a>.</p>', HTML);
  }
}
