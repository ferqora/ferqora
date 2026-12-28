//! Wave 4 (`FERQORA VN/SEA + Commerce Workflows`) Production HTTP Handlers (`apps/api/src/wave4_vn_sea_handlers.rs`).

use axum::{
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
    response::IntoResponse,
    Extension, Json,
};
use chrono::Utc;
use ferqora_extension::{PgAdapterConfigRepository, PgZaloZnsRepository, UpsertZaloZnsConfigInput};
use ferqora_foundation::{DomainError, OrderId, StoreId};
use ferqora_identity::{
    decrypt_secret_aead_fqmf2, encrypt_secret_aead_fqmf2, PermissionScope, RbacPolicyEnforcer,
    SecretAeadContext,
};
use ferqora_observability::RequestTraceContext;
use ferqora_orders::{
    ApplyOrderEditInput, CreateDraftOrderInput, CreateOrderExchangeInput,
    PgCodReconciliationRepository, PgDraftOrderRepository, PgOrderEditRepository,
    PgOrderExchangeRepository, PgStoreUiPreferencesRepository, PgWorkflowRunRepository,
    ReconcileCodInput, UpsertStoreUiPreferencesInput,
};
use ferqora_payment::{
    PgVietQrRepository, UpsertVietQrConfigInput, VietQrWebhookPayload, VnpayClientConfig,
    VnpayHttpClient, VN_NAPAS_BANKS,
};
use ferqora_shipping::{
    CarrierCreateShipmentRequest, GhnHttpClient, GhtkHttpClient, PgCarrierRepository,
    ViettelPostHttpClient, SEA_COUNTRY_PACKS, VN_PROVINCES,
};
use serde::Deserialize;
use std::collections::BTreeMap;
use uuid::Uuid;

use crate::{
    extract_staff_principal, extract_storefront_principal, require_step_up_header, staff_user_id,
    ApiAppState, HttpAppError,
};

#[derive(Debug, Deserialize)]
pub(crate) struct LimitQuery {
    pub limit: Option<i64>,
}

#[derive(Debug, Deserialize)]
pub(crate) struct CodRiskQuery {
    pub email: String,
}

#[derive(Debug, Deserialize)]
pub(crate) struct UpsertCarrierConfigBody {
    pub enabled: bool,
    pub sandbox: Option<bool>,
    pub api_base_url: String,
    pub shop_id: Option<String>,
    pub api_token: Option<String>,
    pub default_pickup: Option<serde_json::Value>,
}

#[derive(Debug, Deserialize)]
pub(crate) struct DispatchCarrierShipmentBody {
    pub carrier_code: String,
    pub recipient_name: String,
    pub recipient_phone: String,
    pub recipient_address: String,
    pub to_ward_code: String,
    pub to_district_id: Option<i32>,
    pub to_province_name: String,
    pub weight_grams: Option<i32>,
    pub cod_amount_vnd: Option<i64>,
    pub insurance_value_vnd: Option<i64>,
    pub note: Option<String>,
}

#[derive(Debug, Deserialize)]
pub(crate) struct CarrierWebhookBody {
    pub external_order_code: String,
    pub status: String,
}

#[derive(Debug, Deserialize)]
pub(crate) struct SendZaloZnsBody {
    pub order_id: Option<OrderId>,
    pub recipient_phone: String,
    pub template_id: String,
    pub template_data: serde_json::Value,
}

// =============================================================================
// 1. BILINGUAL UI PREFERENCES, VN/SEA CATALOG & STOREFRONT BOOTSTRAP
// =============================================================================

pub(crate) async fn handle_admin_get_ui_preferences(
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
    let view = PgStoreUiPreferencesRepository::get_preferences(&state.pool, scope)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    Ok((StatusCode::OK, Json(view)))
}

pub(crate) async fn handle_admin_upsert_ui_preferences(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Json(body): Json<UpsertStoreUiPreferencesInput>,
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
    let view = PgStoreUiPreferencesRepository::upsert_preferences(
        &state.pool,
        scope,
        staff_user_id(&principal),
        trace.request_id,
        &body,
    )
    .await
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    Ok((StatusCode::OK, Json(view)))
}

