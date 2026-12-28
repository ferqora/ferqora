//! Production Customer Portal (Storefront Auth, Account, Addresses, Orders, Self-Cancel,
//! Self-Return, Store Credit, Wishlist, Cart Transfer) & Admin Customer CRM / Customer Groups.

use axum::{
    extract::{Path, Query, State},
    http::{header, HeaderMap, StatusCode},
    response::IntoResponse,
    Extension, Json,
};
use chrono::Utc;
use ferqora_customer::{
    AdminCreateCustomerInput, AdminUpdateCustomerInput, CustomerProfileView, LoginCustomerInput,
    PgCustomerPortalRepository, PgStoreCreditRepository, RegisterCustomerInput,
    UpdateCustomerProfileInput, UpsertCustomerAddressInput,
};
use ferqora_foundation::{
    CartId, CurrencyCode, CustomerId, DomainError, OrderId, ProductId, VariantId,
};
use ferqora_identity::{sha256_token_hex, PermissionScope, RbacPolicyEnforcer};
use ferqora_inventory::{CreateReturnLineInput, CreateReturnRequestInput, PgInventoryRepository};
use ferqora_observability::RequestTraceContext;
use ferqora_orders::PgOrderRepository;
use serde::Deserialize;
use uuid::Uuid;

use crate::{
    extract_bearer_token, extract_cart_token, extract_staff_principal,
    extract_storefront_principal, staff_user_id, ApiAppState, HttpAppError,
};

#[derive(Debug, Deserialize)]
pub(crate) struct ForgotPasswordBody {
    pub email: String,
}

#[derive(Debug, Deserialize)]
pub(crate) struct ResetPasswordBody {
    pub token: String,
    pub new_password: String,
}

#[derive(Debug, Deserialize)]
pub(crate) struct ChangePasswordBody {
    pub current_password: String,
    pub new_password: String,
}

#[derive(Debug, Deserialize)]
pub(crate) struct StoreCreditCurrencyQuery {
    pub currency: Option<CurrencyCode>,
}

#[derive(Debug, Deserialize)]
pub(crate) struct AddWishlistBody {
    pub product_id: ProductId,
    #[serde(default)]
    pub variant_id: Option<VariantId>,
}

#[derive(Debug, Deserialize)]
pub(crate) struct SelfCancelOrderBody {
    #[serde(default)]
    pub reason: Option<String>,
}

#[derive(Debug, Deserialize)]
pub(crate) struct SelfReturnLineBody {
    pub order_line_id: Uuid,
    pub quantity: i32,
}

#[derive(Debug, Deserialize)]
pub(crate) struct SelfReturnOrderBody {
    pub reason: String,
    pub lines: Vec<SelfReturnLineBody>,
}

#[derive(Debug, Deserialize)]
pub(crate) struct AddCustomerNoteBody {
    pub body: String,
}

#[derive(Debug, Deserialize)]
pub(crate) struct CreateCustomerGroupBody {
    pub code: String,
    pub name: String,
}

#[derive(Debug, Deserialize)]
pub(crate) struct UpdateCustomerGroupBody {
    pub name: String,
}

#[derive(Debug, Deserialize)]
pub(crate) struct GroupMemberBody {
    pub customer_id: CustomerId,
}

async fn extract_authenticated_customer(
    pool: &sqlx::PgPool,
    headers: &HeaderMap,
) -> Result<(ferqora_store::StoreScopeGuard, CustomerProfileView, String), DomainError> {
    let principal = extract_storefront_principal(pool, headers).await?;
    let raw_token = extract_bearer_token(headers)?;
    let profile =
        PgCustomerPortalRepository::authenticate_session(pool, principal.store_id(), raw_token)
            .await?;
    Ok((principal.store_scope(), profile, raw_token.to_string()))
}

