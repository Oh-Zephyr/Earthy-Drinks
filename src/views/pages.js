import { esc } from '../lib/http.js';
import { naira, lagosTime, longDate } from '../format.js';
import { icon, waLink, telLink } from './layout.js';
import { productImage, productCard, buyBox, schedulePanel, faqList, steps } from './parts.js';
import { providerName } from '../lib/payments.js';

const fruitImg = (slug, cls = '') => `<img class="${cls}" src="/img/fruit/${slug}.svg" alt="" width="200" height="200" loading="lazy">`;
const rangeText = (m) => (m.min === m.max ? `${m.min}` : `${m.min} to ${m.max}`);

/** Weekly rhythm built from the real schedule, e.g. Sun open → Fri close → Sun collect. */
function rhythm(c) {
  const d = c.dates.open[0] || c.dates.upcoming[0];
  if (!d) return '';
  const day = (i) => new Date(i).toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'Africa/Lagos' });
  const time = (i) => new Date(i).toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Africa/Lagos' }).replace('12:00 pm', '12 noon');
  const items = [
    d.opensAt && ['Orders open', `${day(d.opensAt)}, ${time(d.opensAt)}`],
    ['Orders close', `${day(d.closesAt)}, ${time(d.closesAt)}`],
    [d.method === 'pickup' ? 'Collect' : 'Delivery', `${longDate(d.date).split(' ')[0].replace(',', '')}${d.timeWindow ? `, ${d.timeWindow}` : ''}`],
  ].filter(Boolean);
  return `<div class="rhythm"><p class="eyebrow">${esc(d.label)}</p><ol>${items.map(([a, b]) => `<li><span>${a}</span><strong>${esc(b)}</strong></li>`).join('')}</ol></div>`;
}