pub(crate) async fn handle_admin_vn_sea_catalog(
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
    let prefs = PgStoreUiPreferencesRepository::get_preferences(&state.pool, scope)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    Ok((
        StatusCode::OK,
        Json(serde_json::json!({
            "preferences": prefs,
            "country_packs": SEA_COUNTRY_PACKS,
            "vn_provinces": VN_PROVINCES,
            "vn_banks": VN_NAPAS_BANKS,
        })),
    ))
}

pub(crate) async fn handle_storefront_vn_sea_bootstrap(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
) -> Result<impl IntoResponse, HttpAppError> {
    let principal = extract_storefront_principal(&state.pool, &headers)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let scope = principal.store_scope();
    let prefs = PgStoreUiPreferencesRepository::get_preferences(&state.pool, scope)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let vietqr = PgVietQrRepository::get_config(&state.pool, scope)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    Ok((
        StatusCode::OK,
        Json(serde_json::json!({
            "default_locale": prefs.storefront_default_locale,
            "supported_locales": ["en-US", "vi-VN"],
            "active_country_packs": prefs.active_country_packs,
            "vietqr_enabled": vietqr.as_ref().is_some_and(|v| v.enabled),
            "vietqr_bank": vietqr.as_ref().map(|v| serde_json::json!({
                "bank_short_name": v.bank_short_name,
                "account_name": v.account_name,
            })),
            "vn_provinces": VN_PROVINCES,
        })),
    ))
}

// =============================================================================
// 2. DRAFT ORDERS, ORDER EDITS & ORDER EXCHANGES
// =============================================================================

pub(crate) async fn handle_admin_list_draft_orders(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Query(q): Query<LimitQuery>,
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
    let items =
        PgDraftOrderRepository::list_draft_orders(&state.pool, scope, q.limit.unwrap_or(50))
            .await
            .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    Ok((StatusCode::OK, Json(serde_json::json!({ "items": items }))))
}

pub(crate) async fn handle_admin_create_draft_order(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Json(body): Json<CreateDraftOrderInput>,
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
    let view = PgDraftOrderRepository::create_draft_order(
        &state.pool,
        scope,
        staff_user_id(&principal),
        trace.request_id,
        &body,
    )
    .await
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    Ok((StatusCode::CREATED, Json(view)))
}

pub(crate) async fn handle_admin_convert_draft_order(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Path(draft_id): Path<Uuid>,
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
    let view = PgDraftOrderRepository::convert_to_order(
        &state.pool,
        scope,
        staff_user_id(&principal),
        trace.request_id,
        draft_id,
    )
    .await
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    Ok((StatusCode::OK, Json(view)))
}

pub(crate) async fn handle_admin_list_order_edits(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Path(order_id): Path<OrderId>,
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
    let items = PgOrderEditRepository::list_edits_for_order(&state.pool, scope, order_id)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    Ok((StatusCode::OK, Json(serde_json::json!({ "items": items }))))
}

pub(crate) async fn handle_admin_apply_order_edit(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Path(order_id): Path<OrderId>,
    Json(body): Json<ApplyOrderEditInput>,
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
    let view = PgOrderEditRepository::apply_edit(
        &state.pool,
        scope,
        staff_user_id(&principal),
        trace.request_id,
        order_id,
        &body,
    )
    .await
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    Ok((StatusCode::CREATED, Json(view)))
}

pub(crate) async fn handle_admin_list_order_exchanges(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Path(order_id): Path<OrderId>,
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
    let items = PgOrderExchangeRepository::list_exchanges_for_order(&state.pool, scope, order_id)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    Ok((StatusCode::OK, Json(serde_json::json!({ "items": items }))))
}