fn extract_ua(headers: &HeaderMap) -> Option<&str> {
    headers
        .get(header::USER_AGENT)
        .and_then(|v| v.to_str().ok())
        .map(|s| &s[..s.len().min(256)])
}

// =============================================================================
// 1. STOREFRONT CUSTOMER AUTH
// =============================================================================

pub(crate) async fn handle_storefront_auth_register(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Json(body): Json<RegisterCustomerInput>,
) -> Result<impl IntoResponse, HttpAppError> {
    let principal = extract_storefront_principal(&state.pool, &headers)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let res = PgCustomerPortalRepository::register(
        &state.pool,
        principal.store_scope(),
        trace.request_id,
        &body,
        None,
        extract_ua(&headers),
    )
    .await
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    Ok((StatusCode::CREATED, Json(res)))
}

pub(crate) async fn handle_storefront_auth_login(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Json(body): Json<LoginCustomerInput>,
) -> Result<impl IntoResponse, HttpAppError> {
    let principal = extract_storefront_principal(&state.pool, &headers)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let res = PgCustomerPortalRepository::login(
        &state.pool,
        principal.store_scope(),
        trace.request_id,
        &body,
        None,
        extract_ua(&headers),
    )
    .await
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    Ok((StatusCode::OK, Json(res)))
}

pub(crate) async fn handle_storefront_auth_logout(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
) -> Result<impl IntoResponse, HttpAppError> {
    let (scope, _profile, token) = extract_authenticated_customer(&state.pool, &headers)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    PgCustomerPortalRepository::logout_session(&state.pool, scope.store_id(), &token)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    Ok(StatusCode::NO_CONTENT)
}

pub(crate) async fn handle_storefront_auth_forgot_password(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Json(body): Json<ForgotPasswordBody>,
) -> Result<impl IntoResponse, HttpAppError> {
    let principal = extract_storefront_principal(&state.pool, &headers)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    // Anti-enumeration: always return 202 Accepted with identical shape
    let _ = PgCustomerPortalRepository::request_password_reset(
        &state.pool,
        principal.store_scope(),
        &body.email,
    )
    .await
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;

    Ok((
        StatusCode::ACCEPTED,
        Json(serde_json::json!({
            "accepted": true,
            "message": "If an active account exists for this email, a password reset instruction has been issued."
        })),
    ))
}

pub(crate) async fn handle_storefront_auth_reset_password(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Json(body): Json<ResetPasswordBody>,
) -> Result<impl IntoResponse, HttpAppError> {
    let principal = extract_storefront_principal(&state.pool, &headers)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    PgCustomerPortalRepository::reset_password(
        &state.pool,
        principal.store_scope(),
        &body.token,
        &body.new_password,
    )
    .await
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    Ok((StatusCode::OK, Json(serde_json::json!({ "reset": true }))))
}

// =============================================================================
// 2. STOREFRONT CUSTOMER ACCOUNT PORTAL (/storefront/customers/me/*)
// =============================================================================

pub(crate) async fn handle_storefront_customer_me(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
) -> Result<impl IntoResponse, HttpAppError> {
    let (_scope, profile, _token) = extract_authenticated_customer(&state.pool, &headers)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    Ok((StatusCode::OK, Json(profile)))
}

pub(crate) async fn handle_storefront_update_customer_me(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Json(body): Json<UpdateCustomerProfileInput>,
) -> Result<impl IntoResponse, HttpAppError> {
    let (scope, profile, _token) = extract_authenticated_customer(&state.pool, &headers)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let updated = PgCustomerPortalRepository::update_profile(
        &state.pool,
        scope.store_id(),
        profile.id,
        &body,
    )
    .await
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    Ok((StatusCode::OK, Json(updated)))
}

pub(crate) async fn handle_storefront_change_customer_password(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Json(body): Json<ChangePasswordBody>,
) -> Result<impl IntoResponse, HttpAppError> {
    let (scope, profile, _token) = extract_authenticated_customer(&state.pool, &headers)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    PgCustomerPortalRepository::change_password(
        &state.pool,
        scope.store_id(),
        profile.id,
        &body.current_password,
        &body.new_password,
    )
    .await
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    Ok((StatusCode::OK, Json(serde_json::json!({ "updated": true }))))
}

