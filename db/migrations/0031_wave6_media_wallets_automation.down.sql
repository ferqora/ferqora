-- Rollback FERQORA Wave 6: Direct Media Assets & Wallet Adapters (v31 -> v30)
BEGIN;

DROP TABLE IF EXISTS media_assets CASCADE;

DELETE FROM store_adapter_configs WHERE adapter_kind IN ('momo', 'zalopay');

ALTER TABLE store_adapter_configs
    DROP CONSTRAINT IF EXISTS store_adapter_configs_adapter_kind_check;

ALTER TABLE store_adapter_configs
    ADD CONSTRAINT store_adapter_configs_adapter_kind_check CHECK (
        adapter_kind IN ('vnpay', 'paypal', 'stripe_tax', 'valkey', 'meilisearch', 'typesense')
    );

DELETE FROM schema_version WHERE version = 31;

COMMIT;
