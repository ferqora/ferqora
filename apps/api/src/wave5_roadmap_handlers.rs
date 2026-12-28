//! Wave 5 (`FERQORA Roadmap Closure`) Production HTTP Handlers (`apps/api/src/wave5_roadmap_handlers.rs`).
//!
//! Covers:
//! - Live VNPay checkout URL generation & SEA EMVCo QR (`PromptPay`, `PayNow`, `DuitNow`, `QRIS`)
//! - Print-ready A5 / A6 / K80 shipping label HTML renderer
//! - VN E-Invoice live provider config & HTTP transmission (`MISA meInvoice`, `Viettel S-Invoice`, `VNPT`)
//! - 2-Way Marketplace sync (`Shopee`, `TikTok Shop`, `Lazada`) — channels, SKU mappings, live stock push, atomic order webhook
//! - Admin Declarative UI Extension Widgets (`order_detail_actions`, `dashboard_banner`, `product_detail_panel`)

use axum::{
    extract::{Path, Query, State},
    http::{header, HeaderMap, StatusCode},
    response::IntoResponse,
    Extension, Json,
};
use chrono::Utc;
use ferqora_foundation::{DomainError, OrderId, StoreId};
use ferqora_identity::{
    decrypt_secret_aead_fqmf2, encrypt_secret_aead_fqmf2, PermissionScope, RbacPolicyEnforcer,
    SecretAeadContext,
};
use ferqora_observability::RequestTraceContext;
use ferqora_orders::{
    MarketplaceOrderWebhookPayload, PgAdminUiWidgetRepository, PgMarketplaceSyncRepository,
    UpsertAdminUiWidgetInput, UpsertMarketplaceChannelInput, UpsertMarketplaceSkuMappingInput,
};
use ferqora_payment::{build_sea_emvco_qr_payload, PgVnpayReconciliationRepository};
use ferqora_shipping::{render_shipping_label_html, ShippingLabelData};
use ferqora_tax::{PgVnEinvoiceProviderRepository, VnEinvoiceHttpClient};
use serde::Deserialize;
use uuid::Uuid;

use crate::{
    extract_staff_principal, extract_storefront_principal, require_step_up_header, staff_user_id,
    ApiAppState, HttpAppError,
};

#[derive(Debug, Deserialize)]
pub(crate) struct VnpayUrlBody {
    pub return_url: String,
    pub locale: Option<String>,
}

#[derive(Debug, Deserialize)]
pub(crate) struct SeaQrBody {
    pub country_code: String,
    pub merchant_proxy_id: String,
}

#[derive(Debug, Deserialize)]
pub(crate) struct LabelFormatQuery {
    pub format: Option<String>,
}

#[derive(Debug, Deserialize)]
pub(crate) struct UpsertVnEinvoiceProviderBody {
    pub provider: String,
    pub taxpayer_type: String,
    pub tax_code: String,
    pub invoice_series: String,
    pub api_base_url: String,
    pub api_token: String,
    pub enabled: bool,
}

#[derive(Debug, Deserialize)]
pub(crate) struct WidgetSlotQuery {
    pub slot: Option<String>,
}

fn mask_tail(raw: &str) -> String {
    let suffix: String = raw
        .chars()
        .rev()
        .take(4)
        .collect::<String>()
        .chars()
        .rev()
        .collect();
    format!("****{suffix}")
}

pub(crate) async fn handle_storefront_create_vnpay_url(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Path(order_id): Path<OrderId>,
    Json(body): Json<VnpayUrlBody>,
) -> Result<impl IntoResponse, HttpAppError> {
    let principal = extract_storefront_principal(&state.pool, &headers)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let client_ip = headers
        .get("x-forwarded-for")
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.split(',').next())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("127.0.0.1");
    let view = PgVnpayReconciliationRepository::build_checkout_redirect_url(
        &state.pool,
        principal.store_id(),
        state.config.master_key.expose_secret().as_bytes(),
        order_id,
        &body.return_url,
        client_ip,
        body.locale.as_deref().unwrap_or("vn"),
    )
    .await
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    Ok((StatusCode::OK, Json(view)))
}

