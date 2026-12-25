-- Keep generated and manually added anonymous numbers globally unique.
-- The bot checks availability in application code too; this index closes concurrent insert races.
CREATE UNIQUE INDEX IF NOT EXISTS uq_bot_products_anonymous_number_title
ON bot_products (title)
WHERE product_type = 'anonymous_number';
