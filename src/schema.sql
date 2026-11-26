CREATE TABLE IF NOT EXISTS settings (key text PRIMARY KEY, value jsonb NOT NULL);

CREATE TABLE IF NOT EXISTS products (
  id serial PRIMARY KEY, slug text UNIQUE NOT NULL, name text NOT NULL,
  category text NOT NULL CHECK (category IN ('fruit-juice','tigernut','zobo','seasonal')),
  description text NOT NULL DEFAULT '', ingredients text NOT NULL DEFAULT '', allergens text NOT NULL DEFAULT '',
  storage text NOT NULL DEFAULT '', image text NOT NULL DEFAULT '', accent text NOT NULL DEFAULT '#B9D879',
  enabled boolean NOT NULL DEFAULT false, featured boolean NOT NULL DEFAULT false, sort int NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS variants (
  id serial PRIMARY KEY, product_id int NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  size_label text NOT NULL, price_kobo bigint NOT NULL CHECK (price_kobo > 0),
  stock int CHECK (stock >= 0), low_stock_threshold int, enabled boolean NOT NULL DEFAULT true, sort int NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS fruits (
  id serial PRIMARY KEY, slug text UNIQUE NOT NULL, name text NOT NULL, image text NOT NULL DEFAULT '',
  accent text NOT NULL DEFAULT '#B9D879', surcharge_kobo bigint NOT NULL DEFAULT 0 CHECK (surcharge_kobo >= 0),
  stock int CHECK (stock >= 0), enabled boolean NOT NULL DEFAULT false, sort int NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS mix_sizes (
  id serial PRIMARY KEY, size_label text NOT NULL, price_kobo bigint NOT NULL CHECK (price_kobo > 0),
  enabled boolean NOT NULL DEFAULT true, sort int NOT NULL DEFAULT 0
);
-- A weekly collection or delivery run: when it happens and when ordering opens and closes.
CREATE TABLE IF NOT EXISTS fulfilment_options (
  id serial PRIMARY KEY, method text NOT NULL CHECK (method IN ('pickup','delivery')), label text NOT NULL,
  weekday int NOT NULL CHECK (weekday BETWEEN 0 AND 6), time_window text NOT NULL DEFAULT '',
  opens_days_before int CHECK (opens_days_before BETWEEN 0 AND 60), opens_time text NOT NULL DEFAULT '00:00',
  cutoff_days_before int NOT NULL CHECK (cutoff_days_before BETWEEN 0 AND 30), cutoff_time text NOT NULL,
  capacity_bottles int CHECK (capacity_bottles >= 0), enabled boolean NOT NULL DEFAULT true
);
CREATE TABLE IF NOT EXISTS blackouts (id serial PRIMARY KEY, day date UNIQUE NOT NULL, note text NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS zones (
  id serial PRIMARY KEY, name text NOT NULL, fee_kobo bigint NOT NULL CHECK (fee_kobo >= 0), enabled boolean NOT NULL DEFAULT true
);

CREATE TABLE IF NOT EXISTS orders (
  id serial PRIMARY KEY, reference text UNIQUE NOT NULL, token_hash text NOT NULL,
  payment_status text NOT NULL DEFAULT 'awaiting' CHECK (payment_status IN ('awaiting','paid','refunded')),
  fulfilment_status text NOT NULL DEFAULT 'not_started'
    CHECK (fulfilment_status IN ('not_started','preparing','ready','out_for_delivery','completed','cancelled')),
  stock_committed boolean NOT NULL DEFAULT false,
  needs_review boolean NOT NULL DEFAULT false, review_reason text NOT NULL DEFAULT '',
  customer_name text NOT NULL, phone text NOT NULL, email text NOT NULL, address text NOT NULL DEFAULT '', notes text NOT NULL DEFAULT '',
  method text NOT NULL, option_id int NOT NULL, option_label text NOT NULL, time_window text NOT NULL DEFAULT '',
  fulfil_date date NOT NULL, zone_name text NOT NULL DEFAULT '',
  subtotal_kobo bigint NOT NULL, delivery_fee_kobo bigint NOT NULL, total_kobo bigint NOT NULL, currency text NOT NULL DEFAULT 'NGN',
  hold_expires_at timestamptz NOT NULL, paid_at timestamptz,
  idempotency_key text UNIQUE NOT NULL, request_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS orders_slot ON orders (option_id, fulfil_date);
CREATE TABLE IF NOT EXISTS order_items (
  id serial PRIMARY KEY, order_id int NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('product','mix')), variant_id int, mix_size_id int, fruit_ids int[] NOT NULL DEFAULT '{}',
  name text NOT NULL, size_label text NOT NULL, fruit_names text NOT NULL DEFAULT '',
  unit_price_kobo bigint NOT NULL, quantity int NOT NULL CHECK (quantity > 0), line_total_kobo bigint NOT NULL
);
CREATE TABLE IF NOT EXISTS payments (
  id serial PRIMARY KEY, order_id int NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  provider text NOT NULL, reference text UNIQUE NOT NULL, amount_kobo bigint NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','success','failed','mismatch','duplicate')),
  checkout_url text NOT NULL DEFAULT '', verified_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS feedback (
  id serial PRIMARY KEY, category text NOT NULL, message text NOT NULL, name text NOT NULL DEFAULT '', contact text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new','read','done')), created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS users (
  id serial PRIMARY KEY, email text UNIQUE NOT NULL, password_hash text NOT NULL,
  role text NOT NULL CHECK (role IN ('owner','staff')), active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash text PRIMARY KEY, user_id int NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS audit_log (
  id serial PRIMARY KEY, actor text NOT NULL, action text NOT NULL, entity text NOT NULL DEFAULT '', entity_id text NOT NULL DEFAULT '',
  details jsonb NOT NULL DEFAULT '{}', at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS notifications (
  id serial PRIMARY KEY, dedupe_key text UNIQUE NOT NULL, recipient text NOT NULL, subject text NOT NULL, body text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sending','sent','failed')),
  attempts int NOT NULL DEFAULT 0, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS media (id serial PRIMARY KEY, mime text NOT NULL, data text NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS rate_limits (key text PRIMARY KEY, window_start timestamptz NOT NULL, count int NOT NULL);
CREATE TABLE IF NOT EXISTS events (
  id serial PRIMARY KEY, name text NOT NULL, props jsonb NOT NULL DEFAULT '{}', device text NOT NULL DEFAULT '',
  dedupe_key text UNIQUE, at timestamptz NOT NULL DEFAULT now()
);

-- Hosted Postgres (e.g. Supabase) exposes public tables through its REST API unless
-- row level security is on. No policies are defined: only this server's owner role can read them.
DO $$ DECLARE t text; BEGIN
  FOR t IN SELECT unnest(ARRAY['settings','products','variants','fruits','mix_sizes','fulfilment_options','blackouts','zones',
    'orders','order_items','payments','feedback','users','sessions','audit_log','notifications','media','rate_limits','events']) LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
  END LOOP;
END $$;
