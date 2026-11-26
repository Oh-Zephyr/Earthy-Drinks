import { $, el, money, longDate, storage, cart, api, toast, track, whatsapp } from './core.js';

const root = $('[data-order]');
const reference = root.dataset.order;
const token = location.pathname.split('/')[3];
const headers = { 'x-order-token': token };
// Drop the parameters the payment provider adds on the way back.
if (location.search) history.replaceState(null, '', location.pathname);
let polls = 0; let timer;

const VIEWS = {
  paid: ['✓', 'Order confirmed.', 'Your payment has been verified. Keep your order reference.'],
  review: ['!', 'Payment received. We are checking it.', 'We will contact you to confirm your date. You do not need to pay again.'],
  awaiting: ['…', 'Payment not confirmed yet.', 'If you have just paid, check the status in a moment. Please do not pay twice.'],
  failed: ['×', 'Payment did not go through.', 'Your order is not confirmed. You can try again.'],
  cancelled: ['×', 'This order was cancelled.', 'Nothing more will be prepared for it.'],
  refunded: ['↺', 'This order was refunded.', 'Contact us if you have a question about the refund.'],
};
const PROGRESS = { not_started: 'Confirmed', preparing: 'Preparing your order', ready: 'Ready for collection', out_for_delivery: 'Out for delivery', completed: 'Completed', cancelled: 'Cancelled' };

function render(o) {
  const key = o.state === 'paid' && o.review ? 'review' : o.state;
  const [mark, title, text] = VIEWS[key] || VIEWS.awaiting;
  const check = () => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); s.innerHTML = '<path d="m5 12.5 4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>'; return s; };
  const button = (label, fn, cls = 'btn') => el('button', { class: cls, type: 'button', onclick: async (e) => { const b = e.currentTarget; b.disabled = true; try { await fn(); } catch (err) { toast(err.message, { error: true }); } finally { b.disabled = false; } } }, label);
  const payAgain = async () => { const { paymentUrl } = await api(`/api/orders/${reference}/pay`, { method: 'POST', body: {}, headers }); location.assign(paymentUrl); };
  const actions = [];
  if (o.state === 'awaiting' || o.state === 'failed') {
    actions.push(button(o.state === 'failed' ? 'Try payment again' : 'Continue to payment', payAgain));
    actions.push(button('Check payment status', async () => { const next = await refresh(); if (next.state === 'awaiting') toast('Still waiting for confirmation.'); }, 'btn btn-outline'));
  }
  actions.push(el('a', { class: 'btn btn-outline', rel: 'noopener', 'data-track': 'order', href: whatsapp(`Hello Earthy Drinks, I would like to enquire about my order. My order reference is ${o.reference}.`) }, 'Contact us on WhatsApp'));
  if (['paid', 'refunded', 'cancelled'].includes(o.state)) {
    actions.push(button('Order Again', async () => {
      let items = cart.items();
      for (const i of o.items) items = [...items, i.reorder];
      cart.save(items); location.assign('/cart');
    }, 'btn btn-outline'));
  }
  root.replaceChildren(
    el('div', { class: `status-mark status-${key}`, 'aria-hidden': 'true' }, key === 'paid' ? check() : mark),
    el('h1', { class: 'h2' }, title), el('p', { class: 'lead' }, text),
    el('p', { class: 'reference' }, o.reference),
    el('div', { class: 'panel' },
      el('ul', { class: 'review' }, o.items.map((i) => el('li', {}, el('div', {}, `${i.qty} × ${i.name}`, el('small', {}, [i.size, i.fruitNames].filter(Boolean).join(' · '))), el('strong', {}, money(i.total))))),
      el('dl', { class: 'totals' },
        el('div', {}, el('dt', {}, o.label), el('dd', {}, `${longDate(o.date)}${o.timeWindow ? `, ${o.timeWindow}` : ''}`)),
        o.zone && el('div', {}, el('dt', {}, 'Delivery area'), el('dd', {}, o.zone)),
        o.state === 'paid' && !o.review && el('div', {}, el('dt', {}, 'Status'), el('dd', {}, PROGRESS[o.fulfilmentStatus])),
        o.fee > 0 && el('div', {}, el('dt', {}, 'Delivery fee'), el('dd', {}, money(o.fee))),
        el('div', { class: 'grand' }, el('dt', {}, o.state === 'paid' ? 'Total paid' : 'Total'), el('dd', {}, money(o.total))))),
    el('div', { class: 'row', style: 'margin-top:1.5rem' }, actions),
    el('p', { class: 'muted', style: 'margin-top:1rem' }, 'Bookmark this page to see your order again. Anyone with the link can view it.'));
  root.removeAttribute('aria-busy');

  if (o.state === 'paid') {
    // Empty the cart only for the order that was just paid, and only if it has not changed since.
    const pending = storage.get('ed_pending', null);
    if (pending?.reference === o.reference) {
      if (pending.cart === JSON.stringify(cart.items())) cart.clear();
      for (const k of ['ed_pending']) storage.remove(k);
      for (const k of ['ed_attempt', 'ed_checkout']) storage.remove(k, 'sessionStorage');
    }
  }
  if (o.state === 'failed' && !storage.get(`ed_failed_${o.reference}`, false, 'sessionStorage')) { track('payment_failed', { place: 'result' }); storage.set(`ed_failed_${o.reference}`, true, 'sessionStorage'); }
}

async function refresh() {
  const o = await api(`/api/orders/${reference}/refresh`, { method: 'POST', body: {}, headers });
  render(o); return o;
}

async function init() {
  clearTimeout(timer);
  try {
    let o = await api(`/api/orders/${reference}`, { headers });
    if (o.state === 'awaiting' || o.state === 'failed') o = await api(`/api/orders/${reference}/refresh`, { method: 'POST', body: {}, headers }).catch(() => o);
    render(o);
    const poll = async () => {
      if (polls++ >= 5) return;
      const next = await api(`/api/orders/${reference}/refresh`, { method: 'POST', body: {}, headers }).catch(() => null);
      if (next && next.state !== 'awaiting') render(next); else timer = setTimeout(poll, 5000);
    };
    if (o.state === 'awaiting') timer = setTimeout(poll, 4000);
  } catch (err) {
    root.removeAttribute('aria-busy');
    root.replaceChildren(el('h1', { class: 'h2' }, err.status === 404 ? 'We could not find that order.' : 'We could not check your order.'), el('p', {}, err.message),
      el('div', { class: 'row' }, el('button', { class: 'btn', type: 'button', onclick: init }, 'Try again'), el('a', { class: 'btn btn-outline', rel: 'noopener', href: whatsapp(`Hello Earthy Drinks, I need help with order ${reference}.`) }, 'Ask on WhatsApp')));
  }
}
init();
