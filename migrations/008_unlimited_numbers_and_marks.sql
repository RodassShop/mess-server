BEGIN;

ALTER TABLE bot_products
  DROP CONSTRAINT IF EXISTS bot_products_product_type_check;

ALTER TABLE bot_products
  ADD CONSTRAINT bot_products_product_type_check
  CHECK (product_type IN ('anonymous_number','veygram_username','stars','profile_decoration'));

-- +888 supply is unlimited. Existing rows remain as product templates, not a
-- customer-visible numbered catalogue.
UPDATE bot_products
SET quantity_total = NULL,
    quantity_available = NULL,
    updated_at = NOW()
WHERE product_type = 'anonymous_number';

COMMIT;
