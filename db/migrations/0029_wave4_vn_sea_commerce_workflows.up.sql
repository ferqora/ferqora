-- =============================================================================
-- FERQORA Schema Migration 0029: Wave 4 VN/SEA Commerce, Post-Order Workflows,
-- VietQR Auto-Reconciliation, COD Reconciliation, Carriers, Zalo ZNS,
-- Bilingual UI Preferences & Durable Workflow Runs.
-- =============================================================================

BEGIN;

-- Pure-SQL Vietnamese diacritic folder (zero superuser extension dependency).
CREATE OR REPLACE FUNCTION ferqora_vn_fold(input TEXT) RETURNS TEXT
LANGUAGE SQL
IMMUTABLE
STRICT
AS $$
    SELECT translate(
        lower(input),
        'àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ',
        'aaaaaaaaaaaaaaaaaeeeeeeeeeeeiiiiiooooooooooooooooouuuuuuuuuuuyyyyyd'
    );
$$;

CREATE INDEX IF NOT EXISTS products_title_vn_fold_idx
    ON products (store_id, ferqora_vn_fold(title));

-- 1. Draft Orders (Quick Chat/Phone Order Creation for VN/SEA Merchants & B2B)
CREATE TABLE IF NOT EXISTS draft_orders (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    draft_number TEXT NOT NULL CHECK (char_length(btrim(draft_number)) BETWEEN 3 AND 64),
    sales_channel TEXT NOT NULL DEFAULT 'chat' CHECK (sales_channel IN ('web', 'chat', 'zalo', 'facebook', 'pos', 'shopee', 'tiktok', 'lazada', 'phone', 'b2b')),
    customer_email TEXT NOT NULL,
    customer_name TEXT NOT NULL DEFAULT '',
    customer_phone TEXT NOT NULL DEFAULT '',
    shipping_address_json JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(shipping_address_json) = 'object'),
    payment_method TEXT NOT NULL DEFAULT 'cod' CHECK (payment_method IN ('cod', 'vietqr', 'vnpay', 'bank_transfer', 'stripe', 'manual')),
    currency CHAR(3) NOT NULL REFERENCES currencies(code),
    subtotal_minor BIGINT NOT NULL DEFAULT 0 CHECK (subtotal_minor >= 0),
    discount_minor BIGINT NOT NULL DEFAULT 0 CHECK (discount_minor >= 0),
    shipping_minor BIGINT NOT NULL DEFAULT 0 CHECK (shipping_minor >= 0),
    tax_minor BIGINT NOT NULL DEFAULT 0 CHECK (tax_minor >= 0),
    total_minor BIGINT NOT NULL DEFAULT 0 CHECK (total_minor >= 0),
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'invoice_sent', 'completed', 'cancelled')),
    converted_order_id UUID NULL,
    payment_link_token TEXT NOT NULL,
    notes TEXT NOT NULL DEFAULT '',
    created_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (store_id, draft_number),
    UNIQUE (store_id, id),
    FOREIGN KEY (store_id, converted_order_id) REFERENCES orders(store_id, id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS draft_order_lines (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    draft_order_id UUID NOT NULL,
    variant_id UUID NULL,
    sku_snapshot TEXT NOT NULL,
    title_snapshot TEXT NOT NULL,
    quantity INTEGER NOT NULL CHECK (quantity > 0),
    unit_amount_minor BIGINT NOT NULL CHECK (unit_amount_minor >= 0),
    line_total_minor BIGINT NOT NULL CHECK (line_total_minor = unit_amount_minor * quantity),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    FOREIGN KEY (store_id, draft_order_id) REFERENCES draft_orders(store_id, id) ON DELETE CASCADE,
    FOREIGN KEY (store_id, variant_id) REFERENCES product_variants(store_id, id) ON DELETE SET NULL
);

-- 2. Post-Order Workflows: Order Edits & Exchanges
CREATE TABLE IF NOT EXISTS order_edits (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    order_id UUID NOT NULL,
    edit_type TEXT NOT NULL CHECK (edit_type IN ('add_line', 'update_quantity', 'remove_line', 'update_shipping', 'discount_adjustment')),
    reason TEXT NOT NULL DEFAULT '',
    currency CHAR(3) NOT NULL REFERENCES currencies(code),
    previous_total_minor BIGINT NOT NULL CHECK (previous_total_minor >= 0),
    new_total_minor BIGINT NOT NULL CHECK (new_total_minor >= 0),
    delta_minor BIGINT NOT NULL,
    changes_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    status TEXT NOT NULL DEFAULT 'applied' CHECK (status IN ('pending', 'applied', 'reverted')),
    applied_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    FOREIGN KEY (store_id, order_id) REFERENCES orders(store_id, id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS order_exchanges (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    order_id UUID NOT NULL,
    exchange_number TEXT NOT NULL CHECK (char_length(btrim(exchange_number)) BETWEEN 3 AND 64),
    reason TEXT NOT NULL DEFAULT '',
    currency CHAR(3) NOT NULL REFERENCES currencies(code),
    return_items_json JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(return_items_json) = 'array'),
    outbound_items_json JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(outbound_items_json) = 'array'),
    return_total_minor BIGINT NOT NULL DEFAULT 0 CHECK (return_total_minor >= 0),
    outbound_total_minor BIGINT NOT NULL DEFAULT 0 CHECK (outbound_total_minor >= 0),
    difference_minor BIGINT NOT NULL DEFAULT 0,
    settlement_direction TEXT NOT NULL CHECK (settlement_direction IN ('even', 'collect_additional', 'refund_customer')),
    status TEXT NOT NULL DEFAULT 'requested' CHECK (status IN ('requested', 'approved', 'in_transit', 'completed', 'cancelled')),
    created_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (store_id, exchange_number),
    FOREIGN KEY (store_id, order_id) REFERENCES orders(store_id, id) ON DELETE RESTRICT
);

-- 3. VietQR Bank Transfer Config & Auto-Reconciliation Intents (VN Primary Payment)
CREATE TABLE IF NOT EXISTS vietqr_payment_configs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL UNIQUE REFERENCES stores(id) ON DELETE CASCADE,
    enabled BOOLEAN NOT NULL DEFAULT false,
    bank_bin TEXT NOT NULL CHECK (bank_bin ~ '^[0-9]{6}$'),
    bank_short_name TEXT NOT NULL CHECK (char_length(btrim(bank_short_name)) BETWEEN 2 AND 32),
    account_number TEXT NOT NULL CHECK (char_length(btrim(account_number)) BETWEEN 4 AND 34),
    account_name TEXT NOT NULL CHECK (char_length(btrim(account_name)) BETWEEN 2 AND 120),
    memo_prefix TEXT NOT NULL DEFAULT 'FQ' CHECK (memo_prefix ~ '^[A-Z0-9]{2,10}$'),
    webhook_provider TEXT NOT NULL DEFAULT 'sepay' CHECK (webhook_provider IN ('sepay', 'casso', 'payos', 'custom_hmac')),
    webhook_secret_ciphertext BYTEA NULL,
    secret_hint TEXT NULL CHECK (secret_hint IS NULL OR char_length(secret_hint) <= 32),
    updated_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS vietqr_payment_intents (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    order_id UUID NOT NULL,
    payment_intent_id UUID NULL,
    transfer_code TEXT NOT NULL CHECK (char_length(btrim(transfer_code)) BETWEEN 4 AND 48),
    bank_bin TEXT NOT NULL,
    account_number TEXT NOT NULL,
    account_name TEXT NOT NULL,
    amount_minor BIGINT NOT NULL CHECK (amount_minor > 0),
    currency CHAR(3) NOT NULL DEFAULT 'VND' REFERENCES currencies(code),
    emvco_qr_payload TEXT NOT NULL,
    qr_image_url TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'expired', 'overpaid', 'underpaid')),
    external_tx_id TEXT NULL,
    paid_amount_minor BIGINT NOT NULL DEFAULT 0 CHECK (paid_amount_minor >= 0),
    paid_at TIMESTAMPTZ NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (store_id, transfer_code),
    UNIQUE (store_id, external_tx_id),
    FOREIGN KEY (store_id, order_id) REFERENCES orders(store_id, id) ON DELETE CASCADE
);

