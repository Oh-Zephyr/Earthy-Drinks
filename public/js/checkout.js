import { $, $$, el, money, longDate, lagosTime, storage, getCatalog, cart, api, toast, track, whatsapp } from './core.js';

const root = $('[data-checkout]');
const DETAILS = 'ed_checkout';
let catalog; let quote = null; let busy = false; let quoteSeq = 0;
const saved = storage.get(DETAILS, {}, 'sessionStorage');

const randomKey = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const setStep = (n) => { for (const p of $$('[data-progress]')) { const i = Number(p.dataset.progress); if (i === n) p.setAttribute('aria-current', 'step'); else p.removeAttribute('aria-current'); p.classList.toggle('done', i < n); } };

function field(name, label, attrs = {}, optional = false) {
  const tag = attrs.rows ? 'textarea' : 'input';
  const input = el(tag, { id: name, name, 'aria-describedby': `${name}-error`, ...attrs });
  input.value = saved[name] || '';
  return el('div', { class: 'field', 'data-field': name }, el('label', { for: name }, label, optional ? el('span', {}, ' (optional)') : null), input, el('p', { class: 'form-error', id: `${name}-error` }));
}

const CHECKS = {
  name: (v) => (v.trim().length < 2 ? 'Enter your full name.' : ''),
  phone: (v) => (/^(\+?234|0)[789]\d{9}$/.test(v.replace(/[\s().-]/g, '')) ? '' : 'Enter a Nigerian phone number, e.g. 0801 234 5678.'),
  email: (v) => (/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim()) ? '' : 'Enter an email address. The payment receipt goes there.'),
  address: (v) => (v.trim().length < 8 ? 'Enter the full delivery address.' : ''),
  zoneId: (v) => (v ? '' : 'Choose your delivery area.'),
};
function setError(name, message) {
  const input = $(`[name="${name}"]`, root); const out = $(`#${name}-error`);
  if (!input || !out) return;
  out.textContent = message || '';
  if (message) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid');
}

const selectedDate = () => { const v = $('input[name=date]:checked', root)?.value; if (!v) return null; const [optionId, date] = v.split('|'); return catalog.dates.open.find((d) => d.optionId === Number(optionId) && d.date === date) || null; };
const fulfilment = () => { const d = selectedDate(); return d ? { optionId: d.optionId, date: d.date, zoneId: Number($('[name=zoneId]', root)?.value) || null } : {}; };
const values = () => Object.fromEntries(['name', 'phone', 'email', 'address', 'notes'].map((n) => [n, $(`[name=${n}]`, root)?.value || '']));

function persist() {
  storage.set(DETAILS, { ...saved, ...values(), pick: $('input[name=date]:checked', root)?.value, zoneId: $('[name=zoneId]', root)?.value }, 'sessionStorage');
  Object.assign(saved, storage.get(DETAILS, {}, 'sessionStorage'));
}

function syncDelivery() {
  const delivery = selectedDate()?.method === 'delivery';
  for (const f of $$('[data-delivery]', root)) f.hidden = !delivery;
}

function whatsappOrder() {
  const d = selectedDate(); const v = values();
  const lines = quote.lines.map((l) => `- ${l.qty} x ${l.name} (${l.size})${l.fruitNames ? `: ${l.fruitNames}` : ''}`).join('\n');
  return whatsapp(`Hello Earthy Drinks, I would like to order:\n${lines}\nSubtotal: ${money(quote.subtotal)}${quote.fee ? `\nDelivery: ${money(quote.fee)}` : ''}\n${d ? `${d.label}: ${longDate(d.date)}` : 'Date: to be agreed'}\n${v.name ? `Name: ${v.name}\n` : ''}${v.address && d?.method === 'delivery' ? `Address: ${v.address}\n` : ''}(Not yet confirmed or paid.)`);
}

function renderSummary() {
  const box = $('[data-summary]', root);
  if (!quote) return;
  const d = selectedDate();
  const pay = $('[data-pay]', root);
  const needsZone = d?.method === 'delivery' && !quote.fulfilment;
  box.replaceChildren(...[
    el('ul', { class: 'review' }, quote.lines.map((l) => el('li', {}, el('div', {}, `${l.qty} × ${l.name}`, el('small', {}, [l.size, l.fruitNames].filter(Boolean).join(' · ')), l.error && el('p', { class: 'form-error' }, l.error)), el('strong', {}, l.error ? '—' : money(l.total))))),
    el('a', { class: 'text-link', href: '/cart' }, 'Edit order'),
    el('dl', { class: 'totals' },
      el('div', {}, el('dt', {}, 'Drinks'), el('dd', {}, money(quote.subtotal))),
      el('div', {}, el('dt', {}, 'Delivery fee'), el('dd', {}, d?.method === 'delivery' ? (needsZone ? 'Choose area' : money(quote.fee)) : 'None')),
      d && el('div', {}, el('dt', {}, d.label), el('dd', {}, longDate(d.date))),
      el('div', { class: 'grand' }, el('dt', {}, 'Total'), el('dd', {}, money(quote.total)))),
    quote.fulfilmentError && el('p', { class: 'form-error', role: 'alert' }, quote.fulfilmentError),
  ].filter(Boolean));
  if (pay.tagName === 'A') pay.href = whatsappOrder();
  else if (!busy) {
    pay.disabled = !quote.ok || !d || !catalog.store.orderingOpen || Boolean(quote.fulfilmentError && d.method === 'pickup');
    pay.textContent = `Pay & Confirm Order · ${money(quote.total)}`;
  }
}

