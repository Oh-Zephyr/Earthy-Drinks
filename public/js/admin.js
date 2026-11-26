// Owner dashboard. All permissions are enforced by the server; hiding things here is only convenience.
const app = document.getElementById('app');
const toasts = document.querySelector('.toast-region');
let me = null;

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === false || v == null) continue;
    if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (k === 'class') node.className = v;
    else if (k === 'value') node.value = v;
    else node.setAttribute(k, v === true ? '' : v);
  }
  node.append(...children.flat(3).filter((c) => c != null && c !== false));
  return node;
}
const money = (k) => `₦${(Number(k) / 100).toLocaleString('en-NG', { minimumFractionDigits: Number(k) % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
const day = (iso) => new Date(`${String(iso).slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const when = (t) => (t ? new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Africa/Lagos' }) : '');
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const STATUS = { not_started: 'Not started', preparing: 'Preparing', ready: 'Ready', out_for_delivery: 'Out for delivery', completed: 'Completed', cancelled: 'Cancelled' };
const waNumber = (phone) => phone.replace(/\D/g, '').replace(/^0/, '234');

function toast(message, error = false) {
  const node = el('div', { class: `toast${error ? ' is-error' : ''}` }, el('span', {}, message));
  toasts.replaceChildren(node);
  setTimeout(() => node.remove(), error ? 8000 : 3500);
}

async function api(path, method = 'GET', body) {
  let res;
  try {
    res = await fetch(`/api/admin/${path}`, { method, headers: { 'X-Requested-With': 'earthy-admin', ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  } catch { throw new Error('No connection. Nothing was saved.'); }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && path !== 'login') { me = null; showLogin(); }
  if (!res.ok) throw Object.assign(new Error(data.error || 'Something went wrong.'), { details: data.details, status: res.status });
  return data;
}

/** Run an action with the button disabled, reporting failures. */
async function run(button, fn) {
  if (button) button.disabled = true;
  try { await fn(); } catch (err) { toast(err.message, true); } finally { if (button) button.disabled = false; }
}
const action = (label, fn, cls = 'btn btn-outline btn-small') => el('button', { type: 'button', class: cls, onclick: (e) => run(e.currentTarget, fn) }, label);
/** A destructive button that needs a second press. */
function confirmAction(label, fn) {
  let armed; const b = el('button', { type: 'button', class: 'btn btn-outline btn-small danger' }, label);
  b.addEventListener('click', () => {
    if (!armed) { b.textContent = `Press again to ${label.toLowerCase()}`; armed = setTimeout(() => { armed = null; b.textContent = label; }, 4000); return; }
    clearTimeout(armed); armed = null; b.textContent = label; run(b, fn);
  });
  return b;
}

// ---------- Forms ----------
let uid = 0;
async function shrinkImage(file) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1200 / Math.max(bitmap.width, bitmap.height));
  const canvas = el('canvas', { width: Math.round(bitmap.width * scale), height: Math.round(bitmap.height * scale) });
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  let url = canvas.toDataURL('image/webp', 0.85);
  if (!url.startsWith('data:image/webp')) url = canvas.toDataURL('image/png');
  return url;
}

function control(f, value) {
  const id = `f${++uid}`;
  const common = { id, name: f.name };
  let input; let extra = null;
  if (f.type === 'textarea') input = el('textarea', { ...common, rows: f.rows || 3, maxlength: f.max }, value ?? '');
  else if (f.type === 'select') {
    input = el('select', common, f.options.map(([v, label]) => el('option', { value: v }, label)));
    input.value = value ?? f.options[0][0];
  } else if (f.type === 'checkbox') input = el('input', { ...common, type: 'checkbox', checked: Boolean(value) });
  else if (f.type === 'image') {
    input = el('input', { ...common, type: 'hidden', value: value || '' });
    const preview = el('img', { class: 'preview', alt: 'Current image', hidden: !value, src: value ? (/^\/img\/[a-z-]+$/.test(value) ? `${value}-480.webp` : value) : null });
    const picker = el('input', { id: `${id}-file`, type: 'file', accept: 'image/jpeg,image/png,image/webp' });
    picker.addEventListener('change', () => run(picker, async () => {
      if (!picker.files[0]) return;
      const { url } = await api('media', 'POST', { dataUrl: await shrinkImage(picker.files[0]) });
      input.value = url; preview.src = url; preview.hidden = false; toast('Image uploaded. Press Save to use it.');
    }));
    extra = el('div', { class: 'image-field' }, preview, picker, action('Remove image', async () => { input.value = ''; preview.hidden = true; }));
  } else {
    const type = { money: 'number', number: 'number', time: 'time', date: 'date', colour: 'color', password: 'password', email: 'email' }[f.type] || 'text';
    input = el('input', { ...common, type, maxlength: f.max, min: f.type === 'money' ? 0 : f.minValue, step: f.type === 'money' ? '0.01' : f.type === 'number' ? 1 : null, autocomplete: f.autocomplete || 'off' });
    if (f.type === 'money') input.value = value == null ? '' : value / 100;
    else input.value = value ?? (f.type === 'colour' ? '#A8CB85' : '');
  }
  const error = el('p', { class: 'form-error', 'data-error': f.name });
  const help = f.help ? el('p', { class: 'muted', id: `${id}-help` }, f.help) : null;
  if (help) input.setAttribute('aria-describedby', `${id}-help`);
  if (f.type === 'checkbox') return el('div', { class: 'field wide' }, el('label', { class: 'check', for: id }, input, f.label), help, error);
  return el('div', { class: `field${f.type === 'textarea' || f.type === 'image' ? ' wide' : ''}` }, el('label', { for: f.type === 'image' ? `${id}-file` : id }, f.label), input, extra, help, error);
}

function read(form, fields) {
  const out = {};
  for (const f of fields) {
    const input = form.elements.namedItem(f.name);
    if (f.type === 'checkbox') out[f.name] = input.checked;
    else if (f.type === 'money' || f.type === 'number') out[f.name] = input.value === '' ? null : Math.round(Number(input.value) * (f.type === 'money' ? 100 : 1));
    else if (f.type === 'select' && f.numeric) out[f.name] = Number(input.value);
    else out[f.name] = input.value;
  }
  return out;
}

function formFor(fields, values, submitLabel, onSubmit, extras = []) {
  const button = el('button', { type: 'submit', class: 'btn btn-small' }, submitLabel);
  const form = el('form', { class: 'edit', novalidate: true }, el('div', { class: 'fields' }, fields.map((f) => control(f, values[f.name]))), el('div', { class: 'row' }, button, extras));
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    for (const p of form.querySelectorAll('[data-error]')) p.textContent = '';
    for (const i of form.querySelectorAll('[aria-invalid]')) i.removeAttribute('aria-invalid');
    run(button, async () => {
      try { await onSubmit(read(form, fields)); } catch (err) {
        let first;
        for (const [k, msg] of Object.entries(err.details || {})) {
          const p = form.querySelector(`[data-error="${k}"]`); if (!p) continue;
          p.textContent = msg; const input = form.elements.namedItem(k); input?.setAttribute('aria-invalid', 'true'); first ||= input;
        }
        first?.focus();
        throw err;
      }
    });
  });
  return form;
}