pub(crate) async fn handle_storefront_create_sea_qr(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Path(order_id): Path<OrderId>,
    Json(body): Json<SeaQrBody>,
) -> Result<impl IntoResponse, HttpAppError> {
    let principal = extract_storefront_principal(&state.pool, &headers)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let ord: Option<(String, i64)> = sqlx::query_as(
        "SELECT order_number, total_minor FROM orders WHERE store_id = $1 AND id = $2",
    )
    .bind(principal.store_id().as_uuid())
    .bind(order_id.as_uuid())
    .fetch_optional(&state.pool)
    .await
    .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;
    let (order_number, total_minor) = ord.ok_or_else(|| {
        HttpAppError::from_domain(
            DomainError::NotFound {
                code: "ORDER_NOT_FOUND",
                message: format!("Order {order_id} not found"),
            },
            trace.request_id,
        )
    })?;
    let view = build_sea_emvco_qr_payload(
        &body.country_code,
        &body.merchant_proxy_id,
        total_minor,
        &order_number,
    )
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    Ok((StatusCode::OK, Json(view)))
}

pub(crate) async fn handle_admin_render_shipping_label(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Path(shipment_id): Path<Uuid>,
    Query(q): Query<LabelFormatQuery>,
) -> Result<impl IntoResponse, HttpAppError> {
    let principal = extract_staff_principal(&state.pool, &headers)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let scope = RbacPolicyEnforcer::authorize_staff(
        &principal,
        principal.store_id(),
        PermissionScope::OrdersRead,
        Utc::now(),
    )
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let store_uuid = scope.store_id().as_uuid();

    type ShipRow = (Uuid, String, String, i64, i64, String, String, String);
    let row: Option<ShipRow> = sqlx::query_as(
        r#"
        SELECT s.order_id, s.carrier_code, s.external_order_code,
               s.cod_amount_minor, s.shipping_fee_minor,
               o.order_number, o.customer_email, st.name
          FROM shipping_carrier_shipments s
          JOIN orders o ON o.store_id = s.store_id AND o.id = s.order_id
          JOIN stores st ON st.id = s.store_id
         WHERE s.store_id = $1 AND s.id = $2
        "#,
    )
    .bind(store_uuid)
    .bind(shipment_id)
    .fetch_optional(&state.pool)
    .await
    .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;
    let (order_uuid, carrier_code, tracking_code, cod_m, ship_fee, order_number, email, store_name) =
        row.ok_or_else(|| {
            HttpAppError::from_domain(
                DomainError::NotFound {
                    code: "SHIPMENT_NOT_FOUND",
                    message: format!("Carrier shipment {shipment_id} not found"),
                },
                trace.request_id,
            )
        })?;

    let addr: Option<(String, Option<String>, String, String)> = sqlx::query_as(
        "SELECT recipient_name, phone, line1, city FROM order_addresses WHERE store_id = $1 AND order_id = $2 AND address_type = 'shipping'",
    )
    .bind(store_uuid)
    .bind(order_uuid)
    .fetch_optional(&state.pool)
    .await
    .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;

    let lines: Vec<(String, String, i32)> = sqlx::query_as(
        "SELECT sku_snapshot, name_snapshot, quantity FROM order_lines WHERE store_id = $1 AND order_id = $2 ORDER BY created_at ASC",
    )
    .bind(store_uuid)
    .bind(order_uuid)
    .fetch_all(&state.pool)
    .await
    .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;

    let (r_name, r_phone, r_addr) = match addr {
        Some((n, p, l1, c)) => (n, p.unwrap_or_default(), format!("{l1}, {c}")),
        None => (email, String::new(), "Vietnam".to_string()),
    };
    let items_summary = lines
        .into_iter()
        .map(|(sku, name, qty)| format!("{qty}x {name} ({sku})"))
        .collect();

    let fmt = q.format.as_deref().unwrap_or("k80");
    let html = render_shipping_label_html(
        fmt,
        &ShippingLabelData {
            store_name,
            carrier_code,
            tracking_code,
            order_number,
            recipient_name: r_name,
            recipient_phone: r_phone,
            recipient_address: r_addr,
            cod_amount_vnd: cod_m,
            shipping_fee_vnd: ship_fee,
            items_summary,
            note: "Kiểm hàng trước khi thanh toán / Inspect before COD payment".to_string(),
        },
    )
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;

    Ok((
        StatusCode::OK,
        [(header::CONTENT_TYPE, "text/html; charset=utf-8")],
        html,
    ))
}

pub(crate) async fn handle_admin_get_vn_einvoice_provider(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
) -> Result<impl IntoResponse, HttpAppError> {
    let principal = extract_staff_principal(&state.pool, &headers)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let scope = RbacPolicyEnforcer::authorize_staff(
        &principal,
        principal.store_id(),
        PermissionScope::StoreRead,
        Utc::now(),
    )
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let cfg = PgVnEinvoiceProviderRepository::get_config(&state.pool, scope)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    Ok((StatusCode::OK, Json(serde_json::json!({ "config": cfg }))))
}

