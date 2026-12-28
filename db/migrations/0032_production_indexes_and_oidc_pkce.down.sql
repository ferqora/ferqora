-- Rollback FERQORA Migration 0032: Production FK/Worker Indexes, OIDC PKCE & SIEM Cursor (v32 -> v31)
BEGIN;

ALTER TABLE siem_sink_configs
    DROP COLUMN IF EXISTS last_delivery_error,
    DROP COLUMN IF EXISTS last_delivered_at;

DROP TABLE IF EXISTS enterprise_sso_auth_states CASCADE;

DROP INDEX IF EXISTS idx_admin_ui_widgets_store_slot_enabled;
DROP INDEX IF EXISTS idx_marketplace_synced_orders_store_internal;
DROP INDEX IF EXISTS idx_marketplace_sku_mappings_store_variant;
DROP INDEX IF EXISTS idx_workflow_run_steps_store_run_order;
DROP INDEX IF EXISTS idx_workflow_runs_store_started;
DROP INDEX IF EXISTS idx_workflow_runs_store_name_idempotency;
DROP INDEX IF EXISTS idx_shipping_carrier_shipments_store_order;
DROP INDEX IF EXISTS idx_order_exchanges_store_order;
DROP INDEX IF EXISTS idx_order_edits_store_order_created;
DROP INDEX IF EXISTS idx_draft_order_lines_store_draft;
DROP INDEX IF EXISTS idx_draft_orders_payment_link_token;
DROP INDEX IF EXISTS idx_draft_orders_store_status_created;
DROP INDEX IF EXISTS idx_scim_directory_users_linked_user;
DROP INDEX IF EXISTS idx_einvoice_submissions_store_order;
DROP INDEX IF EXISTS idx_pos_offline_tx_store_order;
DROP INDEX IF EXISTS idx_pos_offline_tx_store_shift;
DROP INDEX IF EXISTS idx_pos_shifts_store_register_status;
DROP INDEX IF EXISTS idx_pos_registers_store_location;
DROP INDEX IF EXISTS idx_wasm_policy_executions_store_hook_time;
DROP INDEX IF EXISTS idx_product_bundle_components_store_variant;
DROP INDEX IF EXISTS idx_product_bundles_store_parent_product;
DROP INDEX IF EXISTS idx_b2b_quote_lines_store_variant;
DROP INDEX IF EXISTS idx_b2b_quote_lines_store_quote;
DROP INDEX IF EXISTS idx_b2b_quotes_store_org;
DROP INDEX IF EXISTS idx_b2b_org_members_store_customer;

DROP INDEX IF EXISTS idx_cart_adjustments_store_cart;
DROP INDEX IF EXISTS idx_customer_addresses_store_customer;
DROP INDEX IF EXISTS idx_product_categories_store_category_product;
DROP INDEX IF EXISTS idx_product_media_store_product_pos;
DROP INDEX IF EXISTS idx_shipments_store_fulfillment;
DROP INDEX IF EXISTS idx_order_adjustments_store_order;
DROP INDEX IF EXISTS idx_order_status_events_store_order;
DROP INDEX IF EXISTS idx_order_discounts_store_order;
DROP INDEX IF EXISTS idx_order_shipping_lines_store_order;
DROP INDEX IF EXISTS idx_order_tax_lines_store_order;
DROP INDEX IF EXISTS idx_payment_refunds_store_order;
DROP INDEX IF EXISTS idx_payment_transactions_store_intent;
DROP INDEX IF EXISTS idx_payment_intents_store_order;
DROP INDEX IF EXISTS idx_checkout_sessions_store_cart;

DROP INDEX IF EXISTS idx_jobs_marketplace_sync_due;
DROP INDEX IF EXISTS idx_zalo_zns_deliveries_store_order;
DROP INDEX IF EXISTS idx_zalo_zns_deliveries_queued;
DROP INDEX IF EXISTS idx_vietqr_intents_store_order;
DROP INDEX IF EXISTS idx_vietqr_intents_pending_expiry;

DELETE FROM schema_version WHERE version = 32;

COMMIT;