pub(crate) async fn handle_admin_create_order_exchange(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Path(order_id): Path<OrderId>,
    Json(body): Json<CreateOrderExchangeInput>,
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
    let view = PgOrderExchangeRepository::create_exchange(
        &state.pool,
        scope,
        staff_user_id(&principal),
        trace.request_id,
        order_id,
        &body,
    )
    .await
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    Ok((StatusCode::CREATED, Json(view)))
}

// =============================================================================
// 3. VIETQR CONFIG, GENERATION, WEBHOOK & VNPAY IPN
// =============================================================================

pub(crate) async fn handle_admin_get_vietqr_config(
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
    let cfg = PgVietQrRepository::get_config(&state.pool, scope)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    Ok((
        StatusCode::OK,
        Json(serde_json::json!({ "config": cfg, "banks": VN_NAPAS_BANKS })),
    ))
}

pub(crate) async fn handle_admin_upsert_vietqr_config(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Json(body): Json<UpsertVietQrConfigInput>,
) -> Result<impl IntoResponse, HttpAppError> {
    let principal = extract_staff_principal(&state.pool, &headers)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    if body
        .webhook_secret
        .as_deref()
        .is_some_and(|s| !s.trim().is_empty())
    {
        require_step_up_header(
            &headers,
            trace.request_id,
            "updating encrypted shipping carrier API token",
        )?;
    }
    let scope = RbacPolicyEnforcer::authorize_staff(
        &principal,
        principal.store_id(),
        PermissionScope::PaymentsManage,
        Utc::now(),
    )
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let view = PgVietQrRepository::upsert_config(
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

pub(crate) async fn handle_admin_create_order_vietqr(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Path(order_id): Path<OrderId>,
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
    let view = PgVietQrRepository::create_intent_for_order(&state.pool, scope, order_id)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    Ok((StatusCode::OK, Json(view)))
}

pub(crate) async fn handle_storefront_create_order_vietqr(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Path(order_id): Path<OrderId>,
) -> Result<impl IntoResponse, HttpAppError> {
    let principal = extract_storefront_principal(&state.pool, &headers)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let view =
        PgVietQrRepository::create_intent_for_order(&state.pool, principal.store_scope(), order_id)
            .await
            .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    Ok((StatusCode::OK, Json(view)))
}

pub(crate) async fn handle_integration_vietqr_webhook(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Path(store_id): Path<StoreId>,
    Json(body): Json<VietQrWebhookPayload>,
) -> Result<impl IntoResponse, HttpAppError> {
    let raw_secret = headers
        .get("x-vietqr-secret")
        .or_else(|| headers.get("authorization"))
        .and_then(|v| v.to_str().ok())
        .map(|s| {
            s.strip_prefix("Apikey ")
                .or_else(|| s.strip_prefix("Bearer "))
                .unwrap_or(s)
        })
        .unwrap_or_default();
    let outcome = PgVietQrRepository::reconcile_webhook(
        &state.pool,
        store_id,
        state.config.master_key.expose_secret().as_bytes(),
        raw_secret,
        &body,
    )
    .await
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    Ok((StatusCode::OK, Json(outcome)))
}

pub(crate) async fn handle_integration_vnpay_ipn(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    Path(store_id): Path<StoreId>,
    Query(params_map): Query<BTreeMap<String, String>>,
) -> Result<impl IntoResponse, HttpAppError> {
    let scope = ferqora_store::StoreScopeGuard::new(store_id);
    let cfg = PgAdapterConfigRepository::get_config(&state.pool, scope, "vnpay")
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let secret = PgAdapterConfigRepository::decrypt_secret(
        &state.pool,
        scope,
        state.config.master_key.expose_secret().as_bytes(),
        "vnpay",
    )
    .await
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?
    .ok_or_else(|| {
        HttpAppError::from_domain(
            DomainError::Unauthorized {
                code: "VNPAY_SECRET_UNCONFIGURED",
                message: "VNPay secret is not configured for this store".to_string(),
            },
            trace.request_id,
        )
    })?;

    if !cfg.enabled {
        return Err(HttpAppError::from_domain(
            DomainError::Conflict {
                code: "VNPAY_ADAPTER_DISABLED",
                message: "VNPay adapter is disabled for this store".to_string(),
            },
            trace.request_id,
        ));
    }
    let tmn_code = cfg
        .public_identifier
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| {
            HttpAppError::from_domain(
                DomainError::Conflict {
                    code: "VNPAY_TMN_CODE_UNCONFIGURED",
                    message: "VNPay TMN code is not configured for this store".to_string(),
                },
                trace.request_id,
            )
        })?
        .to_string();
    let payment_gateway_url = cfg
        .endpoint_url
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("https://pay.vnpay.vn/vpcpay.html")
        .to_string();

    let client = VnpayHttpClient::new(VnpayClientConfig {
        tmn_code,
        hash_secret: secret,
        payment_gateway_url,
        api_transaction_url: "https://merchant.vnpay.vn/merchant_webapi/api/transaction"
            .to_string(),
    })
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;

    let pairs: Vec<(String, String)> = params_map.into_iter().collect();
    let verified = client
        .verify_ipn_params(&pairs)
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;

    let mut ack_rsp_code = verified.ack_rsp_code;
    let mut ack_message = verified.ack_message;

    if verified.signature_valid && verified.is_paid {
        let mut tx = state
            .pool
            .begin()
            .await
            .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;
        let ord_row: Option<(uuid::Uuid, i64, String)> = sqlx::query_as(
            r#"
            SELECT id, total_minor, payment_status
              FROM orders
             WHERE store_id = $1
               AND (
                   order_number = $2
                   OR regexp_replace(order_number, '[^A-Za-z0-9]', '', 'g') = $2
               )
               FOR UPDATE
            "#,
        )
        .bind(store_id.as_uuid())
        .bind(&verified.txn_ref)
        .fetch_optional(&mut *tx)
        .await
        .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;

        match ord_row {
            None => {
                ack_rsp_code = "01";
                ack_message = "Order not found";
            }
            Some((_, expected_minor, _)) if expected_minor != verified.amount_vnd => {
                ack_rsp_code = "04";
                ack_message = "Invalid amount";
            }
            Some((_, _, payment_status)) if payment_status == "paid" => {
                ack_rsp_code = "02";
                ack_message = "Order already confirmed";
            }
            Some((order_uuid, expected_minor, _)) => {
                sqlx::query(
                    r#"
                    UPDATE payment_intents
                       SET status = 'captured',
                           amount_minor = GREATEST(amount_minor, $1),
                           authorized_amount_minor = GREATEST(authorized_amount_minor, $1),
                           captured_amount_minor = GREATEST(captured_amount_minor, $1),
                           updated_at = now()
                     WHERE store_id = $2 AND order_id = $3
                    "#,
                )
                .bind(expected_minor)
                .bind(store_id.as_uuid())
                .bind(order_uuid)
                .execute(&mut *tx)
                .await
                .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;

                sqlx::query(
                    "UPDATE orders SET payment_status = 'paid', order_status = CASE WHEN order_status = 'placed' THEN 'confirmed' ELSE order_status END, updated_at = now() WHERE store_id = $1 AND id = $2",
                )
                .bind(store_id.as_uuid())
                .bind(order_uuid)
                .execute(&mut *tx)
                .await
                .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;
            }
        }
        tx.commit()
            .await
            .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;
    }

    Ok((
        StatusCode::OK,
        Json(serde_json::json!({
            "RspCode": ack_rsp_code,
            "Message": ack_message,
            "signature_valid": verified.signature_valid,
            "is_paid": verified.is_paid,
            "amount_vnd": verified.amount_vnd,
            "txn_ref": verified.txn_ref,
        })),
    ))
}

// =============================================================================
// 4. COD RECONCILIATION & RISK SCORING
// =============================================================================

pub(crate) async fn handle_admin_list_cod_reconciliations(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Query(q): Query<LimitQuery>,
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
    let items = PgCodReconciliationRepository::list_reconciliations(
        &state.pool,
        scope,
        q.limit.unwrap_or(50),
    )
    .await
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    Ok((StatusCode::OK, Json(serde_json::json!({ "items": items }))))
}

pub(crate) async fn handle_admin_reconcile_cod(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Path(order_id): Path<OrderId>,
    Json(body): Json<ReconcileCodInput>,
) -> Result<impl IntoResponse, HttpAppError> {
    let principal = extract_staff_principal(&state.pool, &headers)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let scope = RbacPolicyEnforcer::authorize_staff(
        &principal,
        principal.store_id(),
        PermissionScope::PaymentsManage,
        Utc::now(),
    )
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let view = PgCodReconciliationRepository::reconcile_order_cod(
        &state.pool,
        scope,
        staff_user_id(&principal),
        trace.request_id,
        order_id,
        &body,
    )
    .await
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    Ok((StatusCode::OK, Json(view)))
}

pub(crate) async fn handle_admin_cod_risk(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Query(q): Query<CodRiskQuery>,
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
    let view =
        PgCodReconciliationRepository::evaluate_customer_cod_risk(&state.pool, scope, &q.email)
            .await
            .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    Ok((StatusCode::OK, Json(view)))
}

// =============================================================================
// 5. VN/SEA CARRIERS (GHN / GHTK), ZALO ZNS & WORKFLOW RUNS
// =============================================================================

pub(crate) async fn handle_admin_list_carriers(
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
    let items = PgCarrierRepository::list_configs(&state.pool, scope)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    Ok((StatusCode::OK, Json(serde_json::json!({ "items": items }))))
}

pub(crate) async fn handle_admin_upsert_carrier(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Path(carrier_code): Path<String>,
    Json(body): Json<UpsertCarrierConfigBody>,
) -> Result<impl IntoResponse, HttpAppError> {
    let principal = extract_staff_principal(&state.pool, &headers)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    if body
        .api_token
        .as_deref()
        .is_some_and(|s| !s.trim().is_empty())
    {
        require_step_up_header(
            &headers,
            trace.request_id,
            "updating encrypted shipping carrier API token",
        )?;
    }
    let scope = RbacPolicyEnforcer::authorize_staff(
        &principal,
        principal.store_id(),
        PermissionScope::StoreManage,
        Utc::now(),
    )
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let store_uuid = scope.store_id().as_uuid();
    let (ct_opt, hint_opt) = if let Some(tok) = body
        .api_token
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        let ct = encrypt_secret_aead_fqmf2(
            state.config.master_key.expose_secret().as_bytes(),
            SecretAeadContext {
                purpose: "shipping_carrier_token_v1",
                key_version: 1,
                owner_id: store_uuid,
                subject_id: store_uuid,
            },
            tok.as_bytes(),
        )
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
        let suffix: String = tok
            .chars()
            .rev()
            .take(4)
            .collect::<String>()
            .chars()
            .rev()
            .collect();
        (Some(ct), Some(format!("****{suffix}")))
    } else {
        (None, None)
    };
    let pickup = body.default_pickup.unwrap_or_else(|| serde_json::json!({}));
    let view = PgCarrierRepository::upsert_config(
        &state.pool,
        scope,
        staff_user_id(&principal),
        trace.request_id,
        &carrier_code,
        body.enabled,
        body.sandbox.unwrap_or(true),
        &body.api_base_url,
        body.shop_id.as_deref(),
        ct_opt.as_deref(),
        hint_opt.as_deref(),
        &pickup,
    )
    .await
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    Ok((StatusCode::OK, Json(view)))
}