-- 4. COD Reconciliation & Carrier Shipments (VN & SEA Domestic Logistics)
CREATE TABLE IF NOT EXISTS cod_reconciliations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    order_id UUID NOT NULL,
    carrier_code TEXT NOT NULL DEFAULT 'manual' CHECK (carrier_code IN ('manual', 'ghn', 'ghtk', 'viettel_post', 'jt_express', 'ahamove', 'ninja_van', 'lalamove')),
    tracking_code TEXT NOT NULL DEFAULT '',
    currency CHAR(3) NOT NULL REFERENCES currencies(code),
    expected_cod_minor BIGINT NOT NULL CHECK (expected_cod_minor >= 0),
    collected_cod_minor BIGINT NOT NULL DEFAULT 0 CHECK (collected_cod_minor >= 0),
    shipping_fee_minor BIGINT NOT NULL DEFAULT 0 CHECK (shipping_fee_minor >= 0),
    net_payout_minor BIGINT NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'pending_collection' CHECK (status IN ('pending_collection', 'collected_by_carrier', 'reconciled', 'disputed', 'returned_to_sender')),
    payout_reference TEXT NULL,
    reconciled_at TIMESTAMPTZ NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (store_id, order_id),
    FOREIGN KEY (store_id, order_id) REFERENCES orders(store_id, id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS shipping_carrier_configs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    carrier_code TEXT NOT NULL CHECK (carrier_code IN ('ghn', 'ghtk', 'viettel_post', 'jt_express', 'ahamove', 'ninja_van', 'lalamove')),
    enabled BOOLEAN NOT NULL DEFAULT false,
    sandbox BOOLEAN NOT NULL DEFAULT true,
    api_base_url TEXT NOT NULL,
    shop_id TEXT NULL,
    api_token_ciphertext BYTEA NULL,
    token_hint TEXT NULL CHECK (token_hint IS NULL OR char_length(token_hint) <= 32),
    default_pickup_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (store_id, carrier_code)
);

