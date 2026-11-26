import { esc } from '../lib/http.js';

export const NAV = [['/', 'Home'], ['/shop', 'Shop Drinks'], ['/customize', 'Customize & Preorder'], ['/about', 'About & Contact']];

const ICONS = {
  bag: '<path d="M6 8h12l1 12H5L6 8Z"/><path d="M9 8V7a3 3 0 0 1 6 0v1"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  chat: '<path d="M4 20l1.6-4.3A8 8 0 1 1 8.5 18.6L4 20Z"/><path d="M9 9.5c.3 2.4 2.8 4.9 5.3 5.4l1.2-1.2-2-1-1 .8c-1-.4-2-1.5-2.5-2.5l.8-1-.9-2L9 9.5Z"/>',
  phone: '<path d="M6 4h3l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v3a2 2 0 0 1-2 2A14 14 0 0 1 4 6a2 2 0 0 1 2-2Z"/>',
  leaf: '<path d="M5 19C4 9 11 4 20 4c1 10-6 16-15 15Z"/><path d="M4 20c3-5 6-8 11-11"/>',
  bottle: '<path d="M10 3h4v3l2 3v11a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V9l2-3V3Z"/><path d="M8 12h8M8 17h8"/>',
  calendar: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M8 3v4M16 3v4"/>',
  card: '<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18M7 15h4"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
};
export const icon = (name) => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg>`;

export const waLink = (settings, text) => `https://wa.me/${settings.whatsapp}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
export const telLink = (n) => `tel:+234${String(n).replace(/\D/g, '').replace(/^(234|0)/, '')}`;

const brand = `<a class="brand" href="/"><span class="brand-mark"><img src="/img/logo-mark.png" alt="" width="40" height="36"></span><span>Earthy <em>Drinks</em></span></a>`;