pub(crate) async fn handle_storefront_list_my_addresses(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
) -> Result<impl IntoResponse, HttpAppError> {
    let (scope, profile, _token) = extract_authenticated_customer(&state.pool, &headers)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let items =
        PgCustomerPortalRepository::list_addresses(&state.pool, scope.store_id(), profile.id)
            .await
            .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    Ok((StatusCode::OK, Json(serde_json::json!({ "items": items }))))
}

pub(crate) async fn handle_storefront_create_my_address(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Json(body): Json<UpsertCustomerAddressInput>,
) -> Result<impl IntoResponse, HttpAppError> {
    let (scope, profile, _token) = extract_authenticated_customer(&state.pool, &headers)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let created = PgCustomerPortalRepository::create_address(
        &state.pool,
        scope.store_id(),
        profile.id,
        &body,
    )
    .await
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    Ok((StatusCode::CREATED, Json(created)))
}

pub(crate) async fn handle_storefront_update_my_address(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Path(address_id): Path<Uuid>,
    Json(body): Json<UpsertCustomerAddressInput>,
) -> Result<impl IntoResponse, HttpAppError> {
    let (scope, profile, _token) = extract_authenticated_customer(&state.pool, &headers)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let updated = PgCustomerPortalRepository::update_address(
        &state.pool,
        scope.store_id(),
        profile.id,
        address_id,
        &body,
    )
    .await
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    Ok((StatusCode::OK, Json(updated)))
}

pub(crate) async fn handle_storefront_delete_my_address(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Path(address_id): Path<Uuid>,
) -> Result<impl IntoResponse, HttpAppError> {
    let (scope, profile, _token) = extract_authenticated_customer(&state.pool, &headers)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    PgCustomerPortalRepository::delete_address(
        &state.pool,
        scope.store_id(),
        profile.id,
        address_id,
    )
    .await
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    Ok(StatusCode::NO_CONTENT)
}

pub(crate) async fn handle_storefront_list_my_orders(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
) -> Result<impl IntoResponse, HttpAppError> {
    let (scope, profile, _token) = extract_authenticated_customer(&state.pool, &headers)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let order_ids: Vec<(Uuid,)> = sqlx::query_as(
        r#"
        SELECT id
          FROM orders
         WHERE store_id = $1
           AND (customer_id = $2 OR lower(customer_email) = $3)
         ORDER BY placed_at DESC
         LIMIT 50
        "#,
    )
    .bind(scope.store_id().as_uuid())
    .bind(profile.id.as_uuid())
    .bind(&profile.email)
    .fetch_all(&state.pool)
    .await
    .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;

    let mut orders = Vec::with_capacity(order_ids.len());
    for (oid,) in order_ids {
        if let Ok(view) =
            PgOrderRepository::get_order_by_id(&state.pool, scope, OrderId::from_uuid(oid)).await
        {
            orders.push(view);
        }
    }
    Ok((StatusCode::OK, Json(serde_json::json!({ "items": orders }))))
}