/** List, add, edit and delete rows of one editable table. */
function editor({ resource, rows, fields, title, summary, defaults = {}, addLabel, refresh, children }) {
  const items = rows.map((row) => el('details', { class: 'item', 'data-key': `${resource}-${row.id}` },
    el('summary', {}, el('span', {}, el('strong', {}, title(row)), el('small', {}, summary(row))), row.enabled === false ? el('em', { class: 'tag off' }, 'Off') : null),
    formFor(fields, row, 'Save', async (data) => { await api(`data/${resource}/${row.id}`, 'PATCH', data); toast('Saved.'); await refresh(); },
      [confirmAction('Delete', async () => { await api(`data/${resource}/${row.id}`, 'DELETE'); toast('Deleted.'); await refresh(); })]),
    children?.(row)));
  const add = el('details', { class: 'item add', 'data-key': `${resource}-new-${defaults.product_id || ''}` }, el('summary', {}, el('strong', {}, `+ ${addLabel}`)),
    formFor(fields, defaults, addLabel, async (data) => { await api(`data/${resource}`, 'POST', { ...defaults, ...data }); toast('Added.'); add.open = false; await refresh(); }));
  return el('div', { class: 'list' }, items, add);
}

async function settingsForm(fields, refresh, label = 'Save') {
  const values = await api('settings');
  return formFor(fields, values, label, async (data) => { await api('settings', 'PUT', data); toast('Saved.'); await refresh(); });
}

const block = (title, ...content) => el('section', { class: 'block' }, el('h2', {}, title), content);
const table = (heads, rows, empty) => (rows.length
  ? el('div', { class: 'table-wrap', tabindex: 0 }, el('table', {}, el('thead', {}, el('tr', {}, heads.map((h) => el('th', { scope: 'col' }, h)))), el('tbody', {}, rows.map((r) => el('tr', {}, r.map((c) => el('td', {}, c)))))))
  : el('p', { class: 'muted' }, empty));

