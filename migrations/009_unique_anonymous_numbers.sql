-- Keep generated and manually added anonymous numbers globally unique.
-- This runs after migration 006 creates bot_products.
CREATE UNIQUE INDEX IF NOT EXISTS uq_bot_products_anonymous_number_title
ON bot_products (title)
WHERE product_type = 'anonymous_number';