pub(crate) async fn handle_storefront_get_my_order(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Path(order_id): Path<OrderId>,
) -> Result<impl IntoResponse, HttpAppError> {
    let (scope, profile, _token) = extract_authenticated_customer(&state.pool, &headers)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;

    let owns: Option<(Uuid,)> = sqlx::query_as(
        r#"
        SELECT id
          FROM orders
         WHERE store_id = $1 AND id = $2
           AND (customer_id = $3 OR lower(customer_email) = $4)
        "#,
    )
    .bind(scope.store_id().as_uuid())
    .bind(order_id.as_uuid())
    .bind(profile.id.as_uuid())
    .bind(&profile.email)
    .fetch_optional(&state.pool)
    .await
    .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;

    if owns.is_none() {
        return Err(HttpAppError::from_domain(
            DomainError::NotFound {
                code: "ORDER_NOT_FOUND",
                message: "Order not found".to_string(),
            },
            trace.request_id,
        ));
    }

    let order = PgOrderRepository::get_order_by_id(&state.pool, scope, order_id)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;

    type ShipRow = (Uuid, String, String, String, Option<String>);
    let shipments: Vec<ShipRow> = sqlx::query_as(
        r#"
        SELECT s.id, s.carrier, s.tracking_number, s.status, s.tracking_url
          FROM shipments s
          JOIN fulfillments f ON f.store_id = s.store_id AND f.id = s.fulfillment_id
         WHERE s.store_id = $1 AND f.order_id = $2
         ORDER BY s.created_at DESC
        "#,
    )
    .bind(scope.store_id().as_uuid())
    .bind(order_id.as_uuid())
    .fetch_all(&state.pool)
    .await
    .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;

    let shipment_views: Vec<serde_json::Value> = shipments
        .into_iter()
        .map(|(id, carrier, tracking_number, status, tracking_url)| {
            serde_json::json!({
                "id": id,
                "carrier": carrier,
                "tracking_number": tracking_number,
                "status": status,
                "tracking_url": tracking_url,
            })
        })
        .collect();

    let mut value = serde_json::to_value(&order).unwrap_or_default();
    if let Some(obj) = value.as_object_mut() {
        obj.insert(
            "shipments".to_string(),
            serde_json::Value::Array(shipment_views),
        );
    }
    Ok((StatusCode::OK, Json(value)))
}

pub(crate) async fn handle_storefront_cancel_my_order(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Path(order_id): Path<OrderId>,
    Json(body): Json<SelfCancelOrderBody>,
) -> Result<impl IntoResponse, HttpAppError> {
    let (scope, profile, _token) = extract_authenticated_customer(&state.pool, &headers)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;

    let owns: Option<(Uuid, String, String)> = sqlx::query_as(
        r#"
        SELECT id, order_status, fulfillment_status
          FROM orders
         WHERE store_id = $1 AND id = $2
           AND (customer_id = $3 OR lower(customer_email) = $4)
        "#,
    )
    .bind(scope.store_id().as_uuid())
    .bind(order_id.as_uuid())
    .bind(profile.id.as_uuid())
    .bind(&profile.email)
    .fetch_optional(&state.pool)
    .await
    .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;

    let Some((_, order_status, fulfillment_status)) = owns else {
        return Err(HttpAppError::from_domain(
            DomainError::NotFound {
                code: "ORDER_NOT_FOUND",
                message: "Order not found".to_string(),
            },
            trace.request_id,
        ));
    };

    if fulfillment_status != "unfulfilled"
        || order_status == "cancelled"
        || order_status == "completed"
    {
        return Err(HttpAppError::from_domain(
            DomainError::Conflict {
                code: "ORDER_SELF_CANCEL_NOT_ALLOWED",
                message: "Only unfulfilled active orders can be cancelled by the customer"
                    .to_string(),
            },
            trace.request_id,
        ));
    }

    let mut tx = state
        .pool
        .begin()
        .await
        .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;

    let reason = body
        .reason
        .as_deref()
        .unwrap_or("Cancelled by customer")
        .trim();
    sqlx::query(
        r#"
        UPDATE orders
           SET order_status = 'cancelled',
               cancelled_at = now(),
               updated_at = now()
         WHERE store_id = $1 AND id = $2
        "#,
    )
    .bind(scope.store_id().as_uuid())
    .bind(order_id.as_uuid())
    .execute(&mut *tx)
    .await
    .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;

    sqlx::query(
        r#"
        INSERT INTO order_status_events (
            id, store_id, order_id, dimension, from_status, to_status, actor_type, actor_id, note
        ) VALUES ($1, $2, $3, 'order', $4, 'cancelled', 'customer', $5, $6)
        "#,
    )
    .bind(Uuid::new_v4())
    .bind(scope.store_id().as_uuid())
    .bind(order_id.as_uuid())
    .bind(&order_status)
    .bind(profile.id.as_uuid())
    .bind(reason)
    .execute(&mut *tx)
    .await
    .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;

    tx.commit()
        .await
        .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;

    let cancelled = PgOrderRepository::get_order_by_id(&state.pool, scope, order_id)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;

    Ok((StatusCode::OK, Json(cancelled)))
}