CREATE TABLE IF NOT EXISTS shipping_carrier_shipments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    order_id UUID NOT NULL,
    carrier_code TEXT NOT NULL,
    external_order_code TEXT NOT NULL,
    service_name TEXT NOT NULL DEFAULT 'standard',
    cod_amount_minor BIGINT NOT NULL DEFAULT 0 CHECK (cod_amount_minor >= 0),
    shipping_fee_minor BIGINT NOT NULL DEFAULT 0 CHECK (shipping_fee_minor >= 0),
    carrier_status TEXT NOT NULL DEFAULT 'created',
    label_url TEXT NULL,
    raw_response_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (store_id, carrier_code, external_order_code),
    FOREIGN KEY (store_id, order_id) REFERENCES orders(store_id, id) ON DELETE CASCADE
);

-- 5. Zalo OA / ZNS Notification Config & Delivery Log (VN Primary Customer Channel)
CREATE TABLE IF NOT EXISTS zalo_zns_configs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL UNIQUE REFERENCES stores(id) ON DELETE CASCADE,
    enabled BOOLEAN NOT NULL DEFAULT false,
    oa_id TEXT NOT NULL,
    api_base_url TEXT NOT NULL DEFAULT 'https://business.openapi.zalo.me',
    access_token_ciphertext BYTEA NULL,
    token_hint TEXT NULL CHECK (token_hint IS NULL OR char_length(token_hint) <= 32),
    templates_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS zalo_zns_deliveries (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    order_id UUID NULL,
    recipient_phone TEXT NOT NULL,
    template_id TEXT NOT NULL,
    tracking_id TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('queued', 'sent', 'failed')),
    provider_msg_id TEXT NULL,
    error_message TEXT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    FOREIGN KEY (store_id, order_id) REFERENCES orders(store_id, id) ON DELETE SET NULL
);

-- 6. Store UI Preferences (Bilingual EN/VI, Simple Mode) & SEA Country Packs
CREATE TABLE IF NOT EXISTS store_ui_preferences (
    store_id UUID PRIMARY KEY REFERENCES stores(id) ON DELETE CASCADE,
    admin_locale TEXT NOT NULL DEFAULT 'vi-VN' CHECK (admin_locale IN ('en-US', 'vi-VN')),
    storefront_default_locale TEXT NOT NULL DEFAULT 'vi-VN' CHECK (storefront_default_locale IN ('en-US', 'vi-VN')),
    simple_mode BOOLEAN NOT NULL DEFAULT true,
    active_country_packs TEXT[] NOT NULL DEFAULT ARRAY['VN']::TEXT[],
    cod_risk_return_threshold INTEGER NOT NULL DEFAULT 2 CHECK (cod_risk_return_threshold BETWEEN 1 AND 20),
    updated_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 7. Durable Workflow Runs & Step Compensation Log
CREATE TABLE IF NOT EXISTS workflow_runs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    workflow_name TEXT NOT NULL CHECK (char_length(btrim(workflow_name)) BETWEEN 2 AND 120),
    idempotency_key TEXT NULL,
    status TEXT NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'completed', 'compensating', 'compensated', 'failed')),
    input_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    output_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    error_message TEXT NULL,
    started_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
    started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    finished_at TIMESTAMPTZ NULL,
    UNIQUE (store_id, id)
);

CREATE TABLE IF NOT EXISTS workflow_run_steps (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    workflow_run_id UUID NOT NULL,
    step_order INTEGER NOT NULL CHECK (step_order >= 1),
    step_name TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('pending', 'completed', 'failed', 'compensated')),
    detail_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    executed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    FOREIGN KEY (store_id, workflow_run_id) REFERENCES workflow_runs(store_id, id) ON DELETE CASCADE
);

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ferqora_runtime_role') THEN
        GRANT SELECT, INSERT, UPDATE, DELETE
            ON TABLE draft_orders, draft_order_lines, order_edits, order_exchanges,
                     vietqr_payment_configs, vietqr_payment_intents, cod_reconciliations,
                     shipping_carrier_configs, shipping_carrier_shipments,
                     zalo_zns_configs, zalo_zns_deliveries,
                     store_ui_preferences, workflow_runs, workflow_run_steps
            TO ferqora_runtime_role;
    END IF;
END
$$;

-- Exact SHA-256 of "0029_wave4_vn_sea_commerce_workflows_v1"
INSERT INTO schema_version (version, name, checksum_sha256)
VALUES (
    29,
    '0029_wave4_vn_sea_commerce_workflows',
    'fa5ac8c99501384958fa0e4446078d0646c1a8881cbfbcb5394da8482c9df3ef'
)
ON CONFLICT (version) DO NOTHING;

COMMIT;
