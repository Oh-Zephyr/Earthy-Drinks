// First-run data: ONLY facts supplied by the client. No prices, sizes or stock are invented,
// so nothing is purchasable until the owner adds approved sizes and prices in the dashboard.
import { hashPassword } from './lib/auth.js';

const PRODUCTS = [
  // slug, name, category, description, ingredients, storage, image, accent, enabled, featured
  ['watermelon-juice', 'Watermelon Juice', 'fruit-juice', 'The cool, sweet flavour of watermelon.', 'Watermelon', 'Keep frozen. Shake before you drink.', 'watermelon', '#E96D71', true, true],
  ['pineapple-juice', 'Pineapple Juice', 'fruit-juice', 'Bright pineapple, bottled to enjoy any time of day.', '', '', 'pineapple', '#F3CC57', true, true],
  ['orange-juice', 'Orange Juice', 'fruit-juice', 'A classic orange refreshment.', '', '', '', '#F4A343', true, true],
  ['tigernut-drink', 'Tigernut Drink', 'tigernut', 'A smooth drink made from tigernuts.', '', '', '', '#D5BB91', true, true],
  ['zobo-drink', 'Zobo Drink', 'zobo', 'The deep-red hibiscus favourite.', '', '', '', '#96364D', true, false],
  ['mango-juice', 'Mango Juice', 'seasonal', 'A mango flavour for when the fruit is in.', '', '', 'mango', '#F4A343', false, false],
  ['cucumber-juice', 'Cucumber Juice', 'seasonal', 'A crisp cucumber refreshment.', '', '', '', '#A8CB85', false, false],
];
const FRUITS = [
  ['watermelon', 'Watermelon', '#E96D71', true], ['pineapple', 'Pineapple', '#F3CC57', true], ['orange', 'Orange', '#F4A343', true],
  ['mango', 'Mango', '#F4A343', false], ['cucumber', 'Cucumber', '#A8CB85', false], ['apple', 'Apple', '#E96D71', false],
];

export async function seed(q) {
  const [done] = await q.query("SELECT 1 FROM settings WHERE key = '_seeded'");
  if (!done) {
    for (const [i, p] of PRODUCTS.entries()) {
      await q.query(
        `INSERT INTO products (slug,name,category,description,ingredients,storage,image,accent,enabled,featured,sort)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [...p.slice(0, 6), p[6] ? `/img/${p[6]}` : '', ...p.slice(7), i],
      );
    }
    for (const [i, [slug, name, accent, enabled]] of FRUITS.entries()) {
      await q.query('INSERT INTO fruits (slug,name,image,accent,enabled,sort) VALUES ($1,$2,$3,$4,$5,$6)',
        [slug, name, `/img/fruit/${slug}.svg`, accent, enabled, i]);
    }
    // From the client's voice note: orders open Sunday evening, close Friday 12 noon,
    // prepared Friday/Saturday, collected on Sunday at church.
    await q.query(
      `INSERT INTO fulfilment_options (method,label,weekday,time_window,opens_days_before,opens_time,cutoff_days_before,cutoff_time)
       VALUES ('pickup','Sunday collection at church',0,'',7,'18:00',2,'12:00')`,
    );
    await q.query("INSERT INTO settings (key,value) VALUES ('_seeded','true')");
  }
}

/** Creates the first owner account from ADMIN_EMAIL / ADMIN_PASSWORD, only while there are no users. */
export async function bootstrapOwner(q) {
  const { ADMIN_EMAIL, ADMIN_PASSWORD } = process.env;
  if (ADMIN_EMAIL && ADMIN_PASSWORD) {
    const [{ n }] = await q.query('SELECT count(*)::int AS n FROM users');
    if (n === 0) {
      if (ADMIN_PASSWORD.length < 12) throw new Error('ADMIN_PASSWORD must be at least 12 characters.');
      await q.query("INSERT INTO users (email,password_hash,role) VALUES ($1,$2,'owner')",
        [ADMIN_EMAIL.trim().toLowerCase(), await hashPassword(ADMIN_PASSWORD)]);
    }
  }
}
