-- =============================================================================
-- FERQORA Schema Migration 0033: Customer Auth Portal, CRM, Wishlists &
-- Core Commerce Platform Suite Modules (Sales Channels, API Keys, Staff Invites,
-- Collections, Types, Tags, Campaigns, Order Claims/Notes, Transfers,
-- Shipping Profiles, SEA QR Configs) (v32 -> v33)
-- Additive, non-destructive, strictly store-scoped.
-- =============================================================================

BEGIN;

-- 1. Extend customers with auth lockout, verification, metadata & tags
ALTER TABLE customers
    ADD COLUMN IF NOT EXISTS email_verified_at TIMESTAMPTZ NULL,
    ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMPTZ NULL,
    ADD COLUMN IF NOT EXISTS failed_login_attempts INTEGER NOT NULL DEFAULT 0 CHECK (failed_login_attempts >= 0),
    ADD COLUMN IF NOT EXISTS locked_until TIMESTAMPTZ NULL,
    ADD COLUMN IF NOT EXISTS metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(metadata_json) = 'object'),
    ADD COLUMN IF NOT EXISTS tags TEXT[] NOT NULL DEFAULT '{}'::text[];

-- 2. Storefront Customer Sessions (SHA-256 hashed bearer tokens, store-scoped)
CREATE TABLE IF NOT EXISTS customer_sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    customer_id UUID NOT NULL,
    token_sha256 CHAR(64) NOT NULL UNIQUE CHECK (token_sha256 ~ '^[0-9a-f]{64}$'),
    ip_hash TEXT NULL,
    user_agent TEXT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    revoked_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    FOREIGN KEY (store_id, customer_id) REFERENCES customers(store_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_customer_sessions_store_customer
    ON customer_sessions (store_id, customer_id, expires_at DESC)
    WHERE revoked_at IS NULL;

-- 3. Customer Password Resets & Email Verification Tokens (Single-Use SHA-256)
CREATE TABLE IF NOT EXISTS customer_password_resets (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    customer_id UUID NOT NULL,
    token_sha256 CHAR(64) NOT NULL UNIQUE CHECK (token_sha256 ~ '^[0-9a-f]{64}$'),
    expires_at TIMESTAMPTZ NOT NULL,
    used_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    FOREIGN KEY (store_id, customer_id) REFERENCES customers(store_id, id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS customer_email_verifications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    customer_id UUID NOT NULL,
    token_sha256 CHAR(64) NOT NULL UNIQUE CHECK (token_sha256 ~ '^[0-9a-f]{64}$'),
    expires_at TIMESTAMPTZ NOT NULL,
    verified_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    FOREIGN KEY (store_id, customer_id) REFERENCES customers(store_id, id) ON DELETE CASCADE
);

-- 4. Internal Customer Notes & Customer Wishlists
CREATE TABLE IF NOT EXISTS customer_notes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    customer_id UUID NOT NULL,
    author_user_id UUID NULL REFERENCES users(id) ON DELETE SET NULL,
    body TEXT NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 2000),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    FOREIGN KEY (store_id, customer_id) REFERENCES customers(store_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_customer_notes_store_customer
    ON customer_notes (store_id, customer_id, created_at DESC);

CREATE TABLE IF NOT EXISTS customer_wishlists (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    customer_id UUID NOT NULL,
    product_id UUID NOT NULL,
    variant_id UUID NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (store_id, customer_id, product_id),
    FOREIGN KEY (store_id, customer_id) REFERENCES customers(store_id, id) ON DELETE CASCADE,
    FOREIGN KEY (store_id, product_id) REFERENCES products(store_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_customer_wishlists_store_customer
    ON customer_wishlists (store_id, customer_id, created_at DESC);

-- 5. Sales Channels Product & Publishable API Key Scoping
CREATE TABLE IF NOT EXISTS product_sales_channels (
    store_id UUID NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    product_id UUID NOT NULL,
    sales_channel_id UUID NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (store_id, product_id, sales_channel_id),
    FOREIGN KEY (store_id, product_id) REFERENCES products(store_id, id) ON DELETE CASCADE,
    FOREIGN KEY (store_id, sales_channel_id) REFERENCES sales_channels(store_id, id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS api_key_sales_channels (
    store_id UUID NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    api_key_id UUID NOT NULL REFERENCES api_keys(id) ON DELETE CASCADE,
    sales_channel_id UUID NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (store_id, api_key_id, sales_channel_id),
    FOREIGN KEY (store_id, sales_channel_id) REFERENCES sales_channels(store_id, id) ON DELETE CASCADE
);

-- 6. Staff Invites (RBAC Team Management)
CREATE TABLE IF NOT EXISTS staff_invites (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    email TEXT NOT NULL CHECK (email = lower(email) AND position('@' IN email) > 1),
    role_id UUID NOT NULL REFERENCES roles(id) ON DELETE RESTRICT,
    token_sha256 CHAR(64) NOT NULL UNIQUE CHECK (token_sha256 ~ '^[0-9a-f]{64}$'),
    invited_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    accepted_at TIMESTAMPTZ NULL,
    revoked_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_staff_invites_store_email
    ON staff_invites (store_id, email, created_at DESC);

-- 7. Catalog Extensions: Collections, Types, Tags, Category Image, Product Soft-Delete
CREATE TABLE IF NOT EXISTS product_collections (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    handle TEXT NOT NULL CHECK (handle ~ '^[a-z0-9][a-z0-9-]*$'),
    title TEXT NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 200),
    description TEXT NULL,
    image_url TEXT NULL,
    metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(metadata_json) = 'object'),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (store_id, handle),
    UNIQUE (store_id, id)
);

CREATE TABLE IF NOT EXISTS product_types (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    code TEXT NOT NULL CHECK (code ~ '^[a-z0-9_-]{2,64}$'),
    value TEXT NOT NULL CHECK (char_length(btrim(value)) BETWEEN 1 AND 120),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (store_id, code),
    UNIQUE (store_id, id)
);

CREATE TABLE IF NOT EXISTS product_tags (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    value TEXT NOT NULL CHECK (char_length(btrim(value)) BETWEEN 1 AND 80),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (store_id, value),
    UNIQUE (store_id, id)
);

CREATE TABLE IF NOT EXISTS product_tag_links (
    store_id UUID NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    product_id UUID NOT NULL,
    tag_id UUID NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (store_id, product_id, tag_id),
    FOREIGN KEY (store_id, product_id) REFERENCES products(store_id, id) ON DELETE CASCADE,
    FOREIGN KEY (store_id, tag_id) REFERENCES product_tags(store_id, id) ON DELETE CASCADE
);

ALTER TABLE categories
    ADD COLUMN IF NOT EXISTS image_url TEXT NULL;

CREATE TABLE IF NOT EXISTS shipping_profiles (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    code TEXT NOT NULL CHECK (code ~ '^[a-z0-9_-]{2,64}$'),
    name TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 120),
    profile_type TEXT NOT NULL DEFAULT 'default' CHECK (profile_type IN ('default', 'digital', 'fragile', 'cold_chain', 'bulky', 'custom')),
    active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (store_id, code),
    UNIQUE (store_id, id)
);

ALTER TABLE products
    ADD COLUMN IF NOT EXISTS collection_id UUID NULL,
    ADD COLUMN IF NOT EXISTS product_type_id UUID NULL,
    ADD COLUMN IF NOT EXISTS shipping_profile_id UUID NULL,
    ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ NULL;

CREATE INDEX IF NOT EXISTS idx_products_store_collection
    ON products (store_id, collection_id)
    WHERE collection_id IS NOT NULL;

-- 8. Promotion Campaigns & Buy-X-Get-Y Support
CREATE TABLE IF NOT EXISTS promotion_campaigns (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    code TEXT NOT NULL CHECK (code ~ '^[A-Za-z0-9_-]{2,64}$'),
    name TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 160),
    description TEXT NULL,
    budget_type TEXT NOT NULL DEFAULT 'usage' CHECK (budget_type IN ('spend', 'usage')),
    budget_currency CHAR(3) NULL REFERENCES currencies(code),
    budget_limit_minor BIGINT NOT NULL CHECK (budget_limit_minor > 0),
    budget_used_minor BIGINT NOT NULL DEFAULT 0 CHECK (budget_used_minor >= 0),
    starts_at TIMESTAMPTZ NULL,
    ends_at TIMESTAMPTZ NULL,
    active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (store_id, code),
    UNIQUE (store_id, id)
);

ALTER TABLE promotions
    ADD COLUMN IF NOT EXISTS campaign_id UUID NULL,
    ADD COLUMN IF NOT EXISTS buy_quantity INTEGER NULL CHECK (buy_quantity IS NULL OR buy_quantity > 0),
    ADD COLUMN IF NOT EXISTS get_quantity INTEGER NULL CHECK (get_quantity IS NULL OR get_quantity > 0),
    ADD COLUMN IF NOT EXISTS get_discount_bps INTEGER NULL CHECK (get_discount_bps IS NULL OR (get_discount_bps BETWEEN 1 AND 10000));

-- 9. Order Claims, Internal Order Notes & Multi-Location Inventory Transfers
CREATE TABLE IF NOT EXISTS order_claims (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    order_id UUID NOT NULL,
    claim_number TEXT NOT NULL CHECK (char_length(btrim(claim_number)) BETWEEN 3 AND 64),
    claim_type TEXT NOT NULL CHECK (claim_type IN ('refund', 'replace')),
    reason TEXT NOT NULL CHECK (char_length(btrim(reason)) BETWEEN 1 AND 500),
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'approved', 'fulfilled', 'resolved', 'cancelled')),
    items_json JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(items_json) = 'array'),
    refund_amount_minor BIGINT NOT NULL DEFAULT 0 CHECK (refund_amount_minor >= 0),
    currency CHAR(3) NOT NULL REFERENCES currencies(code),
    created_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (store_id, claim_number),
    FOREIGN KEY (store_id, order_id) REFERENCES orders(store_id, id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_order_claims_store_order
    ON order_claims (store_id, order_id, created_at DESC);

CREATE TABLE IF NOT EXISTS order_notes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    order_id UUID NOT NULL,
    author_user_id UUID NULL REFERENCES users(id) ON DELETE SET NULL,
    body TEXT NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 2000),
    is_internal BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    FOREIGN KEY (store_id, order_id) REFERENCES orders(store_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_order_notes_store_order
    ON order_notes (store_id, order_id, created_at DESC);

CREATE TABLE IF NOT EXISTS inventory_transfers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    transfer_number TEXT NOT NULL CHECK (char_length(btrim(transfer_number)) BETWEEN 3 AND 64),
    from_location_id UUID NOT NULL,
    to_location_id UUID NOT NULL,
    variant_id UUID NOT NULL,
    quantity INTEGER NOT NULL CHECK (quantity > 0),
    status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('pending', 'in_transit', 'completed', 'cancelled')),
    note TEXT NOT NULL DEFAULT '',
    created_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
    completed_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (store_id, transfer_number),
    CHECK (from_location_id <> to_location_id),
    FOREIGN KEY (store_id, from_location_id) REFERENCES inventory_locations(store_id, id) ON DELETE RESTRICT,
    FOREIGN KEY (store_id, to_location_id) REFERENCES inventory_locations(store_id, id) ON DELETE RESTRICT,
    FOREIGN KEY (store_id, variant_id) REFERENCES product_variants(store_id, id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_inventory_transfers_store_created
    ON inventory_transfers (store_id, created_at DESC);

-- 10. SEA QR Merchant Proxy Config (PromptPay / PayNow / DuitNow / QRIS)
CREATE TABLE IF NOT EXISTS store_sea_qr_configs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    country_code CHAR(2) NOT NULL CHECK (country_code IN ('TH', 'SG', 'MY', 'ID')),
    rail_code TEXT NOT NULL CHECK (rail_code IN ('promptpay', 'paynow', 'duitnow', 'qris')),
    merchant_proxy_id TEXT NOT NULL CHECK (char_length(btrim(merchant_proxy_id)) BETWEEN 4 AND 64),
    merchant_name TEXT NOT NULL CHECK (char_length(btrim(merchant_name)) BETWEEN 2 AND 120),
    enabled BOOLEAN NOT NULL DEFAULT true,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (store_id, country_code)
);

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ferqora_runtime_role') THEN
        GRANT SELECT, INSERT, UPDATE, DELETE
            ON TABLE customer_sessions, customer_password_resets, customer_email_verifications,
                     customer_notes, customer_wishlists,
                     product_sales_channels, api_key_sales_channels, staff_invites,
                     product_collections, product_types, product_tags, product_tag_links,
                     shipping_profiles, promotion_campaigns,
                     order_claims, order_notes, inventory_transfers, store_sea_qr_configs
            TO ferqora_runtime_role;
    END IF;
END
$$;

-- Exact SHA-256 of "0033_customer_portal_and_commerce_suite_v1"
INSERT INTO schema_version (version, name, checksum_sha256)
VALUES (
    33,
    '0033_customer_portal_and_commerce_suite',
    '48f5231d0c73c14bd62eabcc3c5a9a2d7845ec2044ba6050910fbfc2bab9b4d7'
)
ON CONFLICT (version) DO NOTHING;

COMMIT;
