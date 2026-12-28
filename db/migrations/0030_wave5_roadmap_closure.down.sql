-- Rollback FERQORA Wave 5: Roadmap Closure (v30 -> v29)
BEGIN;

DROP TABLE IF EXISTS admin_ui_widgets CASCADE;

ALTER TABLE einvoice_submissions
    DROP COLUMN IF EXISTS transmitted_at,
    DROP COLUMN IF EXISTS provider_receipt_id,
    DROP COLUMN IF EXISTS provider_name,
    DROP COLUMN IF EXISTS taxpayer_type;

DROP TABLE IF EXISTS vn_einvoice_provider_configs CASCADE;
DROP TABLE IF EXISTS marketplace_synced_orders CASCADE;
DROP TABLE IF EXISTS marketplace_sku_mappings CASCADE;
DROP TABLE IF EXISTS marketplace_channel_connections CASCADE;

DELETE FROM schema_version WHERE version = 30;

COMMIT;