pub(crate) async fn handle_storefront_request_my_return(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Path(order_id): Path<OrderId>,
    Json(body): Json<SelfReturnOrderBody>,
) -> Result<impl IntoResponse, HttpAppError> {
    let (scope, profile, _token) = extract_authenticated_customer(&state.pool, &headers)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;

    let owns: Option<(Uuid,)> = sqlx::query_as(
        r#"
        SELECT id
          FROM orders
         WHERE store_id = $1 AND id = $2
           AND (customer_id = $3 OR lower(customer_email) = $4)
        "#,
    )
    .bind(scope.store_id().as_uuid())
    .bind(order_id.as_uuid())
    .bind(profile.id.as_uuid())
    .bind(&profile.email)
    .fetch_optional(&state.pool)
    .await
    .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;

    if owns.is_none() {
        return Err(HttpAppError::from_domain(
            DomainError::NotFound {
                code: "ORDER_NOT_FOUND",
                message: "Order not found".to_string(),
            },
            trace.request_id,
        ));
    }

    let mut tx = state
        .pool
        .begin()
        .await
        .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;

    let created = PgInventoryRepository::create_return_request_in_tx(
        &mut tx,
        scope,
        ferqora_foundation::UserId::from_uuid(profile.id.as_uuid()),
        trace.request_id,
        None,
        &CreateReturnRequestInput {
            order_id,
            reason: body.reason,
            resolution_type: "refund".to_string(),
            lines: body
                .lines
                .into_iter()
                .map(|l| CreateReturnLineInput {
                    order_line_id: ferqora_foundation::OrderLineId::from_uuid(l.order_line_id),
                    quantity: u32::try_from(l.quantity.max(1)).unwrap_or(1),
                    location_id: None,
                })
                .collect(),
        },
    )
    .await
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    tx.commit()
        .await
        .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;

    Ok((StatusCode::CREATED, Json(created)))
}

pub(crate) async fn handle_storefront_my_store_credit(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Query(q): Query<StoreCreditCurrencyQuery>,
) -> Result<impl IntoResponse, HttpAppError> {
    let (scope, profile, _token) = extract_authenticated_customer(&state.pool, &headers)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let currency = match q.currency {
        Some(c) => c,
        None => {
            let store_ccy: String =
                sqlx::query_scalar("SELECT trim(default_currency) FROM stores WHERE id = $1")
                    .bind(scope.store_id().as_uuid())
                    .fetch_one(&state.pool)
                    .await
                    .map_err(|e| {
                        HttpAppError::from_domain(DomainError::from(e), trace.request_id)
                    })?;
            store_ccy.parse().unwrap_or(CurrencyCode::USD)
        }
    };
    let view =
        PgStoreCreditRepository::get_balance_and_entries(&state.pool, scope, profile.id, currency)
            .await
            .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    Ok((StatusCode::OK, Json(view)))
}

pub(crate) async fn handle_storefront_list_my_wishlist(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
) -> Result<impl IntoResponse, HttpAppError> {
    let (scope, profile, _token) = extract_authenticated_customer(&state.pool, &headers)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let items =
        PgCustomerPortalRepository::list_wishlist(&state.pool, scope.store_id(), profile.id)
            .await
            .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    Ok((StatusCode::OK, Json(serde_json::json!({ "items": items }))))
}