// ---------- Screens ----------
const EVENT_NAMES = {
  view_item_list: 'Saw the shop', view_item: 'Opened a drink', add_to_cart: 'Added to cart', custom_mix_started: 'Started a mix', custom_mix_completed: 'Completed a mix',
  begin_checkout: 'Reached checkout', add_payment_info: 'Pressed Pay', purchase: 'Paid (verified)', payment_failed: 'Payment problem', whatsapp_click: 'Opened WhatsApp', fruit_suggestion: 'Sent a fruit suggestion',
};

async function today() {
  const o = await api('overview');
  const stat = (label, value, href) => el('a', { class: 'stat', href }, el('strong', {}, String(value)), el('span', {}, label));
  const todo = o.checklist.filter((c) => !c.done);
  const owner = me.role === 'owner';
  const funnel = Object.entries(EVENT_NAMES).map(([key, label]) => {
    const n = (d) => o.funnel.filter((f) => f.name === key && (d === 'all' || f.device === d)).reduce((s, f) => s + f.n, 0);
    return key === 'purchase' ? [label, '–', '–', n('all')] : [label, n('mobile'), n('desktop'), n('all')];
  }).filter((r) => r[3]);
  return [
    el('div', { class: 'stats' },
      stat('Paid orders to fulfil', o.counts.to_fulfil, '#orders'), stat('Need your attention', o.counts.review, '#orders/review'),
      stat('Waiting for payment', o.counts.awaiting, '#orders/awaiting'), stat('New messages', o.newFeedback, '#feedback'),
      owner ? stat(`Paid in 30 days (${o.counts.paid30} orders)`, money(o.counts.revenue30), '#orders') : null),
    o.payment !== 'paystack' ? el('p', { class: 'notice' }, o.payment === 'sandbox' ? 'Test payments are on. No real money moves.' : 'Online payment is off. Shoppers are asked to order on WhatsApp.') : null,
    !o.mail.configured ? el('p', { class: 'notice' }, `Email alerts are not connected. Check this dashboard for new orders. ${o.mail.waiting} message(s) are waiting.`) : null,
    block('What to prepare', table(['Date', 'Collection / delivery', 'Drink', 'Size', 'Bottles'],
      o.production.map((p) => [day(p.fulfil_date), p.option_label, p.fruit_names ? `${p.name}: ${p.fruit_names}` : p.name, p.size_label, p.bottles]), 'No paid orders waiting.')),
    o.lowStock.length ? block('Low stock', table(['Drink', 'Size', 'Left'], o.lowStock.map((l) => [l.name, l.size_label, l.stock]), '')) : null,
    owner && todo.length ? block('Before you take real orders', el('ul', { class: 'checklist' }, o.checklist.map((c) => el('li', { class: c.done ? 'done' : '' },
      el('span', { 'aria-hidden': 'true' }, c.done ? '✓' : '○'), el('span', {}, c.label, el('small', {}, c.done ? 'Done' : c.note || 'To do')))))) : null,
    block('Shopping activity, last 30 days', table(['Step', 'Phone', 'Computer', 'All'], funnel, 'No activity recorded yet.'),
      el('p', { class: 'muted' }, 'Anonymous counts of actions, not of people.'),
      o.fruitDemand.length ? el('p', {}, `Most picked fruits: ${o.fruitDemand.map((f) => `${f.fruit} (${f.n})`).join(', ')}`) : null),
  ];
}

