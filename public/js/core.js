// Shared storefront behaviour: cart, drawers, notices, analytics.
export const $ = (s, root = document) => root.querySelector(s);
export const $$ = (s, root = document) => [...root.querySelectorAll(s)];
export const money = (kobo) => `₦${(kobo / 100).toLocaleString('en-NG', { minimumFractionDigits: kobo % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
export const longDate = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
export const lagosTime = (t) => new Date(t).toLocaleString('en-GB', { weekday: 'long', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Africa/Lagos' });
export const whatsapp = (text) => `https://wa.me/${document.body.dataset.whatsapp}?text=${encodeURIComponent(text)}`;

/** Tiny DOM builder. Text is always set as text, never as HTML. */
export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === false || v == null) continue;
    if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (k === 'class') node.className = v;
    else node.setAttribute(k, v === true ? '' : v);
  }
  node.append(...children.flat().filter((c) => c != null && c !== false));
  return node;
}

export const storage = {
  get(key, fallback, area = 'localStorage') { try { return JSON.parse(window[area].getItem(key)) ?? fallback; } catch { return fallback; } },
  set(key, value, area = 'localStorage') { try { window[area].setItem(key, JSON.stringify(value)); } catch { /* private mode: keep going */ } },
  remove(key, area = 'localStorage') { try { window[area].removeItem(key); } catch { /* ignore */ } },
};

export async function api(path, { method = 'GET', body, headers = {} } = {}) {
  let res;
  try {
    res = await fetch(path, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
  } catch {
    throw Object.assign(new Error('You seem to be offline. Your selections are saved. Please try again.'), { offline: true });
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || 'Something went wrong. Please try again.'), { status: res.status, details: data.details });
  return data;
}

let catalogPromise;
export const getCatalog = (fresh = false) => {
  if (fresh || !catalogPromise) catalogPromise = api('/api/catalog').catch((e) => { catalogPromise = undefined; throw e; });
  return catalogPromise;
};

// ---- Anonymous analytics: no names, phone numbers, addresses or cookies. ----
export function track(name, props = {}) {
  if (navigator.doNotTrack === '1' || navigator.globalPrivacyControl) return;
  fetch('/api/events', { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, props, device: matchMedia('(max-width: 899px)').matches ? 'mobile' : 'desktop' }) }).catch(() => {});
}

// ---- Cart ----
let memory = null;
const valid = (i) => i && Number.isInteger(i.qty) && i.qty > 0 && (i.kind === 'product' ? Number.isInteger(i.variantId) : i.kind === 'mix' && Array.isArray(i.fruitIds));
const same = (a, b) => a.kind === b.kind && (a.kind === 'product' ? a.variantId === b.variantId : a.sizeId === b.sizeId && String([...a.fruitIds].sort()) === String([...b.fruitIds].sort()));
export const cart = {
  items() { const saved = storage.get('ed_cart', memory); return Array.isArray(saved) ? saved.filter(valid) : []; },
  save(items) { memory = items; storage.set('ed_cart', items); updateCount(true); document.dispatchEvent(new CustomEvent('cart:change')); },
  /** Returns the cart as it would look with this item added. */
  with(item) {
    const items = this.items();
    const found = items.find((i) => same(i, item));
    if (found) found.qty += item.qty; else items.push({ ...item });
    return items;
  },
  setQty(index, qty) { const items = this.items(); if (items[index]) { items[index].qty = qty; this.save(items); } },
  remove(index) { const items = this.items(); const [gone] = items.splice(index, 1); this.save(items); if (gone) track('remove_from_cart', { kind: gone.kind, qty: gone.qty }); },
  clear() { this.save([]); },
};

function updateCount(bump) {
  const n = cart.items().reduce((s, i) => s + i.qty, 0);
  for (const badge of $$('[data-cart-count]')) {
    badge.textContent = n > 99 ? '99+' : n; badge.hidden = !n;
    badge.parentElement.setAttribute('aria-label', n ? `Open cart, ${n} bottle${n === 1 ? '' : 's'}` : 'Open cart');
    if (bump) { badge.classList.remove('bump'); void badge.offsetWidth; badge.classList.add('bump'); }
  }
}

/** Validate with the server first, so we never confirm something that cannot be bought. */
export async function addToCart(item) {
  const items = cart.with(item);
  const quote = await api('/api/quote', { method: 'POST', body: { items } });
  const index = items.findIndex((i) => same(i, item));
  const line = quote.lines[index];
  if (line.error) throw new Error(line.error);
  cart.save(items);
  track('add_to_cart', { kind: item.kind, qty: item.qty, item: line.name, value: line.unitPrice * item.qty });
  toast(`Added to cart: ${line.name}`, { action: 'View Cart', onAction: openCart });
}