pub(crate) async fn handle_storefront_add_my_wishlist(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Json(body): Json<AddWishlistBody>,
) -> Result<impl IntoResponse, HttpAppError> {
    let (scope, profile, _token) = extract_authenticated_customer(&state.pool, &headers)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let id = PgCustomerPortalRepository::add_wishlist_item(
        &state.pool,
        scope.store_id(),
        profile.id,
        body.product_id,
        body.variant_id,
    )
    .await
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    Ok((
        StatusCode::CREATED,
        Json(serde_json::json!({ "id": id, "product_id": body.product_id })),
    ))
}

pub(crate) async fn handle_storefront_remove_my_wishlist(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Path(product_id): Path<ProductId>,
) -> Result<impl IntoResponse, HttpAppError> {
    let (scope, profile, _token) = extract_authenticated_customer(&state.pool, &headers)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    PgCustomerPortalRepository::remove_wishlist_item(
        &state.pool,
        scope.store_id(),
        profile.id,
        product_id,
    )
    .await
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    Ok(StatusCode::NO_CONTENT)
}

pub(crate) async fn handle_storefront_transfer_cart(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Path(cart_id): Path<CartId>,
) -> Result<impl IntoResponse, HttpAppError> {
    let (scope, profile, _token) = extract_authenticated_customer(&state.pool, &headers)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let raw_cart_token = extract_cart_token(&headers).ok_or_else(|| {
        HttpAppError::from_domain(
            DomainError::Unauthorized {
                code: "MISSING_CART_TOKEN",
                message: "X-Ferqora-Cart-Token header is required to transfer cart".to_string(),
            },
            trace.request_id,
        )
    })?;
    let token_hash = sha256_token_hex(raw_cart_token);
    let updated = sqlx::query(
        r#"
        UPDATE carts
           SET customer_id = $1, updated_at = now()
         WHERE store_id = $2
           AND id = $3
           AND access_token_sha256 = $4
           AND status = 'open'
        "#,
    )
    .bind(profile.id.as_uuid())
    .bind(scope.store_id().as_uuid())
    .bind(cart_id.as_uuid())
    .bind(&token_hash)
    .execute(&state.pool)
    .await
    .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;

    if updated.rows_affected() == 0 {
        return Err(HttpAppError::from_domain(
            DomainError::NotFound {
                code: "CART_NOT_FOUND",
                message: "Active cart not found or invalid cart token".to_string(),
            },
            trace.request_id,
        ));
    }

    Ok((
        StatusCode::OK,
        Json(serde_json::json!({
            "cart_id": cart_id,
            "customer_id": profile.id,
            "transferred": true,
        })),
    ))
}

// =============================================================================
// 3. ADMIN CUSTOMER CRM & CUSTOMER GROUPS
// =============================================================================

pub(crate) async fn handle_admin_create_customer(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Json(body): Json<AdminCreateCustomerInput>,
) -> Result<impl IntoResponse, HttpAppError> {
    let principal = extract_staff_principal(&state.pool, &headers)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let scope = RbacPolicyEnforcer::authorize_staff(
        &principal,
        principal.store_id(),
        PermissionScope::CustomersManage,
        Utc::now(),
    )
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let created = PgCustomerPortalRepository::admin_create_customer(
        &state.pool,
        scope,
        staff_user_id(&principal),
        trace.request_id,
        &body,
    )
    .await
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    Ok((StatusCode::CREATED, Json(created)))
}

pub(crate) async fn handle_admin_update_customer(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Path(customer_id): Path<CustomerId>,
    Json(body): Json<AdminUpdateCustomerInput>,
) -> Result<impl IntoResponse, HttpAppError> {
    let principal = extract_staff_principal(&state.pool, &headers)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let scope = RbacPolicyEnforcer::authorize_staff(
        &principal,
        principal.store_id(),
        PermissionScope::CustomersManage,
        Utc::now(),
    )
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let updated = PgCustomerPortalRepository::admin_update_customer(
        &state.pool,
        scope,
        staff_user_id(&principal),
        trace.request_id,
        customer_id,
        &body,
    )
    .await
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    Ok((StatusCode::OK, Json(updated)))
}