const orderState = { date: '', search: '' };
async function orders(view = 'paid') {
  const query = () => new URLSearchParams({ view, date: orderState.date, search: orderState.search }).toString();
  const results = el('div', { class: 'list', 'aria-live': 'polite' });
  const csv = el('a', { class: 'btn btn-outline btn-small', download: '' }, 'Download CSV');
  async function load() {
    csv.href = `/api/admin/orders.csv?${query()}`;
    const rows = await api(`orders?${query()}`);
    results.replaceChildren(...(rows.length ? rows.map(orderCard) : [el('p', { class: 'muted' }, 'No orders here.')]));
  }
  function orderCard(o) {
    const owner = me.role === 'owner';
    const replace = (next) => card.replaceWith(orderCard(next));
    const act = async (what, body = {}) => { replace(await api(`orders/${o.id}/${what}`, 'POST', body)); toast('Updated.'); };
    const controls = [];
    if (o.payment_status === 'paid' && o.stock_committed) {
      const select = el('select', { 'aria-label': `Progress of ${o.reference}` }, Object.entries(STATUS).filter(([k]) => k !== 'cancelled' && (k !== 'out_for_delivery' || o.method === 'delivery')).map(([k, v]) => el('option', { value: k }, v)));
      select.value = o.fulfilment_status === 'cancelled' ? 'not_started' : o.fulfilment_status;
      controls.push(el('div', { class: 'row' }, select, action('Update progress', () => act('status', { status: select.value }), 'btn btn-small')));
    }
    if (o.payment_status === 'awaiting') controls.push(action('Check payment now', () => act('verify')));
    if (owner && o.payment_status === 'paid' && (o.needs_review || !o.stock_committed)) {
      controls.push(el('details', {}, el('summary', {}, o.stock_committed ? 'Mark as checked' : 'Accept this order'),
        formFor([{ name: 'note', label: 'What did you check?', max: 300 }], {}, o.stock_committed ? 'Mark as checked' : 'Accept order', (d) => act('accept', d))));
    }
    if (owner && o.payment_status === 'paid') {
      controls.push(el('details', {}, el('summary', {}, 'Record a refund'),
        el('p', { class: 'muted' }, 'First send the money back from your payment dashboard. This only records it here.'),
        formFor([{ name: 'note', label: 'Refund reference or note', max: 300 }], {}, 'Record refund', (d) => act('refund', d))));
    }
    if (owner && o.fulfilment_status !== 'cancelled' && o.fulfilment_status !== 'completed') controls.push(confirmAction('Cancel order', () => act('status', { status: 'cancelled' })));
    const card = el('article', { class: 'order' },
      el('header', {}, el('h2', {}, o.reference),
        el('em', { class: `tag ${o.payment_status}` }, o.payment_status === 'awaiting' ? (o.hold_live ? 'Awaiting payment' : 'Unpaid, expired') : o.payment_status === 'paid' ? 'Paid' : 'Refunded'),
        el('em', { class: 'tag' }, STATUS[o.fulfilment_status])),
      o.needs_review ? el('p', { class: 'notice' }, o.review_reason) : null,
      el('p', {}, el('strong', {}, day(o.fulfil_date)), ` · ${o.option_label}${o.time_window ? ` · ${o.time_window}` : ''}`),
      el('ul', {}, String(o.items || '').split('; ').map((i) => el('li', {}, i))),
      el('p', {}, el('strong', {}, money(o.total_kobo)), o.delivery_fee_kobo ? ` including ${money(o.delivery_fee_kobo)} delivery` : ''),
      el('p', {}, o.customer_name, ' · ', el('a', { href: `tel:${o.phone}` }, o.phone), ' · ',
        el('a', { href: `https://wa.me/${waNumber(o.phone)}?text=${encodeURIComponent(`Hello ${o.customer_name}, this is Earthy Drinks about your order ${o.reference}.`)}`, target: '_blank', rel: 'noopener' }, 'WhatsApp'),
        el('br'), el('a', { href: `mailto:${o.email}` }, o.email)),
      o.address ? el('p', {}, `Deliver to: ${o.zone_name ? `${o.zone_name}, ` : ''}${o.address}`) : null,
      o.notes ? el('p', {}, `Notes: ${o.notes}`) : null,
      el('p', { class: 'muted' }, `Placed ${when(o.created_at)}${o.paid_at ? ` · paid ${when(o.paid_at)}` : ''}${o.payment_refs ? ` · ${o.payment_refs}` : ''}`),
      el('div', { class: 'controls' }, controls));
    return card;
  }
  const tabs = el('nav', { class: 'chips', 'aria-label': 'Order lists' }, [['paid', 'Paid'], ['review', 'Needs attention'], ['awaiting', 'Awaiting payment'], ['refunded', 'Refunded'], ['all', 'All']]
    .map(([v, label]) => el('a', { class: 'chip', href: `#orders/${v}`, 'aria-current': v === view ? 'page' : null }, label)));
  const date = el('input', { type: 'date', id: 'order-date', value: orderState.date });
  const search = el('input', { type: 'search', id: 'order-search', value: orderState.search, placeholder: 'Reference, name or phone' });
  const filters = el('form', { class: 'filter-row' },
    el('div', { class: 'field' }, el('label', { for: 'order-date' }, 'Date'), date),
    el('div', { class: 'field' }, el('label', { for: 'order-search' }, 'Search'), search),
    el('button', { class: 'btn btn-small', type: 'submit' }, 'Show'),
    action('Clear', async () => { date.value = ''; search.value = ''; Object.assign(orderState, { date: '', search: '' }); await load(); }),
    me.role === 'owner' ? csv : null);
  filters.addEventListener('submit', (e) => { e.preventDefault(); Object.assign(orderState, { date: date.value, search: search.value }); run(e.submitter, load); });
  await load();
  return [tabs, filters, results];
}