export function toast(message, { action, onAction, error = false } = {}) {
  const region = $('dialog[open] .toast-region') || $('.toast-region');
  if (!region) return;
  const node = el('div', { class: `toast${error ? ' is-error' : ''}` }, el('span', {}, message),
    action && el('button', { type: 'button', onclick: () => { node.remove(); onAction(); } }, action));
  region.replaceChildren(node);
  setTimeout(() => node.remove(), error ? 7000 : 4500);
}

// ---- Cart view (drawer and /cart page share this) ----
const PHOTOS = { 'watermelon-juice': 'watermelon', 'pineapple-juice': 'pineapple', 'orange-juice': 'orange', 'mango-juice': 'mango', 'cucumber-juice': 'cucumber', 'tigernut-drink': 'tigernut', 'zobo-drink': 'zobo' };
const thumbSrc = (line) => {
  // A mix carries its first fruit's image: show the fruit photo in place of the starter illustration.
  const fruit = /^\/img\/fruit\/(watermelon|pineapple|orange|mango|cucumber|apple)\.svg$/.exec(line.image || '');
  if (fruit) return `/img/cut/${fruit[1]}-360.webp`;
  if (line.image) return /^\/img\/[a-z-]+$/.test(line.image) ? `${line.image}-480.webp` : line.image;
  const photo = line.kind === 'mix' ? 'mix' : PHOTOS[line.slug];
  return photo ? `/img/photo/${photo}-480.webp` : '/img/fruit/generic.svg';
};
let renderSeq = 0;

export async function renderCart(view) {
  const items = cart.items();
  const onPage = view.hasAttribute('data-page');
  if (!items.length) {
    const recent = storage.get('ed_last_order', null);
    view.replaceChildren(el('div', { class: 'empty' }, el(onPage ? 'h2' : 'h3', { class: 'h3' }, 'Your cart is empty.'), el('p', {}, 'Pick a favourite or build your own blend.'),
      el('a', { class: 'btn', href: '/shop' }, 'Browse Drinks'),
      recent && el('p', {}, el('a', { class: 'text-link', href: recent.url }, `View My Order ${recent.reference}`))));
    return;
  }
  const seq = `${++renderSeq}`; view.dataset.seq = seq;
  if (!view.querySelector('.line')) view.replaceChildren(el('div', { class: 'skeleton', style: 'height:260px', 'aria-label': 'Loading your cart' }));
  view.setAttribute('aria-busy', 'true');
  let quote;
  try { quote = await api('/api/quote', { method: 'POST', body: { items } }); } catch (err) {
    view.replaceChildren(el('div', { class: 'empty' }, el('p', {}, err.message), el('button', { class: 'btn', type: 'button', onclick: () => renderCart(view) }, 'Try again')));
    return;
  } finally { view.removeAttribute('aria-busy'); }
  if (view.dataset.seq !== seq) return;
  const focusKey = view.contains(document.activeElement) ? document.activeElement.dataset.key : null;
  const lines = quote.lines.map((l, i) => {
    const step = (d, label, disabled) => el('button', { type: 'button', 'data-key': `${i}:${d}`, 'aria-label': `${label} ${l.name}`, disabled, onclick: () => cart.setQty(i, Math.max(1, items[i].qty + d)) }, d < 0 ? '−' : '+');
    return el('li', { class: 'line' },
      el('div', { class: 'thumb', style: `--accent:${l.accent || '#B9D879'}` }, el('img', { src: thumbSrc(l), class: l.image ? null : 'cover', alt: '', width: 72, height: 90 })),
      el('div', {}, el(onPage ? 'h2' : 'h3', {}, l.name), el('p', {}, [l.size, l.fruitNames].filter(Boolean).join(' · ')),
        l.unitPrice ? el('p', {}, `${money(l.unitPrice)} each`) : null,
        el('div', { class: 'line-controls' },
          el('span', { class: 'stepper' }, step(-1, 'Fewer', items[i].qty <= 1),
            el('input', { type: 'number', inputmode: 'numeric', min: 1, max: 1000, value: items[i].qty, 'aria-label': `Quantity of ${l.name}`, 'data-key': `${i}:q`, onchange: (e) => cart.setQty(i, Math.min(1000, Math.max(1, Math.round(Number(e.target.value)) || 1))) }),
            step(1, 'More', Boolean(l.error))),
          l.kind === 'mix' && el('a', { class: 'text-link', href: `/customize?edit=${i}` }, 'Edit'),
          el('button', { class: 'text-link', type: 'button', 'data-key': `${i}:x`, 'aria-label': `Remove ${l.name}`, onclick: () => cart.remove(i) }, 'Remove'),
          !l.error && el('strong', {}, money(l.total))),
        l.error && el('p', { class: 'form-error', role: 'alert' }, l.error)));
  });
  const foot = [
    el('dl', { class: 'totals' }, el('div', { class: 'grand' }, el('dt', {}, 'Subtotal'), el('dd', {}, money(quote.subtotal)))),
    el('p', { class: 'muted' }, 'Any delivery fee is shown at checkout, before you pay.'),
    quote.ok ? el('a', { class: 'btn btn-block', href: '/checkout' }, 'Proceed to Checkout')
      : el('button', { class: 'btn btn-block', disabled: true }, 'Fix the items above to continue'),
    onPage ? el('a', { class: 'text-link', href: '/shop' }, 'Continue shopping')
      : el('button', { class: 'text-link', type: 'button', onclick: () => view.closest('dialog').close() }, 'Continue shopping'),
  ];
  const suggestion = el('div');
  view.replaceChildren(el('ul', {}, lines), ...foot, suggestion);
  if (focusKey) (view.querySelector(`[data-key="${focusKey}"]:not(:disabled)`) || view.querySelector('[data-key]:not(:disabled)'))?.focus();
  // One optional extra drink, below the checkout button so it never gets in the way.
  getCatalog().then((c) => {
    const inCart = new Set(items.map((i) => i.variantId));
    const p = c.products.find((x) => x.status === 'available' && !x.variants.some((v) => inCart.has(v.id)));
    const v = p?.variants.find((x) => x.inStock);
    if (!v || view.dataset.seq !== seq) return;
    suggestion.replaceChildren(el('div', { class: 'suggest' }, el('p', {}, `Also available: ${p.name}, ${v.size}, ${money(v.price)}`),
      el('button', { class: 'btn btn-outline btn-small', type: 'button', onclick: () => addToCart({ kind: 'product', variantId: v.id, qty: 1 }).catch((e) => toast(e.message, { error: true })) }, 'Add')));
  }).catch(() => {});
}