pub(crate) async fn handle_admin_list_customer_addresses(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Path(customer_id): Path<CustomerId>,
) -> Result<impl IntoResponse, HttpAppError> {
    let principal = extract_staff_principal(&state.pool, &headers)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let scope = RbacPolicyEnforcer::authorize_staff(
        &principal,
        principal.store_id(),
        PermissionScope::CustomersRead,
        Utc::now(),
    )
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let items =
        PgCustomerPortalRepository::list_addresses(&state.pool, scope.store_id(), customer_id)
            .await
            .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    Ok((StatusCode::OK, Json(serde_json::json!({ "items": items }))))
}

pub(crate) async fn handle_admin_create_customer_address(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Path(customer_id): Path<CustomerId>,
    Json(body): Json<UpsertCustomerAddressInput>,
) -> Result<impl IntoResponse, HttpAppError> {
    let principal = extract_staff_principal(&state.pool, &headers)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let scope = RbacPolicyEnforcer::authorize_staff(
        &principal,
        principal.store_id(),
        PermissionScope::CustomersManage,
        Utc::now(),
    )
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let created = PgCustomerPortalRepository::create_address(
        &state.pool,
        scope.store_id(),
        customer_id,
        &body,
    )
    .await
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    Ok((StatusCode::CREATED, Json(created)))
}

pub(crate) async fn handle_admin_delete_customer_address(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Path((customer_id, address_id)): Path<(CustomerId, Uuid)>,
) -> Result<impl IntoResponse, HttpAppError> {
    let principal = extract_staff_principal(&state.pool, &headers)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let scope = RbacPolicyEnforcer::authorize_staff(
        &principal,
        principal.store_id(),
        PermissionScope::CustomersManage,
        Utc::now(),
    )
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    PgCustomerPortalRepository::delete_address(
        &state.pool,
        scope.store_id(),
        customer_id,
        address_id,
    )
    .await
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    Ok(StatusCode::NO_CONTENT)
}

pub(crate) async fn handle_admin_list_customer_notes(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Path(customer_id): Path<CustomerId>,
) -> Result<impl IntoResponse, HttpAppError> {
    let principal = extract_staff_principal(&state.pool, &headers)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let scope = RbacPolicyEnforcer::authorize_staff(
        &principal,
        principal.store_id(),
        PermissionScope::CustomersRead,
        Utc::now(),
    )
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let items = PgCustomerPortalRepository::list_notes(&state.pool, scope.store_id(), customer_id)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    Ok((StatusCode::OK, Json(serde_json::json!({ "items": items }))))
}

pub(crate) async fn handle_admin_add_customer_note(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Path(customer_id): Path<CustomerId>,
    Json(body): Json<AddCustomerNoteBody>,
) -> Result<impl IntoResponse, HttpAppError> {
    let principal = extract_staff_principal(&state.pool, &headers)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let scope = RbacPolicyEnforcer::authorize_staff(
        &principal,
        principal.store_id(),
        PermissionScope::CustomersManage,
        Utc::now(),
    )
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let note = PgCustomerPortalRepository::add_note(
        &state.pool,
        scope,
        staff_user_id(&principal),
        customer_id,
        &body.body,
    )
    .await
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    Ok((StatusCode::CREATED, Json(note)))
}

pub(crate) async fn handle_admin_delete_customer_note(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Path((customer_id, note_id)): Path<(CustomerId, Uuid)>,
) -> Result<impl IntoResponse, HttpAppError> {
    let principal = extract_staff_principal(&state.pool, &headers)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let scope = RbacPolicyEnforcer::authorize_staff(
        &principal,
        principal.store_id(),
        PermissionScope::CustomersManage,
        Utc::now(),
    )
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    PgCustomerPortalRepository::delete_note(&state.pool, scope.store_id(), customer_id, note_id)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    Ok(StatusCode::NO_CONTENT)
}