const imageField = { name: 'image', label: 'Photo', type: 'image', help: 'A clear photo of the real bottle. It is resized before upload.' };
const PRODUCT = [
  { name: 'name', label: 'Name', max: 80 },
  { name: 'category', label: 'Category', type: 'select', options: [['fruit-juice', 'Fruit juice'], ['tigernut', 'Tigernut'], ['zobo', 'Zobo'], ['seasonal', 'Seasonal']] },
  { name: 'description', label: 'Short description', type: 'textarea', max: 400 },
  { name: 'ingredients', label: 'Ingredients', type: 'textarea', max: 400, rows: 2 },
  { name: 'allergens', label: 'Allergen information', type: 'textarea', max: 400, rows: 2 },
  { name: 'storage', label: 'Storage', type: 'textarea', max: 400, rows: 2 },
  imageField,
  { name: 'accent', label: 'Background colour', type: 'colour' },
  { name: 'sort', label: 'Position (smaller shows first)', type: 'number', minValue: 0 },
  { name: 'enabled', label: 'Show on the website', type: 'checkbox' },
  { name: 'featured', label: 'Show on the home page', type: 'checkbox' },
];
const VARIANT = [
  { name: 'size_label', label: 'Bottle size', max: 40, help: 'As you want customers to see it' },
  { name: 'price_kobo', label: 'Price (₦)', type: 'money' },
  { name: 'stock', label: 'Bottles in stock', type: 'number', minValue: 0, help: 'Leave empty if you do not count stock' },
  { name: 'low_stock_threshold', label: 'Warn me at', type: 'number', minValue: 0 },
  { name: 'sort', label: 'Position', type: 'number', minValue: 0 },
  { name: 'enabled', label: 'On sale', type: 'checkbox' },
];

async function drinks() {
  const [products, variants] = await Promise.all([api('data/products'), api('data/variants')]);
  const refresh = () => route(true);
  return [
    el('p', { class: 'muted' }, 'A drink without a price shows “Price to be confirmed” and cannot be bought online.'),
    editor({
      resource: 'products', rows: products, fields: PRODUCT, refresh, addLabel: 'Add a drink',
      defaults: { category: 'fruit-juice', accent: '#A8CB85', sort: 50, enabled: false },
      title: (p) => p.name,
      summary: (p) => { const v = variants.filter((x) => x.product_id === p.id); return v.length ? v.map((x) => `${x.size_label} ${money(x.price_kobo)}${x.stock == null ? '' : `, ${x.stock} left`}`).join(' · ') : 'No price yet'; },
      children: (p) => el('div', { class: 'sub' }, el('h2', {}, `Sizes and prices for ${p.name}`), editor({
        resource: 'variants', rows: variants.filter((v) => v.product_id === p.id), fields: VARIANT, refresh, addLabel: 'Add a size',
        defaults: { product_id: p.id, enabled: true, sort: 0 }, title: (v) => v.size_label,
        summary: (v) => `${money(v.price_kobo)} · ${v.stock == null ? 'stock not counted' : `${v.stock} in stock`}`,
      })),
    }),
  ];
}