export function layout({ settings, title, description, path, body, script, bodyClass = '', noindex = false, jsonLd, origin, demo, chrome = true }) {
  const s = settings;
  const policies = [['privacy', 'Privacy', s.policy_privacy], ['terms', 'Terms', s.policy_terms], ['refunds', 'Refunds & cancellations', s.policy_refunds], ['delivery', 'Collection & delivery', s.policy_delivery]].filter((p) => p[2]);
  const socials = [['Instagram', s.instagram_url], ['TikTok', s.tiktok_url], ['Facebook', s.facebook_url]].filter((x) => x[1]);
  const links = (current) => NAV.map(([href, label]) => `<li><a href="${href}"${current === href ? ' aria-current="page"' : ''}>${label}</a></li>`).join('');
  return `<!doctype html>
<html lang="en-NG">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
${noindex ? '<meta name="robots" content="noindex, nofollow"><meta name="referrer" content="no-referrer">' : `<link rel="canonical" href="${esc(origin + path)}">`}
<meta property="og:type" content="website"><meta property="og:site_name" content="${esc(s.business_name)}">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}">
<meta property="og:image" content="${esc(origin)}/img/og.jpg"><meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="${path === '/' ? '#4A0716' : '#0E2414'}">
<link rel="icon" href="/img/favicon-32.png" type="image/png"><link rel="apple-touch-icon" href="/img/apple-touch-icon.png">
<link rel="preload" href="/fonts/bricolage.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/fonts/dmsans.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/css/site.css">
${jsonLd ? `<script type="application/ld+json">${JSON.stringify(jsonLd).replace(/</g, '\\u003c')}</script>` : ''}
<script type="module" src="/js/${script || 'core'}.js"></script>
</head>
<body class="${[bodyClass, path === '/' ? 'is-home' : ''].filter(Boolean).join(' ')}" data-whatsapp="${esc(s.whatsapp)}">
<a class="skip" href="#main">Skip to content</a>
${demo ? '<aside aria-label="Demo notice"><p class="demo-banner">Demo mode: sample prices and test payments. Nothing here is a real offer.</p></aside>' : ''}
${s.announcement && chrome ? `<p class="announce">${esc(s.announcement)}</p>` : ''}
<header class="site-header">
  <div class="wrap header-row">
    ${brand}
    ${chrome ? `<nav aria-label="Main" class="main-nav"><ul>${links(path)}</ul></nav>` : '<p class="secure-note">Checkout</p>'}
    <div class="header-actions">
      ${chrome ? `<button class="icon-btn" type="button" data-open="cart-drawer" aria-label="Open cart">${icon('bag')}<span class="count" data-cart-count hidden>0</span></button>
      <a class="btn btn-small header-cta" href="/shop">Order Now</a>
      <button class="icon-btn menu-btn" type="button" data-open="menu-drawer" aria-label="Open menu">${icon('menu')}</button>`
    : '<a class="text-link" href="/cart">Back to cart</a>'}
    </div>
  </div>
</header>
<main id="main" tabindex="-1">${body}</main>
${chrome ? `<footer class="site-footer">
  <div class="wrap footer-grid">
    <div class="footer-intro"><p class="footer-brand">Natural drinks from the goodness of the earth.</p><a class="btn btn-lime" href="/shop">Order Now</a></div>
    <nav aria-label="Footer"><h2>Explore</h2><ul>${links('')}</ul></nav>
    <div><h2>Talk to us</h2><ul>
      <li><a href="${telLink(s.phone_primary)}">${esc(s.phone_primary)}</a></li>
      ${s.phone_secondary ? `<li><a href="${telLink(s.phone_secondary)}">${esc(s.phone_secondary)}</a></li>` : ''}
      <li><a href="${waLink(s)}" data-track="footer" rel="noopener">WhatsApp</a></li>
      ${s.contact_email ? `<li><a href="mailto:${esc(s.contact_email)}">${esc(s.contact_email)}</a></li>` : ''}
      ${socials.map(([n, u]) => `<li><a href="${esc(u)}" rel="noopener">${n}</a></li>`).join('')}
    </ul></div>
    ${s.opening_hours || s.address || s.pickup_location ? `<div><h2>Visit and collect</h2><ul>
      ${s.pickup_location ? `<li>${esc(s.pickup_location)}</li>` : ''}${s.address ? `<li>${esc(s.address)}</li>` : ''}${s.opening_hours ? `<li>${esc(s.opening_hours)}</li>` : ''}</ul></div>` : ''}
  </div>
  <p class="footer-word" aria-hidden="true">Earthy Drinks</p>
  <div class="wrap footer-base"><p>© ${new Date().getFullYear()} Earthy Drinks</p>${policies.length ? `<ul>${policies.map(([slug, label]) => `<li><a href="/policies/${slug}">${label}</a></li>`).join('')}</ul>` : ''}</div>
</footer>
<aside aria-label="WhatsApp"><a class="wa-float" href="${waLink(s, 'Hello Earthy Drinks, I have a question.')}" data-track="float" rel="noopener" aria-label="Chat with Earthy Drinks on WhatsApp">${icon('chat')}</a></aside>
<dialog id="menu-drawer" class="drawer" aria-label="Menu"><div class="drawer-head"><p class="drawer-title">Menu</p><button class="icon-btn" type="button" data-close aria-label="Close menu">${icon('close')}</button></div>
  <nav aria-label="Mobile"><ul class="menu-list">${links(path)}</ul></nav><a class="btn btn-block" href="/shop">Order Now</a></dialog>
<dialog id="cart-drawer" class="drawer" aria-labelledby="cart-title"><div class="drawer-head"><h2 id="cart-title" class="drawer-title">Your cart</h2><button class="icon-btn" type="button" data-close aria-label="Close cart">${icon('close')}</button></div>
  <div data-cart-view></div></dialog>` : ''}
<div class="toast-region" role="status" aria-live="polite"></div>
</body></html>`;
}
