BEGIN;

-- Купленные активы пользователей:
-- Veygram Username, +888 номера, декорации профиля.
CREATE TABLE IF NOT EXISTS shop_user_assets (
    id BIGSERIAL PRIMARY KEY,
    user_id TEXT NOT NULL,
    asset_type TEXT NOT NULL,
    asset_code TEXT NOT NULL,
    title TEXT NOT NULL DEFAULT '',
    metadata JSONB NOT NULL DEFAULT '{}',
    source_order_id UUID NOT NULL REFERENCES orders(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (source_order_id, asset_type, asset_code)
);

CREATE INDEX IF NOT EXISTS idx_shop_user_assets_user
    ON shop_user_assets(user_id, asset_type, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_shop_user_assets_code
    ON shop_user_assets(asset_type, asset_code);

-- Идемпотентный журнал начисления Stars.
-- Один заказ может создать только одну запись начисления.
CREATE TABLE IF NOT EXISTS shop_star_credits (
    id BIGSERIAL PRIMARY KEY,
    user_id TEXT NOT NULL,
    order_id UUID NOT NULL UNIQUE REFERENCES orders(id),
    amount BIGINT NOT NULL CHECK (amount > 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_shop_star_credits_user
    ON shop_star_credits(user_id, created_at DESC);

COMMIT;