async function mix() {
  const [fruits, sizes] = await Promise.all([api('data/fruits'), api('data/mix-sizes')]);
  const refresh = () => route(true);
  return [
    block('Mix rules', await settingsForm([
      { name: 'mix_enabled', label: 'Offer custom fruit mixes', type: 'checkbox' },
      { name: 'mix_min', label: 'Fewest fruits in a mix', type: 'number', minValue: 1 },
      { name: 'mix_max', label: 'Most fruits in a mix', type: 'number', minValue: 1 },
    ], refresh)),
    block('Mix bottle sizes and prices', editor({
      resource: 'mix-sizes', rows: sizes, refresh, addLabel: 'Add a mix size', defaults: { enabled: true, sort: 0 },
      fields: [{ name: 'size_label', label: 'Bottle size', max: 40 }, { name: 'price_kobo', label: 'Price per bottle (₦)', type: 'money' }, { name: 'sort', label: 'Position', type: 'number', minValue: 0 }, { name: 'enabled', label: 'On sale', type: 'checkbox' }],
      title: (s) => s.size_label, summary: (s) => money(s.price_kobo),
    })),
    block('Fruits', editor({
      resource: 'fruits', rows: fruits, refresh, addLabel: 'Add a fruit', defaults: { enabled: false, accent: '#A8CB85', surcharge_kobo: 0, sort: 50, image: '/img/fruit/generic.svg' },
      fields: [{ name: 'name', label: 'Name', max: 60 }, imageField, { name: 'accent', label: 'Colour', type: 'colour' }, { name: 'surcharge_kobo', label: 'Extra charge per bottle (₦)', type: 'money' },
        { name: 'stock', label: 'Bottles you can still make with it', type: 'number', minValue: 0, help: 'Leave empty for no limit' }, { name: 'sort', label: 'Position', type: 'number', minValue: 0 }, { name: 'enabled', label: 'Available now', type: 'checkbox' }],
      title: (f) => f.name, summary: (f) => `${f.enabled ? 'Available' : 'Not available'}${f.surcharge_kobo ? ` · +${money(f.surcharge_kobo)}` : ''}${f.stock == null ? '' : ` · ${f.stock} left`}`,
    })),
  ];
}

async function schedule() {
  const [options, blackouts, zones] = await Promise.all([api('data/options'), api('data/blackouts'), api('data/zones')]);
  const refresh = () => route(true);
  return [
    block('Taking orders', await settingsForm([
      { name: 'ordering_open', label: 'Accept orders now', type: 'checkbox' },
      { name: 'schedule_confirmed', label: 'I have checked the days, times and capacity below', type: 'checkbox' },
      { name: 'hold_minutes', label: 'Minutes to hold stock while someone pays', type: 'number', minValue: 10 },
      { name: 'max_qty_per_line', label: 'Largest quantity per item', type: 'number', minValue: 1 },
    ], refresh)),
    block('Collection and delivery days', el('p', { class: 'muted' }, 'All times are Lagos time. “Days before” counts back from the collection or delivery day. For a Sunday collection, 2 days before means Friday.'), editor({
      resource: 'options', rows: options, refresh, addLabel: 'Add a day',
      defaults: { method: 'pickup', weekday: 0, opens_days_before: 7, opens_time: '18:00', cutoff_days_before: 2, cutoff_time: '12:00', enabled: false },
      fields: [
        { name: 'label', label: 'Name customers see', max: 80 },
        { name: 'method', label: 'Type', type: 'select', options: [['pickup', 'Collection'], ['delivery', 'Delivery']] },
        { name: 'weekday', label: 'Day of the week', type: 'select', numeric: true, options: WEEKDAYS.map((d, i) => [i, d]) },
        { name: 'time_window', label: 'Time window', max: 60, help: 'Optional, e.g. after second service' },
        { name: 'opens_days_before', label: 'Ordering opens (days before)', type: 'number', minValue: 0, help: 'Empty means always open until the cut-off' },
        { name: 'opens_time', label: 'Opening time', type: 'time' },
        { name: 'cutoff_days_before', label: 'Ordering closes (days before)', type: 'number', minValue: 0 },
        { name: 'cutoff_time', label: 'Closing time', type: 'time' },
        { name: 'capacity_bottles', label: 'Most bottles for one day', type: 'number', minValue: 0, help: 'Empty means no limit' },
        { name: 'enabled', label: 'In use', type: 'checkbox' },
      ],
      title: (o) => o.label,
      summary: (o) => `${WEEKDAYS[o.weekday]} · closes ${o.cutoff_days_before} day(s) before at ${o.cutoff_time}${o.capacity_bottles == null ? '' : ` · up to ${o.capacity_bottles} bottles`}`,
    })),
    block('Dates you are not available', editor({
      resource: 'blackouts', rows: blackouts, refresh, addLabel: 'Block a date',
      fields: [{ name: 'day', label: 'Date', type: 'date' }, { name: 'note', label: 'Note to yourself', max: 120 }],
      title: (b) => day(b.day), summary: (b) => b.note || '',
    })),
    block('Delivery areas', el('p', { class: 'muted' }, 'Needed only if you add a delivery day above.'), editor({
      resource: 'zones', rows: zones, refresh, addLabel: 'Add an area', defaults: { enabled: true },
      fields: [{ name: 'name', label: 'Area', max: 80 }, { name: 'fee_kobo', label: 'Delivery fee (₦)', type: 'money' }, { name: 'enabled', label: 'In use', type: 'checkbox' }],
      title: (z) => z.name, summary: (z) => money(z.fee_kobo),
    })),
  ];
}