async function refreshQuote() {
  const seq = ++quoteSeq;
  try {
    const next = await api('/api/quote', { method: 'POST', body: { items: cart.items(), fulfilment: fulfilment() } });
    if (seq !== quoteSeq) return;
    quote = next; renderSummary();
  } catch (err) { toast(err.message, { error: true, action: 'Retry', onAction: refreshQuote }); }
}

async function submit(e) {
  e.preventDefault();
  if (busy || !catalog.store.payment) return;
  const d = selectedDate();
  const names = ['name', 'phone', 'email', ...(d?.method === 'delivery' ? ['zoneId', 'address'] : [])];
  let first = null;
  for (const n of names) { const msg = CHECKS[n]($(`[name=${n}]`, root).value); setError(n, msg); if (msg && !first) first = n; }
  if (first) { $(`[name=${first}]`, root).focus(); return; }
  if (!d) { toast('Choose a date first.', { error: true }); return; }

  const pay = $('[data-pay]', root);
  busy = true; pay.disabled = true; pay.textContent = 'Starting secure payment…'; setStep(5);
  const payload = { items: cart.items(), fulfilment: fulfilment(), customer: values(), expectedTotal: quote.total };
  const signature = JSON.stringify(payload);
  // The same order keeps the same key, so a double tap or retry can never create a second order.
  const previous = storage.get('ed_attempt', null, 'sessionStorage');
  const attempt = previous?.signature === signature ? previous : { key: randomKey(), signature, replacesKey: previous?.key };
  storage.set('ed_attempt', attempt, 'sessionStorage');
  track('add_payment_info', { value: quote.total });
  try {
    const res = await api('/api/checkout', { method: 'POST', body: { ...payload, idempotencyKey: attempt.key, replacesKey: attempt.replacesKey } });
    const url = `/order/${res.reference}/${res.token}`;
    storage.set('ed_last_order', { reference: res.reference, url });
    storage.set('ed_pending', { reference: res.reference, cart: JSON.stringify(cart.items()) });
    location.assign(res.paymentUrl);
  } catch (err) {
    busy = false; setStep(4);
    if (err.details && !err.details.code) { for (const [k, v] of Object.entries(err.details)) setError(k, v); $('[aria-invalid=true]', root)?.focus(); }
    if (err.details?.code === 'changed') storage.remove('ed_attempt', 'sessionStorage');
    track('payment_failed', { place: 'start' });
    $('[data-pay-error]', root).textContent = err.message;
    if (err.status === 409) catalog = await getCatalog(true).catch(() => catalog);
    await refreshQuote();
  }
}

