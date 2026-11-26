import { $, $$, money, addToCart, toast, track } from './core.js';

const clamp = (n, min, max) => Math.min(max, Math.max(min, Math.round(n) || min));

for (const card of $$('[data-product]')) {
  const buy = $('.buy', card);
  const variant = $('[data-variant]', buy);
  const qty = $('[data-qty]', buy);
  const add = $('[data-add]', buy);
  if (!variant || !add) continue;
  const current = () => (variant.tagName === 'SELECT' ? variant.selectedOptions[0] : variant).dataset;
  const sync = () => {
    const d = current();
    const max = Number(d.max);
    qty.max = max; qty.value = clamp(Number(qty.value), 1, max);
    const [minus, plus] = $$('[data-step]', buy);
    minus.disabled = Number(qty.value) <= 1; plus.disabled = Number(qty.value) >= max;
    const out = $('[data-price-out]', buy); if (out) out.textContent = money(Number(d.price));
    const inStock = d.stock === '1';
    add.disabled = !inStock; add.textContent = inStock ? 'Add to Cart' : 'Sold out';
    $('[data-stock-note]', buy).textContent = inStock && Number(qty.value) >= max && max < 50 ? `That is all we have (${max}).` : '';
    if (card.hasAttribute('data-detail')) {
      const total = $('[data-sticky-total]'); if (total) total.textContent = money(Number(d.price) * Number(qty.value));
      const sticky = $('[data-sticky-add]'); if (sticky) sticky.disabled = !inStock;
    }
  };
  buy.addEventListener('change', sync);
  buy.addEventListener('click', (e) => {
    const step = e.target.closest('[data-step]');
    if (step) { qty.value = Number(qty.value) + Number(step.dataset.step); sync(); }
  });
  const submit = async (button) => {
    if (button.getAttribute('aria-disabled') === 'true') return;
    button.setAttribute('aria-disabled', 'true'); button.textContent = 'Adding…';
    try {
      await addToCart({ kind: 'product', variantId: Number(variant.value), qty: Number(qty.value) });
      button.textContent = 'Added ✓';
    } catch (err) {
      button.textContent = 'Add to Cart';
      toast(err.message, { error: true, action: 'Retry', onAction: () => submit(button) });
    } finally {
      setTimeout(() => { button.removeAttribute('aria-disabled'); button.textContent = 'Add to Cart'; }, 1100);
    }
  };
  add.addEventListener('click', () => submit(add));
  if (card.hasAttribute('data-detail')) $('[data-sticky-add]')?.addEventListener('click', (e) => submit(e.currentTarget));
  sync();
}

const detail = $('[data-detail]');
if (detail) track('view_item', { item: detail.dataset.name });
else if ($('[data-product]')) track('view_item_list');

// Catalogue filters
const search = $('#search');
if (search) {
  const only = $('#only-available');
  const chips = $$('[data-filter]');
  const apply = () => {
    const cat = chips.find((c) => c.getAttribute('aria-pressed') === 'true')?.dataset.filter || 'all';
    const term = search.value.trim().toLowerCase();
    let n = 0;
    for (const p of $$('[data-product]')) {
      const show = (cat === 'all' || p.dataset.category === cat) && (!term || p.dataset.name.toLowerCase().includes(term)) && (!only.checked || p.dataset.status === 'available');
      p.hidden = !show; if (show) n += 1;
    }
    $('#no-results').hidden = n > 0;
    $('#result-count').textContent = `${n} drink${n === 1 ? '' : 's'} shown`;
    const url = new URL(location.href);
    if (cat === 'all') url.searchParams.delete('category'); else url.searchParams.set('category', cat);
    history.replaceState(null, '', url);
  };
  const choose = (id) => { for (const c of chips) c.setAttribute('aria-pressed', c.dataset.filter === id); apply(); };
  for (const chip of chips) chip.addEventListener('click', () => choose(chip.dataset.filter));
  search.addEventListener('input', apply);
  only.addEventListener('change', apply);
  $('#clear-filters').addEventListener('click', () => { search.value = ''; only.checked = false; choose('all'); search.focus(); });
  apply();
}
