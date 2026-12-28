-- =============================================================================
-- FERQORA Schema Migration 0032: Production FK/Worker Indexes, Durable OIDC PKCE
-- States & SIEM Incremental Cursor (v31 -> v32)
-- Additive, non-destructive, strictly store-scoped.
-- =============================================================================

BEGIN;

-- 1. Hot Worker Polling Partial Indexes
CREATE INDEX IF NOT EXISTS idx_vietqr_intents_pending_expiry
    ON vietqr_payment_intents (expires_at ASC)
    WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_vietqr_intents_store_order
    ON vietqr_payment_intents (store_id, order_id);

CREATE INDEX IF NOT EXISTS idx_zalo_zns_deliveries_queued
    ON zalo_zns_deliveries (created_at ASC)
    WHERE status = 'queued';
CREATE INDEX IF NOT EXISTS idx_zalo_zns_deliveries_store_order
    ON zalo_zns_deliveries (store_id, order_id);

CREATE INDEX IF NOT EXISTS idx_jobs_marketplace_sync_due
    ON jobs (run_at ASC)
    WHERE queue_name = 'marketplace_sync' AND status = 'queued';

-- 2. Core 0001 Foreign-Key & Order Detail Read Indexes
CREATE INDEX IF NOT EXISTS idx_checkout_sessions_store_cart
    ON checkout_sessions (store_id, cart_id);
CREATE INDEX IF NOT EXISTS idx_payment_intents_store_order
    ON payment_intents (store_id, order_id);
CREATE INDEX IF NOT EXISTS idx_payment_transactions_store_intent
    ON payment_transactions (store_id, payment_intent_id);
CREATE INDEX IF NOT EXISTS idx_payment_refunds_store_order
    ON payment_refunds (store_id, order_id);
CREATE INDEX IF NOT EXISTS idx_order_tax_lines_store_order
    ON order_tax_lines (store_id, order_id);
CREATE INDEX IF NOT EXISTS idx_order_shipping_lines_store_order
    ON order_shipping_lines (store_id, order_id);
CREATE INDEX IF NOT EXISTS idx_order_discounts_store_order
    ON order_discounts (store_id, order_id);
CREATE INDEX IF NOT EXISTS idx_order_status_events_store_order
    ON order_status_events (store_id, order_id);
CREATE INDEX IF NOT EXISTS idx_order_adjustments_store_order
    ON order_adjustments (store_id, order_id);
CREATE INDEX IF NOT EXISTS idx_shipments_store_fulfillment
    ON shipments (store_id, fulfillment_id);
CREATE INDEX IF NOT EXISTS idx_product_media_store_product_pos
    ON product_media (store_id, product_id, position);
CREATE INDEX IF NOT EXISTS idx_product_categories_store_category_product
    ON product_categories (store_id, category_id, product_id);
CREATE INDEX IF NOT EXISTS idx_customer_addresses_store_customer
    ON customer_addresses (store_id, customer_id);
CREATE INDEX IF NOT EXISTS idx_cart_adjustments_store_cart
    ON cart_adjustments (store_id, cart_id);

-- 3. Wave 3-5 (0024..0030) Foreign-Key & Operational Query Indexes
CREATE INDEX IF NOT EXISTS idx_b2b_org_members_store_customer
    ON b2b_organization_members (store_id, customer_id);
CREATE INDEX IF NOT EXISTS idx_b2b_quotes_store_org
    ON b2b_quotes (store_id, organization_id);
CREATE INDEX IF NOT EXISTS idx_b2b_quote_lines_store_quote
    ON b2b_quote_lines (store_id, quote_id);
CREATE INDEX IF NOT EXISTS idx_b2b_quote_lines_store_variant
    ON b2b_quote_lines (store_id, variant_id);

CREATE INDEX IF NOT EXISTS idx_product_bundles_store_parent_product
    ON product_bundles (store_id, parent_product_id);
CREATE INDEX IF NOT EXISTS idx_product_bundle_components_store_variant
    ON product_bundle_components (store_id, component_variant_id);

CREATE INDEX IF NOT EXISTS idx_wasm_policy_executions_store_hook_time
    ON wasm_policy_executions (store_id, hook_id, executed_at DESC);

