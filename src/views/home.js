// The larger home page scenes. Everything shown comes from the live catalog: a flavour only
// appears in the opening scene when it is enabled and has a real bottle photograph.
import { esc } from '../lib/http.js';
import { waLink } from './layout.js';
import { COMPANION, isCutBottle, cutImg, photoImg, fruitSrc } from './media.js';

const THEMES = { 'watermelon-juice': 'watermelon', 'pineapple-juice': 'pineapple', 'mango-juice': 'mango', 'cucumber-juice': 'cucumber' };
const PICK_ART = { watermelon: 'watermelon', pineapple: 'pineapple-slice', mango: 'mango', cucumber: 'cucumber', leaf: 'orange' };
const shortName = (name) => name.replace(/\s+(juice|drink)$/i, '');

/** Where each loose piece of fruit floats, per scene. */
const SCATTER = {
  watermelon: ['watermelon', 'watermelon'],
  pineapple: ['pineapple', 'pineapple-slice'],
  mango: ['mango', 'mango'],
  cucumber: ['cucumber', 'cucumber'],
};

function worlds(c) {
  const list = c.products.filter((p) => isCutBottle(p.image)).slice(0, 3).map((p) => ({
    key: p.slug, theme: THEMES[p.slug] || 'leaf', label: shortName(p.name), product: p,
    fruit: SCATTER[THEMES[p.slug]] || (COMPANION[p.slug] ? [COMPANION[p.slug]] : []),
  }));
  const selectable = c.fruits.filter((f) => f.selectable);
  if (c.mix.enabled && selectable.length >= c.mix.min) {
    list.push({ key: 'mix', theme: 'leaf', label: 'Your mix', product: null, fruit: ['pineapple', 'watermelon', 'orange'] });
  }
  return list;
}

function worldArt(w, first) {
  const load = first ? { eager: true } : {};
  const p = w.product;
  const bottle = p ? `<div class="hero-bottle"><img src="${p.image}-480.webp" srcset="${p.image}-480.webp 480w, ${p.image}-800.webp 800w" sizes="(min-width:960px) 30vw, 70vw" width="480" height="600" alt="Bottle of Earthy Drinks ${esc(p.name.toLowerCase())}"${first ? ' fetchpriority="high"' : ' loading="lazy"'}></div>` : '';
  const fruit = w.fruit.map((f, i) => `<span class="float f${i + 1}">${cutImg(f, '', { sizes: '(min-width:960px) 20vw, 40vw', ...load })}</span>`).join('');
  return `<div class="world${p ? '' : ' world-mix'}${first ? ' is-on' : ''}" data-world="${w.key}">
  <p class="word" aria-hidden="true" style="--letters:${w.label.length}">${esc(w.label)}</p>${fruit}${bottle}</div>`;
}

export function homeHero(c, panel) {
  const list = worlds(c);
  const cta = (w, first) => {
    const p = w.product;
    const [href, text] = !p ? ['/customize', 'Build Your Blend'] : [`/shop/${p.slug}`, p.status === 'available' ? `Order ${p.name}` : `See ${p.name}`];
    return `<a class="btn btn-cream" href="${href}" data-cta="${w.key}"${first ? '' : ' hidden'}>${esc(text)}</a>`;
  };
  return `<section class="hero" data-hero data-theme="${list[0]?.theme || 'leaf'}">
  <div class="wrap hero-grid">
    <h1><span>Goodness from the earth.</span> <span>Joy in every sip.</span></h1>
    <div class="hero-stage">${list.map((w, i) => worldArt(w, i === 0)).join('')}</div>
    ${list.length > 1 ? `<div class="hero-pick" role="group" aria-label="Choose a flavour to look at">${list.map((w, i) => `<button type="button" data-show="${w.key}" data-theme-name="${w.theme}" aria-pressed="${i === 0}">
      <span class="pick-art" aria-hidden="true">${cutImg(PICK_ART[w.theme] || w.fruit[0] || 'orange', '', { sizes: '44px', eager: true })}</span>${esc(w.label)}</button>`).join('')}</div>` : ''}
    <div class="hero-copy">
      <div class="row">${list.length ? list.map((w, i) => cta(w, i === 0)).join('') : '<a class="btn btn-cream" href="/shop">Shop Natural Drinks</a>'}<a class="btn btn-ghost" href="/shop">Shop All Drinks</a></div>
      <p class="lead">Discover refreshing natural drinks and create a fruit mix that’s uniquely yours.</p>
      <p class="batch batch-${panel.state}"><span class="dot" aria-hidden="true"></span><span><strong>${esc(panel.title)}.</strong> ${esc(panel.text)}</span></p>
    </div>
  </div>
  <svg class="pour" viewBox="0 0 1440 90" preserveAspectRatio="none" aria-hidden="true"><path d="M0 52C180 96 330 8 560 30s330 74 560 40 240-62 320-34v54H0Z"/></svg>
</section>`;
}

