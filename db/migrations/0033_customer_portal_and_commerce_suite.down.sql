-- Rollback FERQORA Migration 0033: Customer Auth Portal & Core Commerce Suite (v33 -> v32)
BEGIN;

DROP TABLE IF EXISTS store_sea_qr_configs CASCADE;
DROP TABLE IF EXISTS inventory_transfers CASCADE;
DROP TABLE IF EXISTS order_notes CASCADE;
DROP TABLE IF EXISTS order_claims CASCADE;

ALTER TABLE promotions
    DROP COLUMN IF EXISTS get_discount_bps,
    DROP COLUMN IF EXISTS get_quantity,
    DROP COLUMN IF EXISTS buy_quantity,
    DROP COLUMN IF EXISTS campaign_id;

DROP TABLE IF EXISTS promotion_campaigns CASCADE;

DROP INDEX IF EXISTS idx_products_store_collection;
ALTER TABLE products
    DROP COLUMN IF EXISTS deleted_at,
    DROP COLUMN IF EXISTS shipping_profile_id,
    DROP COLUMN IF EXISTS product_type_id,
    DROP COLUMN IF EXISTS collection_id;

DROP TABLE IF EXISTS shipping_profiles CASCADE;

ALTER TABLE categories
    DROP COLUMN IF EXISTS image_url;

DROP TABLE IF EXISTS product_tag_links CASCADE;
DROP TABLE IF EXISTS product_tags CASCADE;
DROP TABLE IF EXISTS product_types CASCADE;
DROP TABLE IF EXISTS product_collections CASCADE;
DROP TABLE IF EXISTS staff_invites CASCADE;
DROP TABLE IF EXISTS api_key_sales_channels CASCADE;
DROP TABLE IF EXISTS product_sales_channels CASCADE;
DROP TABLE IF EXISTS customer_wishlists CASCADE;
DROP TABLE IF EXISTS customer_notes CASCADE;
DROP TABLE IF EXISTS customer_email_verifications CASCADE;
DROP TABLE IF EXISTS customer_password_resets CASCADE;
DROP TABLE IF EXISTS customer_sessions CASCADE;

ALTER TABLE customers
    DROP COLUMN IF EXISTS tags,
    DROP COLUMN IF EXISTS metadata_json,
    DROP COLUMN IF EXISTS locked_until,
    DROP COLUMN IF EXISTS failed_login_attempts,
    DROP COLUMN IF EXISTS last_login_at,
    DROP COLUMN IF EXISTS email_verified_at;

DELETE FROM schema_version WHERE version = 33;

COMMIT;