CREATE INDEX IF NOT EXISTS idx_pos_registers_store_location
    ON pos_registers (store_id, location_id);
CREATE INDEX IF NOT EXISTS idx_pos_shifts_store_register_status
    ON pos_shifts (store_id, register_id, status);
CREATE INDEX IF NOT EXISTS idx_pos_offline_tx_store_shift
    ON pos_offline_transactions (store_id, shift_id);
CREATE INDEX IF NOT EXISTS idx_pos_offline_tx_store_order
    ON pos_offline_transactions (store_id, order_id);

CREATE INDEX IF NOT EXISTS idx_einvoice_submissions_store_order
    ON einvoice_submissions (store_id, order_id);
CREATE INDEX IF NOT EXISTS idx_scim_directory_users_linked_user
    ON scim_directory_users (linked_user_id);

CREATE INDEX IF NOT EXISTS idx_draft_orders_store_status_created
    ON draft_orders (store_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_draft_orders_payment_link_token
    ON draft_orders (payment_link_token);
CREATE INDEX IF NOT EXISTS idx_draft_order_lines_store_draft
    ON draft_order_lines (store_id, draft_order_id);
CREATE INDEX IF NOT EXISTS idx_order_edits_store_order_created
    ON order_edits (store_id, order_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_order_exchanges_store_order
    ON order_exchanges (store_id, order_id);
CREATE INDEX IF NOT EXISTS idx_shipping_carrier_shipments_store_order
    ON shipping_carrier_shipments (store_id, order_id);

CREATE UNIQUE INDEX IF NOT EXISTS idx_workflow_runs_store_name_idempotency
    ON workflow_runs (store_id, workflow_name, idempotency_key)
    WHERE idempotency_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_workflow_runs_store_started
    ON workflow_runs (store_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_workflow_run_steps_store_run_order
    ON workflow_run_steps (store_id, workflow_run_id, step_order);

CREATE INDEX IF NOT EXISTS idx_marketplace_sku_mappings_store_variant
    ON marketplace_sku_mappings (store_id, variant_id);
CREATE INDEX IF NOT EXISTS idx_marketplace_synced_orders_store_internal
    ON marketplace_synced_orders (store_id, internal_order_id);
CREATE INDEX IF NOT EXISTS idx_admin_ui_widgets_store_slot_enabled
    ON admin_ui_widgets (store_id, slot, enabled);

-- 4. Durable Server-Side OIDC PKCE State Store (Multi-Replica Safe, Single-Use)
CREATE TABLE IF NOT EXISTS enterprise_sso_auth_states (
    state_sha256 CHAR(64) PRIMARY KEY CHECK (state_sha256 ~ '^[0-9a-f]{64}$'),
    store_id UUID NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    provider_slug TEXT NOT NULL CHECK (char_length(btrim(provider_slug)) BETWEEN 1 AND 64),
    nonce TEXT NOT NULL CHECK (char_length(btrim(nonce)) BETWEEN 16 AND 256),
    code_verifier TEXT NOT NULL CHECK (char_length(btrim(code_verifier)) BETWEEN 32 AND 256),
    redirect_uri TEXT NOT NULL CHECK (char_length(btrim(redirect_uri)) BETWEEN 8 AND 1024),
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_enterprise_sso_auth_states_expires
    ON enterprise_sso_auth_states (expires_at ASC);

-- 5. SIEM Sink Incremental Delivery Cursor
ALTER TABLE siem_sink_configs
    ADD COLUMN IF NOT EXISTS last_delivered_at TIMESTAMPTZ NULL,
    ADD COLUMN IF NOT EXISTS last_delivery_error TEXT NULL;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ferqora_runtime_role') THEN
        GRANT SELECT, INSERT, UPDATE, DELETE
            ON TABLE enterprise_sso_auth_states
            TO ferqora_runtime_role;
    END IF;
END
$$;

-- Exact SHA-256 of "0032_production_indexes_and_oidc_pkce_v1"
INSERT INTO schema_version (version, name, checksum_sha256)
VALUES (
    32,
    '0032_production_indexes_and_oidc_pkce',
    'c1fb7ef3006e61db30ac251991f2057067e24d8c7d11075949b45f615ee19888'
)
ON CONFLICT (version) DO NOTHING;

COMMIT;