pub(crate) async fn handle_admin_dispatch_carrier_shipment(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Path(order_id): Path<OrderId>,
    Json(body): Json<DispatchCarrierShipmentBody>,
) -> Result<impl IntoResponse, HttpAppError> {
    let principal = extract_staff_principal(&state.pool, &headers)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let scope = RbacPolicyEnforcer::authorize_staff(
        &principal,
        principal.store_id(),
        PermissionScope::FulfillmentsWrite,
        Utc::now(),
    )
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;

    let code = PgCarrierRepository::validate_carrier_code(&body.carrier_code)
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let cfg = PgCarrierRepository::get_config_secret(&state.pool, scope, &code)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?
        .ok_or_else(|| {
            HttpAppError::from_domain(
                DomainError::Conflict {
                    code: "CARRIER_NOT_ENABLED",
                    message: format!("Carrier '{code}' is not configured or enabled"),
                },
                trace.request_id,
            )
        })?;
    let (api_base_url, shop_id_opt, ct_opt, pickup) = cfg;
    let ct = ct_opt.ok_or_else(|| {
        HttpAppError::from_domain(
            DomainError::Conflict {
                code: "CARRIER_TOKEN_MISSING",
                message: format!("Carrier '{code}' API token is missing"),
            },
            trace.request_id,
        )
    })?;
    let store_uuid = scope.store_id().as_uuid();
    let plain_tok = decrypt_secret_aead_fqmf2(
        state.config.master_key.expose_secret().as_bytes(),
        SecretAeadContext {
            purpose: "shipping_carrier_token_v1",
            key_version: 1,
            owner_id: store_uuid,
            subject_id: store_uuid,
        },
        &ct,
    )
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let token = String::from_utf8_lossy(&plain_tok).to_string();

    let ord_row: Option<(String, i64)> = sqlx::query_as(
        "SELECT order_number, total_minor FROM orders WHERE store_id = $1 AND id = $2",
    )
    .bind(store_uuid)
    .bind(order_id.as_uuid())
    .fetch_optional(&state.pool)
    .await
    .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;
    let (order_number, total_minor) = ord_row.ok_or_else(|| {
        HttpAppError::from_domain(
            DomainError::NotFound {
                code: "ORDER_NOT_FOUND",
                message: format!("Order {order_id} not found"),
            },
            trace.request_id,
        )
    })?;

    let req = CarrierCreateShipmentRequest {
        order_number,
        recipient_name: body.recipient_name,
        recipient_phone: body.recipient_phone,
        recipient_address: body.recipient_address,
        to_ward_code: body.to_ward_code,
        to_district_id: body.to_district_id.unwrap_or(1442),
        to_province_name: body.to_province_name,
        weight_grams: body.weight_grams.unwrap_or(500),
        cod_amount_vnd: body.cod_amount_vnd.unwrap_or(total_minor),
        insurance_value_vnd: body.insurance_value_vnd.unwrap_or(total_minor),
        note: body.note.unwrap_or_default(),
    };

    let outcome = match code.as_str() {
        "ghn" => {
            let shop_id = shop_id_opt.unwrap_or_default();
            let client = GhnHttpClient::new(&api_base_url, &token, &shop_id)
                .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
            client
                .create_order(&req)
                .await
                .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?
        }
        "ghtk" => {
            let client = GhtkHttpClient::new(&api_base_url, &token)
                .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
            client
                .create_order(
                    &req,
                    pickup
                        .get("name")
                        .and_then(serde_json::Value::as_str)
                        .unwrap_or("Store"),
                    pickup
                        .get("address")
                        .and_then(serde_json::Value::as_str)
                        .unwrap_or("Address"),
                    pickup
                        .get("province")
                        .and_then(serde_json::Value::as_str)
                        .unwrap_or("TP. Hồ Chí Minh"),
                    pickup
                        .get("district")
                        .and_then(serde_json::Value::as_str)
                        .unwrap_or("Quận 1"),
                    pickup
                        .get("tel")
                        .and_then(serde_json::Value::as_str)
                        .unwrap_or("0900000000"),
                )
                .await
                .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?
        }
        "viettel_post" => {
            let client = ViettelPostHttpClient::new(&api_base_url, &token)
                .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
            client
                .create_order(&req)
                .await
                .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?
        }
        other => {
            return Err(HttpAppError::from_domain(
                DomainError::Validation {
                    code: "CARRIER_DISPATCH_NOT_IMPLEMENTED",
                    message: format!("Live HTTP dispatch is implemented for ghn, ghtk, and viettel_post (got '{other}')"),
                },
                trace.request_id,
            ));
        }
    };

    let view = PgCarrierRepository::record_shipment(
        &state.pool,
        scope,
        order_id,
        &outcome.carrier_code,
        &outcome.external_order_code,
        "standard",
        req.cod_amount_vnd,
        outcome.shipping_fee_vnd,
        outcome.label_url.as_deref(),
        &outcome.raw,
    )
    .await
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;

    Ok((StatusCode::CREATED, Json(view)))
}

