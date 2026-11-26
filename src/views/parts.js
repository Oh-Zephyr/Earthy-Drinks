import { esc } from '../lib/http.js';
import { providerName } from '../lib/payments.js';
import { naira, longDate, lagosTime } from '../format.js';
import { icon, waLink } from './layout.js';
import { INGREDIENT, COMPANION, isCutBottle, cutImg, photoImg } from './media.js';

/**
 * The drink's bottle photo when there is one. Otherwise a photograph of the main ingredient,
 * clearly marked as waiting for a bottle photo (never a made-up bottle).
 */
export function productImage(p, { eager = false, sizes = '(min-width:1024px) 22vw, 45vw', note = true } = {}) {
  const load = eager ? 'fetchpriority="high"' : 'loading="lazy"';
  const chip = note ? '<span class="photo-note">Bottle photo coming soon</span>' : '';
  if (!p.image) {
    const photo = INGREDIENT[p.slug];
    if (photo) return `${photoImg(photo, { cls: 'ingredient', sizes, eager })}${chip}`;
    return `<img class="art" src="/img/fruit/generic.svg" alt="" width="200" height="200" ${load}>${chip}`;
  }
  if (isCutBottle(p.image)) {
    return `<img class="bottle" src="${p.image}-480.webp" srcset="${p.image}-480.webp 480w, ${p.image}-800.webp 800w" sizes="${sizes}" alt="Bottle of Earthy Drinks ${esc(p.name.toLowerCase())}" width="480" height="600" ${load} decoding="async">`;
  }
  return `<img class="bottle upload" src="${esc(p.image)}" alt="Earthy Drinks ${esc(p.name.toLowerCase())}" width="480" height="600" ${load}>`;
}

/** A piece of real fruit tucked beside a cut-out bottle. */
export const companion = (p, sizes = '140px') => (isCutBottle(p.image) && COMPANION[p.slug] ? cutImg(COMPANION[p.slug], 'companion', { sizes }) : '');

export const stepper = (max, label) => `<div class="stepper" data-stepper><button type="button" data-step="-1" aria-label="Fewer ${esc(label)}">−</button>
<input type="number" inputmode="numeric" value="1" min="1" max="${max}" aria-label="Quantity of ${esc(label)}" data-qty><button type="button" data-step="1" aria-label="More ${esc(label)}">+</button></div>`;

export function buyBox(p, settings) {
  if (p.status === 'unpriced') {
    return `<p class="price price-pending">Price to be confirmed</p>
<a class="btn btn-outline btn-block" rel="noopener" data-track="product" href="${waLink(settings, `Hello Earthy Drinks, is ${p.name} available, and what is the price?`)}">Ask on WhatsApp</a>`;
  }
  const first = p.variants.find((v) => v.inStock) || p.variants[0];
  const max = (v) => Math.min(settings.max_qty_per_line, v.available ?? settings.max_qty_per_line) || 1;
  const options = p.variants.length > 1
    ? `<label class="size-label"><span class="sr">Size of ${esc(p.name)}</span><select data-variant>${p.variants.map((v) => `<option value="${v.id}" data-price="${v.price}" data-max="${max(v)}" data-stock="${v.inStock ? 1 : 0}"${v.id === first.id ? ' selected' : ''}>${esc(v.size)}${v.inStock ? '' : ' (sold out)'}</option>`).join('')}</select></label>`
    : `<p class="size-single">${esc(first.size)}<input type="hidden" data-variant value="${first.id}" data-price="${first.price}" data-max="${max(first)}" data-stock="${first.inStock ? 1 : 0}"></p>`;
  if (p.status === 'sold-out') {
    return `${options}<p class="price">${naira(first.price)}</p><button class="btn btn-block" disabled>Sold out</button>
<a class="text-link" href="/about?topic=availability&amp;item=${encodeURIComponent(p.name)}#feedback">Notify me when available</a>`;
  }
  const low = first.available != null && first.available <= 5 && first.available > 0;
  return `${options}<p class="price"><span data-price-out>${naira(first.price)}</span></p>
<p class="stock-note" data-stock-note>${low ? `${first.available} left` : ''}</p>
<div class="buy-row">${stepper(max(first), p.name)}<button class="btn" type="button" data-add>Add to Cart</button></div>`;
}

export function productCard(p, settings, heading = 'h3') {
  const status = { available: 'Available', 'sold-out': 'Sold out', unpriced: 'Ask for availability' }[p.status];
  return `<article class="product" data-product data-id="${p.id}" data-slug="${p.slug}" data-name="${esc(p.name)}" data-category="${p.category}" data-status="${p.status}" style="--accent:${esc(p.accent)}">
  <a class="stage" href="/shop/${p.slug}" tabindex="-1" aria-hidden="true">${productImage(p)}${companion(p)}</a>
  <p class="badge badge-${p.status}">${status}</p>
  <${heading} class="product-name"><a href="/shop/${p.slug}">${esc(p.name)}</a></${heading}>
  <p class="product-desc">${esc(p.description)}</p>
  <div class="buy">${buyBox(p, settings)}</div>
</article>`;
}

/** The ordering window, straight from the owner's schedule. */
export function schedulePanel(c) {
  const next = c.dates.open[0];
  const soon = c.dates.upcoming[0];
  if (!c.settings.ordering_open) return { state: 'paused', title: 'Ordering is paused', text: 'Message us and we will tell you when it reopens.' };
  if (next) {
    return { state: 'open', title: `Ordering is open for ${longDate(next.date)}`, text: `${next.label}. ${providerName() ? 'Order and pay' : 'Order'} before ${lagosTime(next.closesAt)}.` };
  }
  if (soon) return { state: 'soon', title: `Orders for ${longDate(soon.date)} open ${lagosTime(soon.opensAt)}`, text: soon.label };
  return { state: 'none', title: 'No order dates are open yet', text: 'Message us on WhatsApp to ask about the next batch.' };
}

export const faqList = (faqs) => faqs.map((f) => `<details class="faq"><summary>${esc(f.q)}</summary><p>${esc(f.a)}</p></details>`).join('');

export const steps = (items) => `<ol class="how">${items.map(([i, t, d]) => `<li><span class="how-icon">${icon(i)}</span><h3>${t}</h3><p>${d}</p></li>`).join('')}</ol>`;