export function openCart() {
  const drawer = $('#cart-drawer');
  if (!drawer) { location.assign('/cart'); return; }
  if ($('[data-cart-view][data-page]')) { $('[data-cart-view][data-page]').scrollIntoView(); return; }
  if (!drawer.querySelector('.toast-region')) drawer.append(el('div', { class: 'toast-region', role: 'status', 'aria-live': 'polite' }));
  if (!drawer.open) {
    drawer.showModal();
    // If the control that opened the cart has gone (a notification button), return focus to the cart icon.
    drawer.addEventListener('close', () => requestAnimationFrame(() => { if (document.activeElement === document.body) $('.site-header [data-open="cart-drawer"]')?.focus(); }), { once: true });
  }
  renderCart($('[data-cart-view]', drawer));
}

document.addEventListener('click', (e) => {
  const opener = e.target.closest('[data-open]');
  if (opener) { if (opener.dataset.open === 'cart-drawer') openCart(); else document.getElementById(opener.dataset.open)?.showModal(); }
  const dialog = e.target.closest('dialog');
  // Close on the close button, or on a click on the dimmed backdrop.
  if (dialog && (e.target.closest('[data-close]') || (e.target === dialog && e.clientX < dialog.getBoundingClientRect().left))) dialog.close();
  const wa = e.target.closest('a[href^="https://wa.me/"]');
  if (wa) track('whatsapp_click', { place: wa.dataset.track || 'link' });
});
document.addEventListener('cart:change', () => {
  const page = $('[data-cart-view][data-page]');
  if (page) renderCart(page);
  else if ($('#cart-drawer')?.open) renderCart($('#cart-drawer [data-cart-view]'));
});
addEventListener('storage', (e) => { if (e.key === 'ed_cart') { updateCount(); document.dispatchEvent(new CustomEvent('cart:change')); } });

updateCount();
if ($('[data-cart-view][data-page]')) renderCart($('[data-cart-view][data-page]'));

// On the home page the header sits clear over the opening scene until the visitor scrolls.
const header = $('.site-header');
if (header && document.body.classList.contains('is-home')) {
  const sync = () => header.classList.toggle('at-top', scrollY < 24);
  addEventListener('scroll', sync, { passive: true });
  sync();
}