export function home(c) {
  const s = c.settings;
  const panel = schedulePanel(c);
  const featured = c.products.filter((p) => p.featured).slice(0, 4);
  const by = (slug) => c.products.find((p) => p.slug === slug);
  const heroBottle = (slug, cls) => {
    const p = by(slug);
    return p?.image ? `<div class="hero-bottle ${cls}">${productImage(p, { eager: true, sizes: '(min-width:900px) 24vw, 44vw' })}</div>` : '';
  };
  const fruits = c.fruits.filter((f) => f.selectable);
  return `
<section class="hero">
  <div class="wrap hero-grid">
    <div class="hero-copy">
      <p class="eyebrow">Refreshment, rooted in nature</p>
      <h1>Goodness from the earth. <em>Joy in every sip.</em></h1>
      <p class="lead">Discover refreshing natural drinks and create a fruit mix that’s uniquely yours.</p>
      <div class="row"><a class="btn" href="/shop">Shop Natural Drinks</a><a class="btn btn-outline" href="/customize">Create Your Own Mix</a></div>
      <p class="batch batch-${panel.state}"><span class="dot" aria-hidden="true"></span><span><strong>${esc(panel.title)}.</strong> ${esc(panel.text)}</span></p>
    </div>
    <div class="hero-art">
      <div class="sun" aria-hidden="true"></div>
      <svg class="shadow-leaves" viewBox="0 0 300 300" aria-hidden="true"><g fill="currentColor"><path d="M300 0C210 6 160 52 152 118c62 4 126-34 148-118Z"/><path d="M300 70c-64 20-96 66-92 128 54-12 90-60 92-128Z"/><path d="M214 0c-50 4-84 26-96 66 46 8 82-16 96-66Z"/></g></svg>
      ${fruitImg('watermelon', 'prop prop-a')}${fruitImg('pineapple', 'prop prop-b')}
      ${heroBottle('watermelon-juice', 'b1')}${heroBottle('pineapple-juice', 'b2')}
      <div class="plinth" aria-hidden="true"></div>
    </div>
  </div>
</section>

<section class="strip" aria-label="What we offer"><ul class="wrap"><li>${icon('leaf')}Natural refreshments</li><li>${icon('bottle')}Your favourite flavours</li><li>${icon('calendar')}Convenient ordering</li></ul></section>

<section class="section surface-white">
  <div class="wrap">
    <div class="section-head"><h2>Find your favourite.</h2><a class="text-link" href="/shop">View All Drinks ${icon('arrow')}</a></div>
    <div class="grid products">${featured.map((p) => productCard(p, s)).join('')}</div>
  </div>
</section>

<section class="section">
  <div class="wrap"><h2 class="section-title">Pick your kind of refreshment.</h2>
    <div class="categories">
      <a class="cat cat-juice" href="/shop?category=fruit-juice"><span><strong>Fruit juices</strong>Watermelon, pineapple and orange</span><span class="cat-art">${fruitImg('watermelon')}${fruitImg('orange')}</span></a>
      <a class="cat cat-tiger" href="/shop?category=tigernut"><span><strong>Tigernut drink</strong>Smooth, from tigernuts</span><span class="cat-art">${fruitImg('tigernut')}</span></a>
      <a class="cat cat-zobo" href="/shop?category=zobo"><span><strong>Zobo</strong>The deep-red favourite</span><span class="cat-art">${fruitImg('zobo')}</span></a>
      <a class="cat cat-mix" href="/customize"><span><strong>Custom mixes</strong>Preorder your own fruit combination</span><span class="cat-art">${fruitImg('pineapple')}${fruitImg('watermelon')}${fruitImg('orange')}</span></a>
    </div>
  </div>
</section>

<section class="section campaign">
  <div class="wrap campaign-grid">
    <div><p class="eyebrow">Made your way</p><h2>Your fruits. Your mix. <em>Your refreshment.</em></h2>
      <p class="lead">Choose from our available fruits and create a combination that suits your taste.</p>
      ${c.mix.enabled && fruits.length ? `<p>Pick ${rangeText(c.mix)} fruits per blend. Mixes are preordered and paid for in advance.</p>` : ''}
      <a class="btn btn-lime" href="/customize">Build My Blend</a></div>
    <div class="collage" aria-hidden="true">${fruits.slice(0, 5).map((f, i) => `<img class="c${i}" src="${esc(f.image || '/img/fruit/generic.svg')}" alt="" width="200" height="200" loading="lazy">`).join('')}</div>
  </div>
</section>

<section class="story">
  <div class="story-photo"><img src="/img/story-768.webp" srcset="/img/story-480.webp 480w, /img/story-768.webp 768w, /img/story-1152.webp 1152w" sizes="(min-width:900px) 45vw, 100vw" width="1152" height="1536" loading="lazy" alt="A smiling woman holds a bottle of Earthy Drinks pineapple juice towards the camera"></div>
  <div class="story-copy"><h2>Goodness from nature, made for you.</h2>
    <p class="lead">Earthy Drinks brings you refreshing natural beverages inspired by the goodness of the earth. From classic fruit juices to tigernut, zobo and fruit combinations you choose yourself.</p>
    <a class="btn" href="/about">Meet Earthy Drinks</a></div>
</section>

<section class="section">
  <div class="wrap how-wrap"><div><h2>How ordering works.</h2><p>Custom mixes are made to order, so they are booked ahead.</p>${rhythm(c)}</div>
  ${steps([['bottle', 'Choose your drinks', 'Pick bottles from the shop or build a fruit mix.'], ['calendar', 'Select a date', 'Choose an open collection or delivery date.'], providerName() ? ['card', 'Pay and confirm', 'Your order is confirmed once payment is verified.'] : ['card', 'Send and confirm', 'Send your order on WhatsApp. We confirm it with you.'], ['leaf', 'Enjoy', 'Collect or receive your Earthy Drinks.']])}</div>
</section>

${s.faqs.length ? `<section class="section surface-white"><div class="wrap narrow"><h2>Good to know.</h2>${faqList(s.faqs)}</div></section>` : ''}

<section class="section final">
  <div class="wrap final-grid"><div><h2>Ready for a refreshing experience?</h2><div class="row"><a class="btn btn-cream" href="/shop">Shop Drinks</a><a class="btn btn-ghost" href="${waLink(s, 'Hello Earthy Drinks, I would like to place an order.')}" data-track="final" rel="noopener">Chat With Us</a></div></div>
  <div class="final-bottles" aria-hidden="true">${['watermelon-juice', 'pineapple-juice'].map((x) => (by(x)?.image ? `<div>${productImage(by(x), { sizes: '200px' }).replace(/alt="[^"]*"/, 'alt=""')}</div>` : '')).join('')}</div></div>
</section>`;
}

const CATS = [['all', 'All'], ['fruit-juice', 'Fruit juices'], ['tigernut', 'Tigernut'], ['zobo', 'Zobo'], ['seasonal', 'Seasonal']];

export function shop(c, category) {
  const cats = CATS.filter(([id]) => id === 'all' || c.products.some((p) => p.category === id));
  const active = cats.some(([id]) => id === category) ? category : 'all';
  const panel = schedulePanel(c);
  return `<section class="page-head"><div class="wrap"><h1>Find your favourite flavour.</h1>
  <p class="batch batch-${panel.state}"><span class="dot" aria-hidden="true"></span><span><strong>${esc(panel.title)}.</strong> ${esc(panel.text)}</span></p></div></section>
<section class="section-tight surface-white"><div class="wrap">
  <div class="filters"><div class="chips" role="group" aria-label="Category">${cats.map(([id, label]) => `<button type="button" class="chip" data-filter="${id}" aria-pressed="${id === active}">${label}</button>`).join('')}</div>
    <div class="filter-tools"><label class="search"><span class="sr">Search drinks by name</span><input type="search" id="search" placeholder="Search drinks" autocomplete="off"></label>
    <label class="check"><input type="checkbox" id="only-available"> Available to order now</label></div></div>
  <p class="sr" aria-live="polite" id="result-count"></p>
  <h2 class="sr">Drinks</h2>
  <div class="grid products">${c.products.map((p) => productCard(p, c.settings)).join('')}</div>
  <div class="empty" id="no-results" hidden><h2 class="h3">No drinks match that.</h2><p>Try another name or clear the filters.</p><button class="btn btn-outline" type="button" id="clear-filters">Clear filters</button></div>
  <p class="shop-foot">Want a different combination? <a class="text-link" href="/customize">Build your own mix</a> or <a class="text-link" href="/about?topic=flavour#feedback">suggest a flavour</a>.</p>
</div></section>`;
}

export function product(c, p) {
  const s = c.settings;
  const next = c.dates.open[0];
  const info = [['Ingredients', p.ingredients], ['Allergens', p.allergens], ['Storage', p.storage]];
  const others = c.products.filter((o) => o.id !== p.id).slice(0, 4);
  const missing = info.filter((i) => !i[1]).map((i) => i[0].toLowerCase());
  return `<div class="wrap crumbs"><a href="/shop">Shop Drinks</a> / <span aria-current="page">${esc(p.name)}</span></div>
<section class="detail wrap" data-product data-detail data-id="${p.id}" data-slug="${p.slug}" data-name="${esc(p.name)}" style="--accent:${esc(p.accent)}">
  <div class="stage stage-large">${productImage(p, { eager: true, sizes: '(min-width:900px) 45vw, 92vw' })}</div>
  <div class="detail-copy"><h1>${esc(p.name)}</h1><p class="lead">${esc(p.description)}</p>
    <div class="buy" id="buy">${buyBox(p, s)}</div>
    <dl class="facts">${info.filter((i) => i[1]).map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}
      <div><dt>When you get it</dt><dd>${next ? `${esc(next.label)}: ${longDate(next.date)}. Order before ${lagosTime(next.closesAt)}.` : 'No order date is open right now.'}</dd></div></dl>
    ${missing.length ? `<p class="muted">Need ${missing.join(', ')} details? <a class="text-link" rel="noopener" data-track="ingredients" href="${waLink(s, `Hello Earthy Drinks, please share the ${missing.join(', ')} details for ${p.name}.`)}">Ask before you order</a>.</p>` : ''}
  </div>
</section>
${p.status === 'available' ? `<div class="sticky-buy" data-sticky><div><span>${esc(p.name)}</span><strong data-sticky-total></strong></div><button class="btn" type="button" data-sticky-add>Add to Cart</button></div>` : ''}
${others.length ? `<section class="section surface-white"><div class="wrap"><h2>More to enjoy.</h2><div class="grid products">${others.map((o) => productCard(o, s)).join('')}</div></div></section>` : ''}`;
}

export const progress = (current) => `<ol class="progress" aria-label="Order steps">${['Fruits', 'Bottle', 'Date', 'Details', providerName() ? 'Payment' : 'Send'].map((label, i) => `<li data-progress="${i + 1}"${i + 1 === current ? ' aria-current="step"' : ''}><span>${i + 1}</span>${label}</li>`).join('')}</ol>`;

export function customize(c) {
  const { mix, fruits, settings: s } = c;
  const panel = schedulePanel(c);
  if (!mix.enabled) {
    return `<section class="section"><div class="wrap narrow"><h1>Fruit mixes are paused.</h1><p class="lead">We are not taking custom mixes right now.</p><div class="row"><a class="btn" href="/shop">Shop Drinks</a><a class="btn btn-outline" href="${waLink(s)}" rel="noopener">Ask on WhatsApp</a></div></div></section>`;
  }
  return `<section class="page-head head-forest"><div class="wrap"><h1>Create your own fruit mix.</h1>
  <p class="lead">Only fruits available right now can be selected. ${providerName() ? 'Payment secures your booking.' : 'We confirm your blend with you.'}</p>
  <p class="batch batch-${panel.state}"><span class="dot" aria-hidden="true"></span><span><strong>${esc(panel.title)}.</strong> ${esc(panel.text)}</span></p></div></section>
<div class="wrap">${progress(1)}</div>
<div class="wrap builder" data-builder data-min="${mix.min}" data-max="${mix.max}">
  <div class="builder-main">
    <section data-stage="1" aria-labelledby="step-fruits"><h2 id="step-fruits" tabindex="-1">Choose your fruits</h2>
      <p id="fruit-rule">Select ${rangeText(mix)} fruits.</p>
      <div class="grid fruits">${fruits.map((f) => `<button type="button" class="fruit" data-fruit="${f.id}" aria-pressed="false" style="--accent:${esc(f.accent)}"${f.selectable ? '' : ' disabled'}>
        <span class="tick" aria-hidden="true">${icon('check')}</span><img src="${esc(f.image || '/img/fruit/generic.svg')}" alt="" width="200" height="200" loading="lazy">
        <strong>${esc(f.name)}</strong><span>${f.selectable ? (f.surcharge ? `+${naira(f.surcharge)} per bottle` : 'Available') : 'Not available now'}</span></button>`).join('')}</div>
      <p class="form-error" id="fruit-error" role="alert"></p>
      <p><a class="text-link" href="/about?topic=fruit-suggestion#feedback">Suggest a Fruit</a></p>
      <button class="btn" type="button" data-next>Continue to bottle size</button>
    </section>
    <section data-stage="2" aria-labelledby="step-size" hidden><h2 id="step-size" tabindex="-1">Bottle and quantity</h2>
      ${mix.sizes.length ? `<fieldset class="options"><legend>Bottle size</legend>${mix.sizes.map((z, i) => `<label class="option"><input type="radio" name="size" value="${z.id}"${i === 0 ? ' checked' : ''}><span><strong>${esc(z.size)}</strong><em>${naira(z.price)} per bottle</em></span></label>`).join('')}</fieldset>`
    : '<p class="notice">Bottle sizes and prices for mixes are being confirmed. Send us your blend and we will reply with the details.</p>'}
      <div class="qty-block"><p id="qty-label">Number of bottles</p><div class="stepper" data-stepper><button type="button" data-step="-1" aria-label="Fewer bottles">−</button><input type="number" inputmode="numeric" id="mix-qty" value="1" min="1" max="${s.max_qty_per_line}" aria-labelledby="qty-label" data-qty><button type="button" data-step="1" aria-label="More bottles">+</button></div></div>
      <div class="row"><button class="btn btn-outline" type="button" data-back>Back to fruits</button>
      ${mix.sizes.length ? '<button class="btn" type="button" data-finish>Add to cart and choose a date</button>' : '<a class="btn" data-whatsapp-blend rel="noopener" href="#">Send my blend on WhatsApp</a>'}</div>
    </section>
  </div>
  <aside class="summary" aria-label="Your blend"><div class="bowl" data-bowl aria-hidden="true"><p>Your fruits appear here</p></div>
    <p class="caption">Illustration only, not the colour of the finished drink.</p>
    <h2 class="h3">Your blend</h2><p data-blend aria-live="polite">No fruits selected yet.</p>
    <dl class="totals"><div><dt>Price per bottle</dt><dd data-unit>—</dd></div><div><dt>Subtotal</dt><dd data-subtotal>—</dd></div></dl>
    <p class="muted">Any delivery fee is shown before you pay.</p></aside>
</div>
<div class="sticky-buy builder-bar" data-sticky><div><span data-bar-count>0 of ${mix.max} fruits</span><strong data-bar-total></strong></div><button class="btn" type="button" data-bar-next>Continue</button></div>`;
}

export function about(c) {
  const s = c.settings;
  return `<section class="about-hero"><div class="wrap about-grid"><div><h1>Goodness from nature, made for you.</h1>
  <p class="lead">Earthy Drinks brings you refreshing natural beverages inspired by the goodness of the earth, from classic fruit juices to tigernut, zobo and personalized fruit combinations.</p>
  <div class="row"><a class="btn" href="${waLink(s, 'Hello Earthy Drinks!')}" data-track="about" rel="noopener">Chat on WhatsApp</a><a class="btn btn-outline" href="${telLink(s.phone_primary)}">Call ${esc(s.phone_primary)}</a></div></div>
  <img src="/img/story-768.webp" srcset="/img/story-480.webp 480w, /img/story-768.webp 768w, /img/story-1152.webp 1152w" sizes="(min-width:900px) 38vw, 90vw" width="1152" height="1536" alt="A smiling woman holds a bottle of Earthy Drinks pineapple juice towards the camera"></div></section>
<section class="section surface-white"><div class="wrap values"><h2>What we care about.</h2><ul>
  <li><h3>Flavour from the source</h3><p>Our drinks start with fruit, tigernuts and hibiscus.</p></li>
  <li><h3>Honest availability</h3><p>You can only book fruits and drinks we have marked available.</p></li>
  <li><h3>Your choice</h3><p>Take a classic flavour, or put your own blend together.</p></li></ul></div></section>
<section class="section"><div class="wrap contact-grid"><div><h2>Reach us.</h2><ul class="contact">
  <li><a href="${telLink(s.phone_primary)}">${icon('phone')}${esc(s.phone_primary)}</a></li>
  ${s.phone_secondary ? `<li><a href="${telLink(s.phone_secondary)}">${icon('phone')}${esc(s.phone_secondary)}</a></li>` : ''}
  <li><a href="${waLink(s)}" data-track="about" rel="noopener">${icon('chat')}WhatsApp</a></li></ul>
  ${s.pickup_location ? `<h3>Collection point</h3><p>${esc(s.pickup_location)}</p>` : ''}${s.address ? `<h3>Address</h3><p>${esc(s.address)}</p>` : ''}${s.opening_hours ? `<h3>Hours</h3><p>${esc(s.opening_hours)}</p>` : ''}</div>
  <div><h2>Questions.</h2>${faqList(s.faqs)}</div></div></section>
<section class="section sand" id="feedback"><div class="wrap narrow"><h2>Tell us what you want to drink next.</h2>
  <p>Suggest a fruit, ask for a flavour or tell us about an order. This does not place an order.</p>
  <form class="form" id="feedback-form" novalidate>
    <div class="field"><label for="category">What is this about?</label><select id="category" name="category"><option value="fruit-suggestion">Fruit suggestion</option><option value="flavour">New flavour request</option><option value="order">Feedback on an order</option><option value="availability">Interest in an unavailable drink</option><option value="other">Something else</option></select></div>
    <div class="field"><label for="message">Your message</label><textarea id="message" name="message" rows="4" maxlength="1500" required aria-describedby="message-error"></textarea><p class="form-error" id="message-error"></p></div>
    <div class="two"><div class="field"><label for="name">Name <span>(optional)</span></label><input id="name" name="name" autocomplete="name" maxlength="80"></div>
    <div class="field"><label for="contact">Phone or email <span>(optional, if you want a reply)</span></label><input id="contact" name="contact" maxlength="120" aria-describedby="contact-help"></div></div>
    <p class="muted" id="contact-help">We use these details only to respond to your message.</p>
    <div class="hp" aria-hidden="true"><label>Leave empty<input name="website" tabindex="-1" autocomplete="off"></label></div>
    <button class="btn" type="submit">Send feedback</button><p class="form-status" role="status"></p>
  </form></div></section>`;
}

export const cartPage = () => `<section class="section"><div class="wrap narrow"><h1>Your cart</h1><div data-cart-view data-page></div><noscript><p>Please switch on JavaScript to use the cart.</p></noscript></div></section>`;

export const checkoutPage = () => `<section class="section-tight"><div class="wrap">${progress(3)}<h1 class="h2">Checkout</h1><p class="muted">No account needed.</p>
<div data-checkout aria-busy="true"><div class="skeleton" style="height:420px"></div></div><noscript><p>Please switch on JavaScript to check out.</p></noscript></div></section>`;

export const orderPage = (reference) => `<section class="section"><div class="wrap narrow"><div data-order="${esc(reference)}" aria-busy="true"><h1 class="h2">Checking your order…</h1><div class="skeleton" style="height:320px"></div></div>
<noscript><p>Please switch on JavaScript to see your order.</p></noscript></div></section>`;

export const policy = (title, text) => `<section class="section"><div class="wrap narrow prose"><h1>${esc(title)}</h1>${text.split(/\n{2,}/).map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('')}</div></section>`;

export const notFound = () => `<section class="section"><div class="wrap narrow"><h1>That page isn’t here.</h1><p class="lead">The drink or page may have moved.</p><div class="row"><a class="btn" href="/shop">Browse Drinks</a><a class="btn btn-outline" href="/">Go home</a></div></div></section>`;
