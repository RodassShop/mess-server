BEGIN;

CREATE TABLE IF NOT EXISTS bot_manual_issue_audit (
  id BIGSERIAL PRIMARY KEY,
  admin_telegram_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  order_id UUID NOT NULL UNIQUE REFERENCES orders(id),
  item_type TEXT NOT NULL,
  item_code TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_bot_manual_issue_user
  ON bot_manual_issue_audit(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS bot_admin_audit (
  id BIGSERIAL PRIMARY KEY,
  admin_telegram_id TEXT NOT NULL,
  action TEXT NOT NULL,
  target_type TEXT,
  target_id TEXT,
  details JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_bot_admin_audit_created
  ON bot_admin_audit(created_at DESC);

CREATE INDEX IF NOT EXISTS idx_support_open
  ON support_tickets(status, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_catalog_active
  ON catalog_items(active, id DESC);

COMMIT;