async function feedback() {
  const rows = await api('feedback');
  if (!rows.length) return [el('p', { class: 'muted' }, 'No messages yet.')];
  return [el('div', { class: 'list' }, rows.map((f) => {
    const select = el('select', { 'aria-label': 'Message status' }, [['new', 'New'], ['read', 'Read'], ['done', 'Done']].map(([v, l]) => el('option', { value: v }, l)));
    select.value = f.status;
    select.addEventListener('change', () => run(select, async () => { await api(`feedback/${f.id}`, 'PATCH', { status: select.value }); toast('Saved.'); }));
    return el('article', { class: 'order' }, el('header', {}, el('h2', {}, String(f.category).replace(/-/g, ' ')), select), el('p', { class: 'pre' }, f.message),
      el('p', { class: 'muted' }, [f.name, f.contact, when(f.created_at)].filter(Boolean).join(' · ')));
  }))];
}

async function business() {
  const values = await api('settings');
  const refresh = () => route(true);
  const group = (title, fields, note) => block(title, note ? el('p', { class: 'muted' }, note) : null, formFor(fields, values, 'Save', async (d) => { Object.assign(values, await api('settings', 'PUT', d)); toast('Saved.'); }));
  const faqRows = el('div', { class: 'list' });
  const faqRow = (f = { q: '', a: '' }) => {
    const row = el('fieldset', { class: 'faq-row' }, el('legend', { class: 'sr' }, 'Question and answer'),
      el('label', {}, 'Question', el('input', { name: 'q', maxlength: 160, value: f.q })),
      el('label', {}, 'Answer', el('textarea', { name: 'a', rows: 3, maxlength: 900 }, f.a)),
      action('Remove', async () => row.remove()));
    return row;
  };
  faqRows.append(...values.faqs.map(faqRow));
  return [
    group('Business and contact', [
      { name: 'business_name', label: 'Business name' }, { name: 'phone_primary', label: 'Phone' }, { name: 'phone_secondary', label: 'Second phone' },
      { name: 'whatsapp', label: 'WhatsApp number', help: 'Country code first, digits only' }, { name: 'contact_email', label: 'Public email', type: 'email' },
      { name: 'owner_email', label: 'Email for order alerts (private)', type: 'email' }, { name: 'address', label: 'Business address' },
      { name: 'pickup_location', label: 'Collection point' }, { name: 'opening_hours', label: 'Opening hours' }, { name: 'announcement', label: 'Announcement bar', help: 'Leave empty to hide' },
    ], 'Empty fields are hidden on the website.'),
    group('Social media', [{ name: 'instagram_url', label: 'Instagram link' }, { name: 'tiktok_url', label: 'TikTok link' }, { name: 'facebook_url', label: 'Facebook link' }], 'Add a link only when the account is active.'),
    group('Policies', [
      { name: 'policy_privacy', label: 'Privacy policy', type: 'textarea', rows: 8, max: 8000 }, { name: 'policy_terms', label: 'Terms', type: 'textarea', rows: 8, max: 8000 },
      { name: 'policy_refunds', label: 'Refunds and cancellations', type: 'textarea', rows: 6, max: 8000 }, { name: 'policy_delivery', label: 'Collection and delivery', type: 'textarea', rows: 6, max: 8000 },
    ], 'A policy page appears on the website once it has text.'),
    block('Questions and answers', faqRows, el('div', { class: 'row' },
      action('Add a question', async () => { const r = faqRow(); faqRows.append(r); r.querySelector('input').focus(); }),
      action('Save questions', async () => {
        const faqs = [...faqRows.children].map((r) => ({ q: r.querySelector('[name=q]').value.trim(), a: r.querySelector('[name=a]').value.trim() })).filter((f) => f.q || f.a);
        await api('settings', 'PUT', { faqs }); toast('Saved.'); await refresh();
      }, 'btn btn-small'))),
  ];
}