pub(crate) async fn handle_admin_list_customer_groups(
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
        PermissionScope::CustomersRead,
        Utc::now(),
    )
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let items = PgCustomerPortalRepository::list_groups(&state.pool, scope.store_id())
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    Ok((StatusCode::OK, Json(serde_json::json!({ "items": items }))))
}

pub(crate) async fn handle_admin_create_customer_group(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Json(body): Json<CreateCustomerGroupBody>,
) -> Result<impl IntoResponse, HttpAppError> {
    let principal = extract_staff_principal(&state.pool, &headers)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let scope = RbacPolicyEnforcer::authorize_staff(
        &principal,
        principal.store_id(),
        PermissionScope::CustomersManage,
        Utc::now(),
    )
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let group = PgCustomerPortalRepository::create_group(
        &state.pool,
        scope.store_id(),
        &body.code,
        &body.name,
    )
    .await
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    Ok((StatusCode::CREATED, Json(group)))
}

pub(crate) async fn handle_admin_update_customer_group(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Path(group_id): Path<Uuid>,
    Json(body): Json<UpdateCustomerGroupBody>,
) -> Result<impl IntoResponse, HttpAppError> {
    let principal = extract_staff_principal(&state.pool, &headers)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let scope = RbacPolicyEnforcer::authorize_staff(
        &principal,
        principal.store_id(),
        PermissionScope::CustomersManage,
        Utc::now(),
    )
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let group = PgCustomerPortalRepository::update_group(
        &state.pool,
        scope.store_id(),
        group_id,
        &body.name,
    )
    .await
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    Ok((StatusCode::OK, Json(group)))
}

pub(crate) async fn handle_admin_delete_customer_group(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Path(group_id): Path<Uuid>,
) -> Result<impl IntoResponse, HttpAppError> {
    let principal = extract_staff_principal(&state.pool, &headers)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let scope = RbacPolicyEnforcer::authorize_staff(
        &principal,
        principal.store_id(),
        PermissionScope::CustomersManage,
        Utc::now(),
    )
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    PgCustomerPortalRepository::delete_group(&state.pool, scope.store_id(), group_id)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    Ok(StatusCode::NO_CONTENT)
}

pub(crate) async fn handle_admin_add_group_member(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Path(group_id): Path<Uuid>,
    Json(body): Json<GroupMemberBody>,
) -> Result<impl IntoResponse, HttpAppError> {
    let principal = extract_staff_principal(&state.pool, &headers)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let scope = RbacPolicyEnforcer::authorize_staff(
        &principal,
        principal.store_id(),
        PermissionScope::CustomersManage,
        Utc::now(),
    )
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    PgCustomerPortalRepository::add_customer_to_group(
        &state.pool,
        scope.store_id(),
        group_id,
        body.customer_id,
    )
    .await
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    Ok((
        StatusCode::CREATED,
        Json(serde_json::json!({ "group_id": group_id, "customer_id": body.customer_id })),
    ))
}

pub(crate) async fn handle_admin_remove_group_member(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Path((group_id, customer_id)): Path<(Uuid, CustomerId)>,
) -> Result<impl IntoResponse, HttpAppError> {
    let principal = extract_staff_principal(&state.pool, &headers)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let scope = RbacPolicyEnforcer::authorize_staff(
        &principal,
        principal.store_id(),
        PermissionScope::CustomersManage,
        Utc::now(),
    )
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    PgCustomerPortalRepository::remove_customer_from_group(
        &state.pool,
        scope.store_id(),
        group_id,
        customer_id,
    )
    .await
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    Ok(StatusCode::NO_CONTENT)
}