async function init() {
  if (!cart.items().length) {
    root.removeAttribute('aria-busy');
    root.replaceChildren(el('div', { class: 'empty' }, el('h2', { class: 'h3' }, 'Your cart is empty.'), el('a', { class: 'btn', href: '/shop' }, 'Browse Drinks')));
    return;
  }
  try { catalog = await getCatalog(true); } catch (err) {
    root.replaceChildren(el('p', {}, err.message), el('button', { class: 'btn', type: 'button', onclick: init }, 'Try again'));
    return;
  }
  const { open, upcoming } = catalog.dates;
  const total = cart.items().reduce((s, i) => s + i.qty, 0);
  const fits = (d) => d.remaining == null || d.remaining >= total;
  const pick = open.find((d) => `${d.optionId}|${d.date}` === saved.pick && fits(d)) || open.find(fits);
  const dates = open.length ? open.map((d) => el('label', { class: 'option' },
    el('input', { type: 'radio', name: 'date', value: `${d.optionId}|${d.date}`, checked: d === pick, disabled: !fits(d) }),
    el('span', {}, el('strong', {}, longDate(d.date)), el('em', {}, `${d.label}${d.timeWindow ? ` · ${d.timeWindow}` : ''}`),
      el('em', {}, !fits(d) ? (d.remaining === 0 ? 'Fully booked' : `Room for ${d.remaining} bottles only`) : `Order and pay before ${lagosTime(d.closesAt)}`),
      d.method === 'pickup' && catalog.store.pickupLocation ? el('em', {}, catalog.store.pickupLocation) : null,
      d.method === 'pickup' && !catalog.store.pickupLocation ? el('em', {}, 'Message us if you are unsure where to collect.') : null)))
    : [el('p', { class: 'notice' }, upcoming[0] ? `Orders for ${longDate(upcoming[0].date)} open ${lagosTime(upcoming[0].opensAt)}. Your cart is saved.` : 'No order dates are open right now. Your cart is saved.')];

  const online = Boolean(catalog.store.payment);
  const zone = el('select', { id: 'zoneId', name: 'zoneId', 'aria-describedby': 'zoneId-error' }, el('option', { value: '' }, 'Choose your area'), catalog.zones.map((z) => el('option', { value: z.id }, `${z.name} · ${money(z.fee)}`)));
  zone.value = saved.zoneId || '';
  const form = el('form', { class: 'checkout', novalidate: true },
    el('div', {},
      el('fieldset', { class: 'options' }, el('legend', { class: 'h3' }, 'When and how'), dates),
      el('div', { class: 'field', 'data-delivery': true, style: 'margin-bottom:1.5rem' }, el('label', { for: 'zoneId' }, 'Delivery area'), zone, el('p', { class: 'form-error', id: 'zoneId-error' })),
      el('fieldset', {}, el('legend', { class: 'h3' }, 'Your details'), el('div', { class: 'form' },
        field('name', 'Full name', { autocomplete: 'name', maxlength: 80, required: true }),
        field('phone', 'Phone / WhatsApp number', { type: 'tel', inputmode: 'tel', autocomplete: 'tel', maxlength: 20, required: true }),
        field('email', 'Email address', { type: 'email', inputmode: 'email', autocomplete: 'email', maxlength: 120, required: online }, !online),
        Object.assign(field('address', 'Delivery address', { rows: 3, autocomplete: 'street-address', maxlength: 300 }), {}),
        field('notes', 'Order notes', { rows: 2, maxlength: 500 }, true)))),
    el('aside', { class: 'panel pay-box', 'aria-label': 'Order review' }, el('h2', { class: 'h3' }, 'Review your order'), el('div', { 'data-summary': true }, el('div', { class: 'skeleton', style: 'height:200px' })),
      online
        ? [el('button', { class: 'btn btn-block', type: 'submit', 'data-pay': true, disabled: true }, 'Pay & Confirm Order'),
          el('p', { class: 'form-error', role: 'alert', 'data-pay-error': true }),
          el('p', { class: 'muted' }, catalog.store.payment === 'sandbox' ? 'Test mode: no real money moves.' : 'You pay on Paystack’s secure page. Your order is confirmed after payment is verified.')]
        : [el('p', { class: 'notice' }, 'Online payment is not switched on yet. Send your order on WhatsApp. It is not confirmed until Earthy Drinks confirms it with you.'),
          el('a', { class: 'btn btn-block', 'data-pay': true, rel: 'noopener', 'data-track': 'checkout', href: whatsapp('Hello Earthy Drinks, I would like to order.') }, 'Send Order on WhatsApp')],
      el('p', {}, el('a', { class: 'text-link', rel: 'noopener', target: '_blank', 'data-track': 'checkout-help', href: whatsapp('Hello Earthy Drinks, I need help with checkout.') }, 'Need help? Chat in a new tab'))));
  form.querySelector('[data-field="address"]').setAttribute('data-delivery', '');
  root.replaceChildren(form);
  root.removeAttribute('aria-busy');
  syncDelivery();
  form.addEventListener('submit', submit);
  form.addEventListener('input', (e) => { const f = e.target.name; if (CHECKS[f] && e.target.hasAttribute('aria-invalid') && !CHECKS[f](e.target.value)) setError(f, ''); persist(); if (quote) { const p = $('[data-pay]', root); if (p.tagName === 'A') p.href = whatsappOrder(); } });
  form.addEventListener('change', (e) => { persist(); if (['date', 'zoneId'].includes(e.target.name)) { syncDelivery(); setError('zoneId', ''); setStep(3); refreshQuote(); } });
  form.addEventListener('focusin', (e) => { if (['name', 'phone', 'email', 'address', 'notes'].includes(e.target.name)) setStep(4); });
  form.addEventListener('focusout', (e) => { const n = e.target.name; if (CHECKS[n] && e.target.value && (online || n !== 'email')) setError(n, CHECKS[n](e.target.value)); });
  track('begin_checkout', { qty: total });
  await refreshQuote();
}

// Coming back from the payment page with the browser's Back button.
addEventListener('pageshow', (e) => { if (e.persisted && catalog) { busy = false; refreshQuote(); } });
document.addEventListener('cart:change', () => { if (!cart.items().length) init(); else refreshQuote(); });
init();