async function account() {
  const owner = me.role === 'owner';
  const out = [block('Change your password', formFor([
    { name: 'current', label: 'Current password', type: 'password', autocomplete: 'current-password' },
    { name: 'next', label: 'New password (12 characters or more)', type: 'password', autocomplete: 'new-password' },
  ], {}, 'Change password', async (d) => { await api('password', 'POST', d); toast('Password changed.'); await route(true); }))];
  if (!owner) return out;
  const [users, log] = await Promise.all([api('users'), api('audit')]);
  out.push(block('People who can sign in',
    table(['Email', 'Role', 'Access'], users.map((u) => [u.email, u.role, u.email === me.email ? 'You' : confirmAction(u.active ? 'Remove access' : 'Restore access', async () => { await api(`users/${u.id}`, 'PATCH', { active: !u.active }); await route(true); })]), ''),
    el('details', { class: 'item add' }, el('summary', {}, el('strong', {}, '+ Add a person')), formFor([
      { name: 'email', label: 'Email', type: 'email' }, { name: 'password', label: 'Temporary password (12+ characters)', type: 'password', autocomplete: 'new-password' },
      { name: 'role', label: 'Role', type: 'select', options: [['staff', 'Staff: orders and messages'], ['owner', 'Owner: everything']] },
    ], {}, 'Add person', async (d) => { await api('users', 'POST', d); toast('Added.'); await route(true); }))));
  out.push(block('Recent changes', table(['When', 'Who', 'What', 'Item'], log.map((a) => [when(a.at || a.created_at), a.actor, a.action, `${a.entity} ${a.entity_id}`.trim()]), 'Nothing yet.')));
  return out;
}

// ---------- Shell ----------
const SCREENS = {
  today: ['Today', today], orders: ['Orders', orders], drinks: ['Drinks', drinks, true], mix: ['Fruit mix', mix, true],
  schedule: ['Schedule', schedule, true], feedback: ['Messages', feedback], business: ['Business', business, true], account: ['Account', account],
};
let routeSeq = 0;

async function route(keep = false) {
  if (!me) return;
  const [name, arg] = location.hash.slice(1).split('/');
  let key = SCREENS[name] ? name : 'today';
  if (SCREENS[key][2] && me.role !== 'owner') key = 'today';
  const [title, screen] = SCREENS[key];
  const seq = ++routeSeq;
  for (const a of document.querySelectorAll('.admin-nav a')) { if (a.hash === `#${key}`) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); }
  const main = document.getElementById('screen');
  const open = keep ? [...main.querySelectorAll('details[open][data-key]')].map((d) => d.dataset.key) : [];
  const y = keep ? scrollY : 0;
  if (!keep) main.replaceChildren(el('p', {}, 'Loading…'));
  try {
    const content = await screen(arg);
    if (seq !== routeSeq) return;
    main.replaceChildren(el('h1', { tabindex: -1 }, title), ...content.filter(Boolean));
    for (const k of open) { const d = main.querySelector(`details[data-key="${k}"]`); if (d) d.open = true; }
    scrollTo(0, y);
    document.title = `${title} | Earthy Drinks dashboard`;
  } catch (err) {
    if (me) main.replaceChildren(el('p', { class: 'notice' }, err.message), action('Try again', () => route()));
  }
}

function showShell() {
  app.replaceChildren(
    el('a', { class: 'skip', href: '#screen', onclick: (e) => { e.preventDefault(); document.getElementById('screen').focus(); } }, 'Skip to content'),
    el('header', { class: 'admin-head' },
      el('div', { class: 'wrap header-row' }, el('p', { class: 'brand' }, 'Earthy ', el('em', {}, 'Drinks')),
        el('div', { class: 'row' }, el('a', { href: '/', target: '_blank', rel: 'noopener' }, 'View website'),
          action('Sign out', async () => { await api('logout', 'POST', {}); me = null; showLogin(); }))),
      el('nav', { class: 'wrap admin-nav', 'aria-label': 'Dashboard' }, Object.entries(SCREENS).filter(([, s]) => !s[2] || me.role === 'owner').map(([k, [label]]) => el('a', { href: `#${k}` }, label)))),
    el('main', { id: 'screen', class: 'wrap', tabindex: -1 }));
  route();
}

function showLogin() {
  if (document.getElementById('login')) return;
  const form = formFor([
    { name: 'email', label: 'Email', type: 'email', autocomplete: 'username' },
    { name: 'password', label: 'Password', type: 'password', autocomplete: 'current-password' },
  ], {}, 'Sign in', async (d) => { me = await api('login', 'POST', d); showShell(); });
  app.replaceChildren(el('main', { id: 'login', class: 'login' }, el('h1', {}, 'Owner dashboard'), el('p', { class: 'muted' }, 'Sign in to manage Earthy Drinks.'), form));
}

addEventListener('hashchange', () => route());
api('me').then((user) => { me = user; showShell(); }).catch((err) => { if (err.status !== 401) toast(err.message, true); showLogin(); });
