ALTER TABLE orders
ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ;

ALTER TABLE orders
ADD COLUMN IF NOT EXISTS reservation_released BOOLEAN NOT NULL DEFAULT FALSE;

CREATE INDEX IF NOT EXISTS idx_orders_expiration
ON orders(status, expires_at)
WHERE status = 'pending';
