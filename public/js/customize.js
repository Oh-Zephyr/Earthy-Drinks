import { $, $$, el, money, storage, getCatalog, cart, api, toast, track, whatsapp } from './core.js';

const root = $('[data-builder]');
if (root) init();

async function init() {
  const min = Number(root.dataset.min); const max = Number(root.dataset.max);
  const tiles = $$('[data-fruit]', root);
  const qty = $('#mix-qty');
  const error = $('#fruit-error');
  const range = min === max ? `${min}` : `${min} to ${max}`;
  const editIndex = new URLSearchParams(location.search).has('edit') ? Number(new URLSearchParams(location.search).get('edit')) : null;
  const editing = editIndex != null && cart.items()[editIndex]?.kind === 'mix' ? cart.items()[editIndex] : null;
  const saved = editing ? { ...editing, step: 1 } : storage.get('ed_mix', {});
  const state = {
    fruitIds: (saved.fruitIds || []).filter(Number.isInteger),
    sizeId: saved.sizeId || null, qty: saved.qty || 1, step: saved.step === 2 ? 2 : 1,
  };
  let catalog = null; let started = false;

  // Drop anything that has become unavailable since it was chosen, and say so.
  const unavailable = state.fruitIds.filter((id) => !tiles.some((t) => Number(t.dataset.fruit) === id && !t.disabled));
  if (unavailable.length) {
    state.fruitIds = state.fruitIds.filter((id) => !unavailable.includes(id));
    error.textContent = 'A fruit you picked earlier is no longer available. Please choose a replacement.';
    state.step = 1;
  }
  if (state.fruitIds.length < min) state.step = 1;
  for (const r of $$('input[name=size]')) if (Number(r.value) === state.sizeId) r.checked = true;
  qty.value = state.qty;

  const chosen = () => state.fruitIds.map((id) => tiles.find((t) => Number(t.dataset.fruit) === id)).filter(Boolean);
  const names = () => chosen().map((t) => $('strong', t).textContent);

  function render() {
    state.sizeId = Number($('input[name=size]:checked')?.value) || null;
    state.qty = Math.min(Number(qty.max), Math.max(1, Math.round(Number(qty.value)) || 1));
    qty.value = state.qty;
    const [minus, plus] = $$('[data-step]', root); minus.disabled = state.qty <= 1; plus.disabled = state.qty >= Number(qty.max);
    for (const t of tiles) t.setAttribute('aria-pressed', state.fruitIds.includes(Number(t.dataset.fruit)));
    const list = names();
    const bowl = $('[data-bowl]');
    const key = state.fruitIds.join();
    if (bowl.dataset.key !== key) {
      bowl.dataset.key = key;
      bowl.replaceChildren(...(list.length ? chosen().map((t) => el('img', { src: $('img', t).getAttribute('src'), alt: '', width: 140, height: 140 })) : [el('p', {}, 'Your fruits appear here')]));
    }
    $('[data-blend]').textContent = list.length ? `${list.join(' + ')} · ${list.length} of ${max} fruits` : 'No fruits selected yet.';
    const size = catalog?.mix.sizes.find((s) => s.id === state.sizeId);
    const complete = list.length >= min && list.length <= max;
    const unit = size && complete ? size.price + state.fruitIds.reduce((sum, id) => sum + (catalog.fruits.find((f) => f.id === id)?.surcharge || 0), 0) : null;
    $('[data-unit]').textContent = unit == null ? '—' : money(unit);
    $('[data-subtotal]').textContent = unit == null ? '—' : money(unit * state.qty);
    $('[data-bar-count]').textContent = `${list.length} of ${max} fruits${state.step === 2 ? ` · ${state.qty} bottle${state.qty === 1 ? '' : 's'}` : ''}`;
    $('[data-bar-total]').textContent = unit == null ? (list.length ? list.join(' + ') : 'Pick your fruits') : money(unit * state.qty);
    $('[data-bar-next]').textContent = state.step === 1 ? 'Continue' : (catalog?.mix.sizes.length === 0 ? 'Send blend' : 'Add to cart');
    const wa = $('[data-whatsapp-blend]');
    if (wa) wa.href = whatsapp(`Hello Earthy Drinks, I would like to preorder a fruit mix: ${list.join(' + ')}. Bottles: ${state.qty}. Please share the sizes, price and date. (Not yet confirmed or paid.)`);
    storage.set('ed_mix', state);
  }

  function show(step, focus = true) {
    if (step === 2 && (state.fruitIds.length < min || state.fruitIds.length > max)) {
      error.textContent = `Choose ${range} fruits to continue.`;
      (tiles.find((t) => !t.disabled && t.getAttribute('aria-pressed') !== 'true') || tiles[0]).focus();
      return;
    }
    state.step = step;
    for (const s of $$('[data-stage]', root)) s.hidden = Number(s.dataset.stage) !== step;
    for (const p of $$('[data-progress]')) {
      const n = Number(p.dataset.progress);
      if (n === step) p.setAttribute('aria-current', 'step'); else p.removeAttribute('aria-current');
      p.classList.toggle('done', n < step);
    }
    render();
    if (focus) { const h = $(`[data-stage="${step}"] h2`); h.focus(); h.scrollIntoView({ block: 'start' }); }
  }

  async function finish() {
    const button = $('[data-finish]');
    if (!button || button.disabled) return;
    if (state.fruitIds.length < min) { show(1); return; }
    button.disabled = true; button.textContent = 'Checking availability…';
    const item = { kind: 'mix', sizeId: state.sizeId, fruitIds: [...state.fruitIds], qty: state.qty };
    const items = cart.items();
    if (editing) items.splice(editIndex, 1, item); else items.push(item);
    try {
      const quote = await api('/api/quote', { method: 'POST', body: { items } });
      const line = quote.lines[editing ? editIndex : items.length - 1];
      if (line.error) throw new Error(line.error);
      cart.save(items);
      track('add_to_cart', { kind: 'mix', qty: item.qty, value: line.total });
      track('custom_mix_completed', { qty: item.qty });
      storage.remove('ed_mix');
      location.assign('/checkout');
    } catch (err) {
      toast(err.message, { error: true });
      button.disabled = false; button.textContent = 'Add to cart and choose a date';
    }
  }

  for (const tile of tiles) {
    tile.addEventListener('click', () => {
      const id = Number(tile.dataset.fruit);
      error.textContent = '';
      if (state.fruitIds.includes(id)) state.fruitIds = state.fruitIds.filter((f) => f !== id);
      else if (state.fruitIds.length >= max) { error.textContent = `One blend takes up to ${max} fruits. Tap a selected fruit to remove it first.`; return; }
      else {
        state.fruitIds.push(id);
        if (!started) { started = true; track('custom_mix_started'); }
        track('fruit_selected', { fruit: $('strong', tile).textContent });
      }
      render();
    });
  }
  root.addEventListener('click', (e) => {
    const step = e.target.closest('[data-step]');
    if (step) { qty.value = Number(qty.value) + Number(step.dataset.step); render(); }
    if (e.target.closest('[data-next]')) show(2);
    if (e.target.closest('[data-back]')) show(1);
    if (e.target.closest('[data-finish]')) finish();
  });
  root.addEventListener('change', render);
  $('[data-bar-next]').addEventListener('click', () => {
    if (state.step === 1) show(2);
    else if ($('[data-finish]')) finish();
    else $('[data-whatsapp-blend]').click();
  });

  show(state.step, false);
  try { catalog = await getCatalog(); render(); }
  catch (err) { toast(err.message, { error: true, action: 'Reload', onAction: () => location.reload() }); }
}