pub(crate) async fn handle_admin_upsert_vn_einvoice_provider(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Json(body): Json<UpsertVnEinvoiceProviderBody>,
) -> Result<impl IntoResponse, HttpAppError> {
    let principal = extract_staff_principal(&state.pool, &headers)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    require_step_up_header(
        &headers,
        trace.request_id,
        "updating encrypted VN e-invoice provider credentials",
    )?;
    let scope = RbacPolicyEnforcer::authorize_staff(
        &principal,
        principal.store_id(),
        PermissionScope::StoreManage,
        Utc::now(),
    )
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let store_uuid = scope.store_id().as_uuid();
    let ct = encrypt_secret_aead_fqmf2(
        state.config.master_key.expose_secret().as_bytes(),
        SecretAeadContext {
            purpose: "vn_einvoice_token_v1",
            key_version: 1,
            owner_id: store_uuid,
            subject_id: store_uuid,
        },
        body.api_token.trim().as_bytes(),
    )
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let hint = mask_tail(body.api_token.trim());
    let view = PgVnEinvoiceProviderRepository::upsert_config(
        &state.pool,
        scope,
        staff_user_id(&principal),
        trace.request_id,
        &body.provider,
        &body.taxpayer_type,
        &body.tax_code,
        &body.invoice_series,
        &body.api_base_url,
        &ct,
        &hint,
        body.enabled,
    )
    .await
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    Ok((StatusCode::OK, Json(view)))
}

pub(crate) async fn handle_admin_transmit_einvoice(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Path(einvoice_id): Path<Uuid>,
) -> Result<impl IntoResponse, HttpAppError> {
    let principal = extract_staff_principal(&state.pool, &headers)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let scope = RbacPolicyEnforcer::authorize_staff(
        &principal,
        principal.store_id(),
        PermissionScope::OrdersWrite,
        Utc::now(),
    )
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let store_uuid = scope.store_id().as_uuid();

    let cfg =
        PgVnEinvoiceProviderRepository::load_encrypted_credentials(&state.pool, scope.store_id())
            .await
            .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?
            .ok_or_else(|| {
                HttpAppError::from_domain(
                    DomainError::Conflict {
                        code: "VN_EINVOICE_PROVIDER_NOT_CONFIGURED",
                        message: "Configure a VN e-invoice provider (MISA / Viettel / VNPT) first"
                            .to_string(),
                    },
                    trace.request_id,
                )
            })?;
    let (provider, taxpayer_type, tax_code, invoice_series, api_base_url, ct, enabled) = cfg;
    if !enabled {
        return Err(HttpAppError::from_domain(
            DomainError::Conflict {
                code: "VN_EINVOICE_PROVIDER_DISABLED",
                message: "VN e-invoice provider is disabled".to_string(),
            },
            trace.request_id,
        ));
    }
    let token_bytes = decrypt_secret_aead_fqmf2(
        state.config.master_key.expose_secret().as_bytes(),
        SecretAeadContext {
            purpose: "vn_einvoice_token_v1",
            key_version: 1,
            owner_id: store_uuid,
            subject_id: store_uuid,
        },
        &ct,
    )
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let api_token = String::from_utf8_lossy(&token_bytes).to_string();

    let inv: Option<(String, String)> = sqlx::query_as(
        "SELECT invoice_number, payload_xml FROM einvoice_submissions WHERE store_id = $1 AND id = $2",
    )
    .bind(store_uuid)
    .bind(einvoice_id)
    .fetch_optional(&state.pool)
    .await
    .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;
    let (invoice_number, payload_xml) = inv.ok_or_else(|| {
        HttpAppError::from_domain(
            DomainError::NotFound {
                code: "EINVOICE_NOT_FOUND",
                message: format!("E-invoice {einvoice_id} not found"),
            },
            trace.request_id,
        )
    })?;

    let client = VnEinvoiceHttpClient::new(
        &provider,
        &api_base_url,
        &tax_code,
        &invoice_series,
        &taxpayer_type,
        &api_token,
    )
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let live_res = client
        .publish_invoice(&invoice_number, &payload_xml)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;

    let recorded = PgVnEinvoiceProviderRepository::record_transmission(
        &state.pool,
        scope,
        staff_user_id(&principal),
        trace.request_id,
        einvoice_id,
        &live_res.provider,
        &live_res.taxpayer_type,
        &live_res.provider_receipt_id,
    )
    .await
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    Ok((StatusCode::OK, Json(recorded)))
}

