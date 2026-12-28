-- FERQORA Wave 5: Roadmap Closure — Marketplace 2-Way Sync (Shopee/TikTok/Lazada),
-- VN E-Invoice Live Provider Connectors (MISA/Viettel/VNPT), & Admin Declarative UI Widgets.
-- Additive, non-destructive, strictly store-scoped, zero unsafe/PII leakage.

BEGIN;

-- 1. Marketplace Channel Connections (Shopee / TikTok Shop / Lazada)
CREATE TABLE IF NOT EXISTS marketplace_channel_connections (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    channel TEXT NOT NULL CHECK (channel IN ('shopee', 'tiktok_shop', 'lazada')),
    shop_id TEXT NOT NULL CHECK (char_length(btrim(shop_id)) BETWEEN 1 AND 128),
    partner_id TEXT NOT NULL CHECK (char_length(btrim(partner_id)) BETWEEN 1 AND 128),
    api_base_url TEXT NOT NULL CHECK (api_base_url ~ '^https?://'),
    secret_ciphertext BYTEA NOT NULL,
    secret_hint TEXT NOT NULL CHECK (char_length(secret_hint) <= 32),
    access_token_ciphertext BYTEA NULL,
    enabled BOOLEAN NOT NULL DEFAULT true,
    last_synced_at TIMESTAMPTZ NULL,
    updated_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (store_id, channel)
);

-- 2. Marketplace SKU <-> Internal Variant Mappings (2-way stock sync)
CREATE TABLE IF NOT EXISTS marketplace_sku_mappings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    channel TEXT NOT NULL CHECK (channel IN ('shopee', 'tiktok_shop', 'lazada')),
    variant_id UUID NOT NULL,
    external_item_id TEXT NOT NULL CHECK (char_length(btrim(external_item_id)) BETWEEN 1 AND 128),
    external_sku TEXT NOT NULL CHECK (char_length(btrim(external_sku)) BETWEEN 1 AND 128),
    sync_inventory BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (store_id, channel, external_sku),
    FOREIGN KEY (store_id, variant_id) REFERENCES product_variants(store_id, id) ON DELETE CASCADE
);

-- 3. Marketplace Synced Orders (idempotent order ingestion dedup)
CREATE TABLE IF NOT EXISTS marketplace_synced_orders (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    channel TEXT NOT NULL CHECK (channel IN ('shopee', 'tiktok_shop', 'lazada')),
    external_order_id TEXT NOT NULL CHECK (char_length(btrim(external_order_id)) BETWEEN 1 AND 128),
    internal_order_id UUID NOT NULL,
    external_status TEXT NOT NULL DEFAULT 'placed',
    synced_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (store_id, channel, external_order_id),
    FOREIGN KEY (store_id, internal_order_id) REFERENCES orders(store_id, id) ON DELETE RESTRICT
);

-- 4. VN E-Invoice Live Provider Configurations (MISA meInvoice / Viettel S-Invoice / VNPT Invoice)
CREATE TABLE IF NOT EXISTS vn_einvoice_provider_configs (
    store_id UUID PRIMARY KEY REFERENCES stores(id) ON DELETE CASCADE,
    provider TEXT NOT NULL CHECK (provider IN ('misa_meinvoice', 'viettel_sinvoice', 'vnpt_invoice')),
    taxpayer_type TEXT NOT NULL DEFAULT 'enterprise_vat' CHECK (taxpayer_type IN ('enterprise_vat', 'household_business')),
    tax_code TEXT NOT NULL CHECK (char_length(btrim(tax_code)) BETWEEN 4 AND 32),
    invoice_series TEXT NOT NULL DEFAULT '1C25TAA' CHECK (char_length(btrim(invoice_series)) BETWEEN 2 AND 32),
    api_base_url TEXT NOT NULL CHECK (api_base_url ~ '^https?://'),
    credentials_ciphertext BYTEA NOT NULL,
    credentials_hint TEXT NOT NULL CHECK (char_length(credentials_hint) <= 32),
    enabled BOOLEAN NOT NULL DEFAULT true,
    updated_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Extend einvoice_submissions with live transmission tracking & taxpayer_type
ALTER TABLE einvoice_submissions
    ADD COLUMN IF NOT EXISTS taxpayer_type TEXT NOT NULL DEFAULT 'enterprise_vat'
        CHECK (taxpayer_type IN ('enterprise_vat', 'household_business')),
    ADD COLUMN IF NOT EXISTS provider_name TEXT NULL,
    ADD COLUMN IF NOT EXISTS provider_receipt_id TEXT NULL,
    ADD COLUMN IF NOT EXISTS transmitted_at TIMESTAMPTZ NULL;

-- 5. Admin Declarative UI Extension Widgets (Safe UI Slots)
CREATE TABLE IF NOT EXISTS admin_ui_widgets (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    slot TEXT NOT NULL CHECK (slot IN ('order_detail_actions', 'dashboard_banner', 'product_detail_panel')),
    widget_key TEXT NOT NULL CHECK (widget_key ~ '^[a-z0-9][a-z0-9_-]{1,63}$'),
    title_en TEXT NOT NULL CHECK (char_length(btrim(title_en)) BETWEEN 1 AND 120),
    title_vi TEXT NOT NULL CHECK (char_length(btrim(title_vi)) BETWEEN 1 AND 120),
    description_en TEXT NOT NULL DEFAULT '',
    description_vi TEXT NOT NULL DEFAULT '',
    action_type TEXT NOT NULL CHECK (action_type IN ('http_post', 'link', 'print_label')),
    action_target TEXT NOT NULL CHECK (char_length(btrim(action_target)) BETWEEN 1 AND 512),
    schema_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    enabled BOOLEAN NOT NULL DEFAULT true,
    created_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (store_id, widget_key)
);

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ferqora_runtime_role') THEN
        GRANT SELECT, INSERT, UPDATE, DELETE
            ON TABLE marketplace_channel_connections, marketplace_sku_mappings,
                     marketplace_synced_orders, vn_einvoice_provider_configs, admin_ui_widgets
            TO ferqora_runtime_role;
    END IF;
END
$$;

-- Exact SHA-256 of "0030_wave5_roadmap_closure_v1"
INSERT INTO schema_version (version, name, checksum_sha256)
VALUES (
    30,
    '0030_wave5_roadmap_closure',
    'b8ede403ab2ab75f93facafb443256d3e0c345bb9850378552c515a6ca4c60c5'
)
ON CONFLICT (version) DO NOTHING;

COMMIT;
