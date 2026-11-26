// Home page: the flavour switcher, the quick mix picker, and the shop behaviour for the shelf.
import './shop.js';
import { $, $$, el, storage, track } from './core.js';

const calm = matchMedia('(prefers-reduced-motion: reduce)');

// ---- Opening scene: tap a flavour and the whole scene changes colour ----
const hero = $('[data-hero]');
if (hero) {
  const picks = $$('[data-show]', hero);
  const meta = $('meta[name="theme-color"]');
  const show = (button) => {
    const key = button.dataset.show;
    for (const b of picks) b.setAttribute('aria-pressed', b === button);
    for (const w of $$('[data-world]', hero)) w.classList.toggle('is-on', w.dataset.world === key);
    for (const a of $$('[data-cta]', hero)) a.hidden = a.dataset.cta !== key;
    hero.dataset.theme = button.dataset.themeName;
    if (meta) meta.content = getComputedStyle(hero).getPropertyValue('--deep-solid').trim() || meta.content;
  };
  for (const b of picks) b.addEventListener('click', () => show(b));

  // A swipe across the bottle moves to the next or previous flavour.
  const stage = $('.hero-stage', hero);
  let from = null;
  stage.addEventListener('pointerdown', (e) => { from = e.pointerType === 'mouse' ? null : { x: e.clientX, y: e.clientY }; });
  stage.addEventListener('pointerup', (e) => {
    if (!from || picks.length < 2) return;
    const dx = e.clientX - from.x;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(e.clientY - from.y) * 1.5) {
      const now = picks.findIndex((b) => b.getAttribute('aria-pressed') === 'true');
      show(picks[(now + (dx < 0 ? 1 : -1) + picks.length) % picks.length]);
    }
    from = null;
  });

  // Depth: loose fruit leans away from the pointer.
  if (matchMedia('(hover: hover) and (pointer: fine)').matches) {
    let queued = false; let x = 0; let y = 0;
    hero.addEventListener('pointermove', (e) => {
      if (calm.matches) return;
      const r = hero.getBoundingClientRect();
      x = (e.clientX - r.left) / r.width - 0.5; y = (e.clientY - r.top) / r.height - 0.5;
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => { hero.style.setProperty('--px', x.toFixed(3)); hero.style.setProperty('--py', y.toFixed(3)); queued = false; });
    });
    hero.addEventListener('pointerleave', () => { hero.style.setProperty('--px', 0); hero.style.setProperty('--py', 0); });
  }
}

// ---- Quick mix: choose fruit here, finish it in the builder ----
const mixer = $('[data-mixer]');
if (mixer) {
  const min = Number(mixer.dataset.min); const max = Number(mixer.dataset.max);
  const range = min === max ? `${min}` : `${min} to ${max}`;
  const tiles = $$('[data-pick]', mixer);
  const orb = $('[data-orb]', mixer);
  const status = $('[data-mix-status]', mixer);
  const go = $('[data-mix-go]', mixer);
  let chosen = [];

  const render = (message) => {
    for (const t of tiles) t.setAttribute('aria-pressed', chosen.includes(t));
    // Keep fruit that is already in the circle, so only the new one drops in.
    const have = new Map([...orb.querySelectorAll('img')].map((i) => [i.dataset.id, i]));
    orb.replaceChildren(...(chosen.length
      ? chosen.map((t) => have.get(t.dataset.pick) || el('img', { src: $('img', t).getAttribute('src'), alt: '', 'data-id': t.dataset.pick, width: 360, height: 360 }))
      : [el('p', {}, 'Tap a fruit')]));
    orb.dataset.count = chosen.length;
    const names = chosen.map((t) => $('span', t).textContent).join(' + ');
    status.textContent = message || (!chosen.length ? `Pick ${range} fruits.` : chosen.length < min ? `${names}. Pick ${min - chosen.length} more.` : `${names}.`);
    go.textContent = chosen.length >= min ? 'Continue With This Blend' : 'Build My Blend';
  };

  for (const tile of tiles) {
    tile.addEventListener('click', () => {
      if (chosen.includes(tile)) chosen = chosen.filter((t) => t !== tile);
      else if (chosen.length >= max) { render(`One blend takes up to ${max} fruits. Tap a chosen fruit to remove it first.`); return; }
      else { chosen.push(tile); track('fruit_selected', { fruit: $('span', tile).textContent }); }
      render();
    });
  }
  go.addEventListener('click', () => {
    if (!chosen.length) return;
    const saved = storage.get('ed_mix', {});
    storage.set('ed_mix', { ...saved, fruitIds: chosen.map((t) => Number(t.dataset.pick)), step: 1 });
  });
}
