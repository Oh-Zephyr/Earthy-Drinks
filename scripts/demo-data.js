// SAMPLE values for local demos and automated tests only. Not the client's prices.
import { hashPassword } from '../src/lib/auth.js';

export async function loadDemoData(db, password) {
  await db.query(
    `INSERT INTO users (email,password_hash,role) VALUES ('demo@example.com',$1,'owner')
     ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash`, [await hashPassword(password)]);
  const [{ n }] = await db.query('SELECT count(*)::int AS n FROM variants');
  if (n) return;
  const products = await db.query('SELECT id, slug FROM products ORDER BY sort');
  const id = (slug) => products.find((p) => p.slug === slug).id;
  const add = (slug, size, price, stock) => db.query('INSERT INTO variants (product_id,size_label,price_kobo,stock,low_stock_threshold) VALUES ($1,$2,$3,$4,3)', [id(slug), size, price, stock]);
  await add('watermelon-juice', 'Sample small', 100000, 40);
  await add('watermelon-juice', 'Sample large', 180000, 20);
  await add('pineapple-juice', 'Sample small', 100000, 30);
  await add('orange-juice', 'Sample small', 120000, 0);
  await add('tigernut-drink', 'Sample small', 150000, 25);
  await db.query("INSERT INTO mix_sizes (size_label,price_kobo,sort) VALUES ('Sample small',150000,1), ('Sample large',250000,2)");
}
