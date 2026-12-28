-- FERQORA Wave 6: Direct Media Assets Upload, MoMo/ZaloPay Wallet Adapters & Worker Automation
-- Additive, non-destructive, strictly store-scoped, zero unsafe/PII leakage.

BEGIN;

-- 1. Extend store_adapter_configs to support Vietnam e-wallets (momo, zalopay)
ALTER TABLE store_adapter_configs
    DROP CONSTRAINT IF EXISTS store_adapter_configs_adapter_kind_check;

ALTER TABLE store_adapter_configs
    ADD CONSTRAINT store_adapter_configs_adapter_kind_check CHECK (
        adapter_kind IN ('vnpay', 'paypal', 'stripe_tax', 'valkey', 'meilisearch', 'typesense', 'momo', 'zalopay')
    );

-- 2. Direct Merchant Media Assets (local disk / S3 / R2 backed with SHA-256 integrity)
CREATE TABLE IF NOT EXISTS media_assets (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    filename TEXT NOT NULL CHECK (char_length(btrim(filename)) BETWEEN 1 AND 255),
    mime_type TEXT NOT NULL CHECK (mime_type IN ('image/png', 'image/jpeg', 'image/webp', 'image/gif')),
    size_bytes BIGINT NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 10485760),
    sha256 CHAR(64) NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
    storage_key TEXT NOT NULL CHECK (char_length(btrim(storage_key)) BETWEEN 3 AND 255),
    public_url TEXT NOT NULL CHECK (char_length(btrim(public_url)) BETWEEN 1 AND 1024),
    uploaded_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (store_id, storage_key)
);
CREATE INDEX IF NOT EXISTS idx_media_assets_store_created ON media_assets(store_id, created_at DESC);

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ferqora_runtime_role') THEN
        GRANT SELECT, INSERT, UPDATE, DELETE
            ON TABLE media_assets
            TO ferqora_runtime_role;
    END IF;
END
$$;

-- Exact SHA-256 of "0031_wave6_media_wallets_automation_v1"
INSERT INTO schema_version (version, name, checksum_sha256)
VALUES (
    31,
    '0031_wave6_media_wallets_automation',
    '36931bc7d4836266c2c76c043f197900374887260ed0ed68bcf024713dc5e1dc'
)
ON CONFLICT (version) DO NOTHING;

COMMIT;
