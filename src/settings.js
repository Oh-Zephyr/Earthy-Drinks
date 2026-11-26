// Every editable business detail, with its default. Blank means "not confirmed yet":
// the public site hides blank values instead of inventing them.
export const DEFAULTS = {
  business_name: 'Earthy Drinks',
  phone_primary: '08104076693',
  phone_secondary: '09012704049',
  whatsapp: '2349012704049',
  contact_email: '',
  owner_email: '',
  address: '',
  pickup_location: '',
  opening_hours: '',
  instagram_url: '',
  tiktok_url: '',
  facebook_url: '',
  announcement: '',
  ordering_open: true,
  mix_enabled: true,
  mix_min: 2,
  mix_max: 3,
  max_qty_per_line: 50,
  schedule_confirmed: false,
  hold_minutes: 30,
  policy_privacy: '',
  policy_terms: '',
  policy_refunds: '',
  policy_delivery: '',
  faqs: [
    { q: 'Which drinks do you make?', a: 'Watermelon, pineapple and orange juice, tigernut drink, zobo, and fruit mixes you put together yourself. The shop shows what can be ordered right now.' },
    { q: 'Can I choose my own fruits?', a: 'Yes. Pick from the fruits currently marked available. The mix builder shows how many fruits one blend can take.' },
    { q: 'When will my drinks be ready?', a: 'Checkout lists the collection and delivery dates that are open, with the time ordering closes for each one.' },
    { q: 'Is my order confirmed once I place it?', a: 'Only once Earthy Drinks has received and checked your payment. A message on its own is not a confirmed order.' },
  ],
};

export async function getSettings(q) {
  const rows = await q.query('SELECT key, value FROM settings');
  const out = structuredClone(DEFAULTS);
  for (const r of rows) if (r.key in DEFAULTS) out[r.key] = r.value;
  return out;
}

export async function saveSetting(q, key, value) {
  await q.query(
    'INSERT INTO settings (key, value) VALUES ($1, $2::jsonb) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value',
    [key, JSON.stringify(value)],
  );
}