pub(crate) async fn handle_integration_carrier_webhook(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Path((carrier_code, store_id)): Path<(String, StoreId)>,
    Json(body): Json<CarrierWebhookBody>,
) -> Result<impl IntoResponse, HttpAppError> {
    let secret = headers
        .get("x-carrier-webhook-secret")
        .or_else(|| headers.get("x-carrier-token"))
        .and_then(|v| v.to_str().ok())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| {
            HttpAppError::from_domain(
                DomainError::Unauthorized {
                    code: "MISSING_CARRIER_WEBHOOK_SECRET",
                    message: "Carrier webhook requires X-Carrier-Webhook-Secret or X-Carrier-Token header".to_string(),
                },
                trace.request_id,
            )
        })?;

    let outcome = ferqora_orders::PgCarrierWebhookProcessor::process_webhook(
        &state.pool,
        store_id,
        state.config.master_key.expose_secret().as_bytes(),
        &carrier_code,
        secret,
        &ferqora_orders::CarrierWebhookPayload {
            tracking_code: body.external_order_code.clone(),
            status: body.status.clone(),
            cod_collected_minor: None,
            note: None,
        },
    )
    .await
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    Ok((
        StatusCode::OK,
        Json(serde_json::json!({
            "received": true,
            "carrier_code": carrier_code,
            "order_id": outcome.order_id,
            "status": outcome.normalized_status,
            "restocked_units": outcome.restocked_units,
        })),
    ))
}