export function mixer(c) {
  const fruits = c.fruits.filter((f) => f.selectable);
  if (!c.mix.enabled || fruits.length < c.mix.min) return '';
  const range = c.mix.min === c.mix.max ? `${c.mix.min}` : `${c.mix.min} to ${c.mix.max}`;
  return `<section class="mixer" data-mixer data-min="${c.mix.min}" data-max="${c.mix.max}">
  <div class="wrap mixer-grid">
    <div class="mixer-copy"><h2>Your fruits. Your mix. Your refreshment.</h2>
      <p class="lead">Choose from our available fruits and create a combination that suits your taste. Mixes are made to order.</p></div>
    <div class="vessel"><div class="orb" data-orb aria-hidden="true"><p>Tap a fruit</p></div><p class="caption">Illustration only, not the colour of the finished drink.</p></div>
    <div class="mixer-pick">
      <div class="picks" role="group" aria-label="Fruits for your blend">${fruits.map((f) => `<button type="button" class="pick" data-pick="${f.id}" aria-pressed="false"><img src="${esc(fruitSrc(f))}" alt="" width="360" height="360" loading="lazy" decoding="async"><span>${esc(f.name)}</span></button>`).join('')}</div>
      <p class="mix-status" role="status" data-mix-status>Pick ${range} fruits.</p>
      <a class="btn btn-lime" href="/customize" data-mix-go>Build My Blend</a>
    </div>
  </div>
</section>`;
}

export function flavourMosaic(c) {
  const has = (cat) => c.products.some((p) => p.category === cat);
  const juices = c.products.filter((p) => p.category === 'fruit-juice').map((p) => shortName(p.name).toLowerCase());
  const sentence = (list) => (list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`);
  const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
  const tiles = [
    juices.length && ['juice', '/shop?category=fruit-juice', 'watermelon', 'Fruit juices', cap(sentence(juices))],
    has('tigernut') && ['tiger', '/shop?category=tigernut', 'tigernut', 'Tigernut drink', 'Made from tigernuts'],
    has('zobo') && ['zobo', '/shop?category=zobo', 'zobo', 'Zobo', 'The deep-red hibiscus favourite'],
    c.mix.enabled && ['mix', '/customize', '', 'Custom mixes', 'Preorder your own fruit combination'],
  ].filter(Boolean);
  return `<section class="section mosaic-section"><div class="wrap"><h2>Pick your kind of refreshment.</h2>
  <div class="mosaic mosaic-${tiles.length}">${tiles.map(([k, href, img, title, text]) => `<a class="tile tile-${k}" href="${href}">${img ? photoImg(img, { sizes: '(min-width:900px) 50vw, 100vw' }) : `<em aria-hidden="true">${['pineapple', 'watermelon', 'orange', 'cucumber', 'mango'].map((f) => cutImg(f, '', { sizes: '(min-width:900px) 220px, 90px' })).join('')}</em>`}<span><strong>${title}</strong>${esc(text)}</span></a>`).join('')}</div></div></section>`;
}

export const gallery = () => `<section class="section gallery-section"><div class="wrap gallery">
  <figure class="g-portrait"><img src="/img/story-768.webp" srcset="/img/story-480.webp 480w, /img/story-768.webp 768w, /img/story-1152.webp 1152w" sizes="(min-width:900px) 40vw, 92vw" width="1152" height="1536" loading="lazy" alt="A smiling woman holds a bottle of Earthy Drinks pineapple juice towards the camera"></figure>
  <div class="g-copy"><h2>Goodness from nature, made for you.</h2>
    <p class="lead">Earthy Drinks brings you refreshing natural beverages inspired by the goodness of the earth. From classic fruit juices to tigernut, zobo and fruit combinations you choose yourself.</p>
    <a class="btn btn-lime" href="/about">Meet Earthy Drinks</a></div>
  <figure class="g-one">${photoImg('pineapple-mango', { dir: 'hands', alt: 'Earthy Drinks pineapple and mango bottles held in a hand', sizes: '(min-width:900px) 26vw, 46vw', w: 900, h: 1044 })}<figcaption>Pineapple and mango</figcaption></figure>
  <figure class="g-two">${photoImg('cucumber-watermelon', { dir: 'hands', alt: 'Earthy Drinks cucumber and watermelon bottles held in a hand', sizes: '(min-width:900px) 26vw, 46vw', w: 850, h: 587 })}<figcaption>Cucumber and watermelon</figcaption></figure>
  <p class="g-note">The shop shows what you can order now. <a href="/shop">See the drinks</a></p>
</div></section>`;

export const finale = (c) => `<section class="finale">
  <div class="wrap finale-grid"><div><h2>Ready for a refreshing experience?</h2><div class="row"><a class="btn btn-cream" href="/shop">Shop Drinks</a><a class="btn btn-ghost" href="${waLink(c.settings, 'Hello Earthy Drinks, I would like to place an order.')}" data-track="final" rel="noopener">Chat With Us</a></div></div>
  <div class="finale-art" aria-hidden="true">${cutImg('pineapple-slice', 'drift d1', { sizes: '200px' })}${cutImg('orange', 'drift d2', { sizes: '200px' })}
    <img class="finale-hand" src="/img/hands/hand-pineapple-480.webp" srcset="/img/hands/hand-pineapple-480.webp 193w, /img/hands/hand-pineapple-800.webp 322w" sizes="(min-width:900px) 260px, 190px" width="322" height="800" alt="" loading="lazy"></div></div>
</section>`;