pub(crate) async fn handle_admin_list_marketplace_channels(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
) -> Result<impl IntoResponse, HttpAppError> {
    let principal = extract_staff_principal(&state.pool, &headers)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let scope = RbacPolicyEnforcer::authorize_staff(
        &principal,
        principal.store_id(),
        PermissionScope::StoreRead,
        Utc::now(),
    )
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let items = PgMarketplaceSyncRepository::list_channels(&state.pool, scope)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    Ok((StatusCode::OK, Json(serde_json::json!({ "items": items }))))
}

pub(crate) async fn handle_admin_upsert_marketplace_channel(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Json(body): Json<UpsertMarketplaceChannelInput>,
) -> Result<impl IntoResponse, HttpAppError> {
    let principal = extract_staff_principal(&state.pool, &headers)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    require_step_up_header(
        &headers,
        trace.request_id,
        "updating encrypted marketplace channel credentials",
    )?;
    let scope = RbacPolicyEnforcer::authorize_staff(
        &principal,
        principal.store_id(),
        PermissionScope::StoreManage,
        Utc::now(),
    )
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let view = PgMarketplaceSyncRepository::upsert_channel(
        &state.pool,
        scope,
        staff_user_id(&principal),
        trace.request_id,
        state.config.master_key.expose_secret().as_bytes(),
        &body,
    )
    .await
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    Ok((StatusCode::OK, Json(view)))
}

pub(crate) async fn handle_admin_upsert_marketplace_sku_mapping(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Json(body): Json<UpsertMarketplaceSkuMappingInput>,
) -> Result<impl IntoResponse, HttpAppError> {
    let principal = extract_staff_principal(&state.pool, &headers)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let scope = RbacPolicyEnforcer::authorize_staff(
        &principal,
        principal.store_id(),
        PermissionScope::CatalogWrite,
        Utc::now(),
    )
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let view = PgMarketplaceSyncRepository::upsert_sku_mapping(&state.pool, scope, &body)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    Ok((StatusCode::OK, Json(view)))
}

pub(crate) async fn handle_admin_push_marketplace_inventory(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Path(channel): Path<String>,
) -> Result<impl IntoResponse, HttpAppError> {
    let principal = extract_staff_principal(&state.pool, &headers)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let scope = RbacPolicyEnforcer::authorize_staff(
        &principal,
        principal.store_id(),
        PermissionScope::InventoryWrite,
        Utc::now(),
    )
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let res = PgMarketplaceSyncRepository::push_inventory_to_channel(
        &state.pool,
        scope,
        state.config.master_key.expose_secret().as_bytes(),
        &channel,
    )
    .await
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    Ok((StatusCode::OK, Json(res)))
}

pub(crate) async fn handle_integration_marketplace_webhook(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Path((channel, store_id)): Path<(String, StoreId)>,
    Json(body): Json<MarketplaceOrderWebhookPayload>,
) -> Result<impl IntoResponse, HttpAppError> {
    let secret = headers
        .get("x-marketplace-webhook-secret")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    let outcome = PgMarketplaceSyncRepository::ingest_order_webhook(
        &state.pool,
        store_id,
        state.config.master_key.expose_secret().as_bytes(),
        &channel,
        secret,
        &body,
    )
    .await
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    Ok((StatusCode::OK, Json(outcome)))
}

pub(crate) async fn handle_admin_list_ui_widgets(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Query(q): Query<WidgetSlotQuery>,
) -> Result<impl IntoResponse, HttpAppError> {
    let principal = extract_staff_principal(&state.pool, &headers)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let scope = RbacPolicyEnforcer::authorize_staff(
        &principal,
        principal.store_id(),
        PermissionScope::StoreRead,
        Utc::now(),
    )
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let items = PgAdminUiWidgetRepository::list_widgets(&state.pool, scope, q.slot.as_deref())
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    Ok((StatusCode::OK, Json(serde_json::json!({ "items": items }))))
}

pub(crate) async fn handle_admin_upsert_ui_widget(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Json(body): Json<UpsertAdminUiWidgetInput>,
) -> Result<impl IntoResponse, HttpAppError> {
    let principal = extract_staff_principal(&state.pool, &headers)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let scope = RbacPolicyEnforcer::authorize_staff(
        &principal,
        principal.store_id(),
        PermissionScope::StoreManage,
        Utc::now(),
    )
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let view = PgAdminUiWidgetRepository::upsert_widget(
        &state.pool,
        scope,
        staff_user_id(&principal),
        &body,
    )
    .await
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    Ok((StatusCode::OK, Json(view)))
}