pub(crate) async fn handle_admin_get_zalo_zns_config(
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
    let cfg = PgZaloZnsRepository::get_config(&state.pool, scope)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    Ok((StatusCode::OK, Json(serde_json::json!({ "config": cfg }))))
}

pub(crate) async fn handle_admin_upsert_zalo_zns_config(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Json(body): Json<UpsertZaloZnsConfigInput>,
) -> Result<impl IntoResponse, HttpAppError> {
    let principal = extract_staff_principal(&state.pool, &headers)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    if body
        .access_token
        .as_deref()
        .is_some_and(|s| !s.trim().is_empty())
    {
        require_step_up_header(
            &headers,
            trace.request_id,
            "updating encrypted Zalo ZNS access token",
        )?;
    }
    let scope = RbacPolicyEnforcer::authorize_staff(
        &principal,
        principal.store_id(),
        PermissionScope::StoreManage,
        Utc::now(),
    )
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let view = PgZaloZnsRepository::upsert_config(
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

pub(crate) async fn handle_admin_send_zalo_zns(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Json(body): Json<SendZaloZnsBody>,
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
    let view = PgZaloZnsRepository::send_and_record(
        &state.pool,
        scope,
        state.config.master_key.expose_secret().as_bytes(),
        body.order_id,
        &body.recipient_phone,
        &body.template_id,
        &body.template_data,
    )
    .await
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    Ok((StatusCode::OK, Json(view)))
}

pub(crate) async fn handle_admin_list_workflow_runs(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Query(q): Query<LimitQuery>,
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
    let items = PgWorkflowRunRepository::list_runs(&state.pool, scope, q.limit.unwrap_or(50))
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    Ok((StatusCode::OK, Json(serde_json::json!({ "items": items }))))
}
