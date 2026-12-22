BEGIN;

CREATE TABLE IF NOT EXISTS bot_products (
  id BIGSERIAL PRIMARY KEY,
  product_type TEXT NOT NULL CHECK (product_type IN ('anonymous_number','veygram_username','stars')),
  code TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  prices JSONB NOT NULL DEFAULT '{}',
  quantity_total INTEGER,
  quantity_available INTEGER,
  metadata JSONB NOT NULL DEFAULT '{}',
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (quantity_total IS NULL OR quantity_total >= 0),
  CHECK (quantity_available IS NULL OR quantity_available >= 0)
);

CREATE INDEX IF NOT EXISTS idx_bot_products_active
  ON bot_products(product_type, active, id);

CREATE TABLE IF NOT EXISTS bot_purchase_requests (
  id BIGSERIAL PRIMARY KEY,
  user_id TEXT NOT NULL,
  telegram_id TEXT NOT NULL,
  product_code TEXT NOT NULL,
  product_type TEXT NOT NULL,
  product_title TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity BETWEEN 1 AND 100),
  payment_method TEXT NOT NULL CHECK (payment_method IN ('RUB','XTR','TON')),
  unit_price NUMERIC(20,6) NOT NULL CHECK (unit_price > 0),
  total NUMERIC(20,6) NOT NULL CHECK (total > 0),
  status TEXT NOT NULL DEFAULT 'contact_pending'
    CHECK (status IN ('contact_pending','processing','completed','cancelled')),
  seller_username TEXT NOT NULL DEFAULT 'rodass9',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_bot_purchase_requests_user
  ON bot_purchase_requests(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_bot_purchase_requests_status
  ON bot_purchase_requests(status, created_at DESC);

CREATE TABLE IF NOT EXISTS bot_usernames (
  id BIGSERIAL PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  normalized_username TEXT NOT NULL UNIQUE,
  language TEXT NOT NULL CHECK (language IN ('latin','cyrillic')),
  rarity TEXT NOT NULL DEFAULT 'ordinary'
    CHECK (rarity IN ('ordinary','beautiful','rare')),
  owner_user_id TEXT,
  reserved_request_id BIGINT REFERENCES bot_purchase_requests(id),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  purchased_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_bot_usernames_available
  ON bot_usernames(language, rarity, active)
  WHERE owner_user_id IS NULL;

CREATE TABLE IF NOT EXISTS bot_support_rate_limits (
  telegram_id TEXT PRIMARY KEY,
  last_message_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  message_count INTEGER NOT NULL DEFAULT 1
);

-- Exactly 50 unique internal +888 numbers. They are separate from Telegram phone numbers.
INSERT INTO bot_products
  (product_type, code, title, description, prices, quantity_total, quantity_available, metadata, active)
SELECT
  'anonymous_number',
  'anon_' || n::text,
  '+888' || LPAD((10000000 + n)::text, 8, '0'),
  'Внутренний анонимный номер Veygram. Покупка навсегда.',
  '{"RUB":100,"XTR":100,"TON":0.8}'::jsonb,
  1, 1,
  jsonb_build_object('number', '+888' || LPAD((10000000 + n)::text, 8, '0'), 'lifetime', true),
  TRUE
FROM generate_series(1,50) AS n
ON CONFLICT (code) DO NOTHING;

-- Fixed RUB packages agreed for Veygram Stars.
INSERT INTO bot_products
  (product_type, code, title, description, prices, quantity_total, quantity_available, metadata, active)
VALUES
 ('stars','stars_500','500 Stars','Внутренние Veygram Stars.','{"RUB":25}'::jsonb,NULL,NULL,'{"amount":500}'::jsonb,TRUE),
 ('stars','stars_1000','1 000 Stars','Внутренние Veygram Stars.','{"RUB":45}'::jsonb,NULL,NULL,'{"amount":1000}'::jsonb,TRUE),
 ('stars','stars_5000','5 000 Stars','Внутренние Veygram Stars.','{"RUB":180}'::jsonb,NULL,NULL,'{"amount":5000}'::jsonb,TRUE),
 ('stars','stars_10000','10 000 Stars','Внутренние Veygram Stars.','{"RUB":300}'::jsonb,NULL,NULL,'{"amount":10000}'::jsonb,TRUE),
 ('stars','stars_20000','20 000 Stars','Внутренние Veygram Stars.','{"RUB":450}'::jsonb,NULL,NULL,'{"amount":20000}'::jsonb,TRUE),
 ('stars','stars_30000','30 000 Stars','Внутренние Veygram Stars.','{"RUB":550}'::jsonb,NULL,NULL,'{"amount":30000}'::jsonb,TRUE),
 ('stars','stars_40000','40 000 Stars','Внутренние Veygram Stars.','{"RUB":650}'::jsonb,NULL,NULL,'{"amount":40000}'::jsonb,TRUE),
 ('stars','stars_50000','50 000 Stars','Внутренние Veygram Stars.','{"RUB":750}'::jsonb,NULL,NULL,'{"amount":50000}'::jsonb,TRUE)
ON CONFLICT (code) DO NOTHING;

COMMIT;
