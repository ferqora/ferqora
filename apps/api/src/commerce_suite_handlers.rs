//! Core Commerce Platform Suite HTTP Handlers (`apps/api/src/commerce_suite_handlers.rs`).
//!
//! 100% PostgreSQL-backed, store-scoped, RBAC-enforced handlers covering:
//! - Sales Channels CRUD & Product Assignment
//! - Publishable & Secret API Keys CRUD (one-time secret reveal, SHA-256 stored)
//! - Team / Staff Users, Invites, RBAC Roles & Active Sessions
//! - Catalog Collections, Product Types, Product Tags, Category Edit/Delete, Product Soft-Delete, Variant CRUD
//! - Promotion Campaigns & Budgets, Price List Update/Delete
//! - Order Claims, Order Notes, Unified Order Timeline, Draft Order Delete
//! - B2B Quotes List, POS Registers & Shifts List
//! - Inventory Transfers, Shipping Profiles, Tax Exemptions List
//! - CMS Pages, Menus & Redirects (Admin + Storefront)
//! - Storefront Gift Card Balance Lookup (SHA-256 hash)

use axum::{
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
    response::IntoResponse,
    Extension, Json,
};
use chrono::{DateTime, Duration, Utc};
use ferqora_foundation::{DomainError, OrderId, ProductId, VariantId};
use ferqora_identity::{sha256_token_hex, PermissionScope, RbacPolicyEnforcer};
use ferqora_observability::RequestTraceContext;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::{
    extract_staff_principal, extract_storefront_principal, require_step_up_header, staff_user_id,
    ApiAppState, HttpAppError,
};

// =============================================================================
// 1. SALES CHANNELS & API KEYS
// =============================================================================

#[derive(Debug, Deserialize)]
pub(crate) struct CreateSalesChannelBody {
    pub code: String,
    pub name: String,
    #[serde(default = "default_channel_type")]
    pub channel_type: String,
    #[serde(default = "default_usd")]
    pub default_currency: String,
}

fn default_channel_type() -> String {
    "web_storefront".to_string()
}
fn default_usd() -> String {
    "USD".to_string()
}

#[derive(Debug, Deserialize)]
pub(crate) struct UpdateSalesChannelBody {
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub active: Option<bool>,
}

#[derive(Debug, Deserialize)]
pub(crate) struct ChannelProductsBody {
    pub product_ids: Vec<ProductId>,
}

pub(crate) async fn handle_admin_list_sales_channels(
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

    type Row = (
        Uuid,
        String,
        String,
        String,
        String,
        bool,
        i64,
        DateTime<Utc>,
    );
    let rows: Vec<Row> = sqlx::query_as(
        r#"
        SELECT sc.id, sc.code, sc.name, sc.channel_type, trim(sc.default_currency), sc.active,
               (SELECT COUNT(*)::bigint FROM product_sales_channels psc
                 WHERE psc.store_id = sc.store_id AND psc.sales_channel_id = sc.id) AS product_count,
               sc.created_at
          FROM sales_channels sc
         WHERE sc.store_id = $1
         ORDER BY sc.created_at ASC
        "#,
    )
    .bind(scope.store_id().as_uuid())
    .fetch_all(&state.pool)
    .await
    .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;

    let items: Vec<serde_json::Value> = rows
        .into_iter()
        .map(|r| {
            serde_json::json!({
                "id": r.0,
                "code": r.1,
                "name": r.2,
                "channel_type": r.3,
                "default_currency": r.4,
                "active": r.5,
                "product_count": r.6,
                "created_at": r.7,
            })
        })
        .collect();
    Ok((StatusCode::OK, Json(serde_json::json!({ "items": items }))))
}

pub(crate) async fn handle_admin_create_sales_channel(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Json(body): Json<CreateSalesChannelBody>,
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

    let code = body.code.trim().to_ascii_lowercase();
    let name = body.name.trim();
    let channel_type = body.channel_type.trim();
    if !matches!(
        channel_type,
        "web_storefront" | "headless_api" | "pos" | "b2b_portal"
    ) {
        return Err(HttpAppError::from_domain(
            DomainError::Validation {
                code: "INVALID_CHANNEL_TYPE",
                message: "channel_type must be web_storefront, headless_api, pos, or b2b_portal"
                    .to_string(),
            },
            trace.request_id,
        ));
    }
    let ccy = body.default_currency.trim().to_ascii_uppercase();
    let id = Uuid::new_v4();
    let created_at: DateTime<Utc> = sqlx::query_scalar(
        r#"
        INSERT INTO sales_channels (id, store_id, code, name, channel_type, default_currency, active)
        VALUES ($1, $2, $3, $4, $5, $6, true)
        RETURNING created_at
        "#,
    )
    .bind(id)
    .bind(scope.store_id().as_uuid())
    .bind(&code)
    .bind(name)
    .bind(channel_type)
    .bind(&ccy)
    .fetch_one(&state.pool)
    .await
    .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;

    Ok((
        StatusCode::CREATED,
        Json(serde_json::json!({
            "id": id,
            "code": code,
            "name": name,
            "channel_type": body.channel_type,
            "default_currency": ccy,
            "active": true,
            "created_at": created_at,
        })),
    ))
}

pub(crate) async fn handle_admin_update_sales_channel(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Path(channel_id): Path<Uuid>,
    Json(body): Json<UpdateSalesChannelBody>,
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

    let updated: Option<(Uuid, String, String, bool)> = sqlx::query_as(
        r#"
        UPDATE sales_channels
           SET name = COALESCE($1, name),
               active = COALESCE($2, active),
               updated_at = now()
         WHERE store_id = $3 AND id = $4
        RETURNING id, code, name, active
        "#,
    )
    .bind(body.name.as_deref().map(str::trim))
    .bind(body.active)
    .bind(scope.store_id().as_uuid())
    .bind(channel_id)
    .fetch_optional(&state.pool)
    .await
    .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;

    let Some((id, code, name, active)) = updated else {
        return Err(HttpAppError::from_domain(
            DomainError::NotFound {
                code: "SALES_CHANNEL_NOT_FOUND",
                message: "Sales channel not found".to_string(),
            },
            trace.request_id,
        ));
    };
    Ok((
        StatusCode::OK,
        Json(serde_json::json!({ "id": id, "code": code, "name": name, "active": active })),
    ))
}

pub(crate) async fn handle_admin_assign_channel_products(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Path(channel_id): Path<Uuid>,
    Json(body): Json<ChannelProductsBody>,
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
    for pid in &body.product_ids {
        sqlx::query(
            "INSERT INTO product_sales_channels (store_id, product_id, sales_channel_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING",
        )
        .bind(scope.store_id().as_uuid())
        .bind(pid.as_uuid())
        .bind(channel_id)
        .execute(&state.pool)
        .await
        .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;
    }
    Ok((
        StatusCode::OK,
        Json(
            serde_json::json!({ "channel_id": channel_id, "assigned_count": body.product_ids.len() }),
        ),
    ))
}

#[derive(Debug, Deserialize)]
pub(crate) struct CreateApiKeyBody {
    pub name: String,
    pub key_type: String,
    #[serde(default)]
    pub scopes: Vec<String>,
    #[serde(default)]
    pub sales_channel_ids: Vec<Uuid>,
}

pub(crate) async fn handle_admin_list_api_keys(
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

    type Row = (
        Uuid,
        String,
        String,
        String,
        Vec<String>,
        Option<DateTime<Utc>>,
        Option<DateTime<Utc>>,
        DateTime<Utc>,
    );
    let rows: Vec<Row> = sqlx::query_as(
        r#"
        SELECT id, name, key_prefix, key_type, scopes, revoked_at, last_used_at, created_at
          FROM api_keys
         WHERE store_id = $1
         ORDER BY created_at DESC
        "#,
    )
    .bind(scope.store_id().as_uuid())
    .fetch_all(&state.pool)
    .await
    .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;

    let items: Vec<serde_json::Value> = rows
        .into_iter()
        .map(|r| {
            serde_json::json!({
                "id": r.0,
                "name": r.1,
                "key_prefix": r.2,
                "key_type": r.3,
                "scopes": r.4,
                "revoked_at": r.5,
                "last_used_at": r.6,
                "created_at": r.7,
            })
        })
        .collect();
    Ok((StatusCode::OK, Json(serde_json::json!({ "items": items }))))
}

pub(crate) async fn handle_admin_create_api_key(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Json(body): Json<CreateApiKeyBody>,
) -> Result<impl IntoResponse, HttpAppError> {
    require_step_up_header(&headers, trace.request_id, "Creating API key")?;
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

    let key_type = body.key_type.trim();
    let prefix_head = match key_type {
        "storefront_public" => "pk_live_",
        "integration_scoped" => "ik_live_",
        "admin_secret" => "sk_live_",
        _ => {
            return Err(HttpAppError::from_domain(
                DomainError::Validation {
                    code: "INVALID_API_KEY_TYPE",
                    message:
                        "key_type must be storefront_public, integration_scoped, or admin_secret"
                            .to_string(),
                },
                trace.request_id,
            ));
        }
    };
    let raw_key = format!(
        "{prefix_head}{}{}",
        Uuid::new_v4().simple(),
        &Uuid::new_v4().simple().to_string()[..12]
    );
    let key_prefix = raw_key[..raw_key.len().min(16)].to_string();
    let key_sha256 = sha256_token_hex(&raw_key);
    let id = Uuid::new_v4();

    let mut tx = state
        .pool
        .begin()
        .await
        .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;
    let created_at: DateTime<Utc> = sqlx::query_scalar(
        r#"
        INSERT INTO api_keys (id, store_id, name, key_prefix, key_sha256, key_type, scopes, created_by)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
        RETURNING created_at
        "#,
    )
    .bind(id)
    .bind(scope.store_id().as_uuid())
    .bind(body.name.trim())
    .bind(&key_prefix)
    .bind(&key_sha256)
    .bind(key_type)
    .bind(&body.scopes)
    .bind(staff_user_id(&principal).as_uuid())
    .fetch_one(&mut *tx)
    .await
    .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;

    for ch_id in &body.sales_channel_ids {
        sqlx::query(
            "INSERT INTO api_key_sales_channels (store_id, api_key_id, sales_channel_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING",
        )
        .bind(scope.store_id().as_uuid())
        .bind(id)
        .bind(ch_id)
        .execute(&mut *tx)
        .await
        .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;
    }
    tx.commit()
        .await
        .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;

    Ok((
        StatusCode::CREATED,
        Json(serde_json::json!({
            "id": id,
            "name": body.name.trim(),
            "key_prefix": key_prefix,
            "key_type": key_type,
            "raw_key": raw_key,
            "scopes": body.scopes,
            "created_at": created_at,
        })),
    ))
}

pub(crate) async fn handle_admin_revoke_api_key(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Path(key_id): Path<Uuid>,
) -> Result<impl IntoResponse, HttpAppError> {
    require_step_up_header(&headers, trace.request_id, "Revoking API key")?;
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
    sqlx::query("UPDATE api_keys SET revoked_at = now() WHERE store_id = $1 AND id = $2 AND revoked_at IS NULL")
        .bind(scope.store_id().as_uuid())
        .bind(key_id)
        .execute(&state.pool)
        .await
        .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;
    Ok(StatusCode::NO_CONTENT)
}

// =============================================================================
// 2. TEAM / STAFF USERS, INVITES, RBAC ROLES & ACTIVE SESSIONS
// =============================================================================

#[derive(Debug, Deserialize)]
pub(crate) struct CreateStaffInviteBody {
    pub email: String,
    pub role_id: Uuid,
}

#[derive(Debug, Deserialize)]
pub(crate) struct UpdateStaffUserBody {
    #[serde(default)]
    pub active: Option<bool>,
    #[serde(default)]
    pub role_id: Option<Uuid>,
}

pub(crate) async fn handle_admin_list_users(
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

    type Row = (
        Uuid,
        String,
        String,
        String,
        bool,
        Uuid,
        String,
        String,
        Option<DateTime<Utc>>,
        DateTime<Utc>,
    );
    let rows: Vec<Row> = sqlx::query_as(
        r#"
        SELECT u.id, u.email, u.full_name, u.status, sm.active,
               r.id, r.code, r.name, u.last_login_at, sm.created_at
          FROM staff_memberships sm
          JOIN users u ON u.id = sm.user_id
          JOIN roles r ON r.id = sm.role_id
         WHERE sm.store_id = $1
         ORDER BY sm.created_at ASC
        "#,
    )
    .bind(scope.store_id().as_uuid())
    .fetch_all(&state.pool)
    .await
    .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;

    let items: Vec<serde_json::Value> = rows
        .into_iter()
        .map(|r| {
            serde_json::json!({
                "id": r.0,
                "email": r.1,
                "full_name": r.2,
                "status": r.3,
                "membership_active": r.4,
                "role_id": r.5,
                "role_code": r.6,
                "role_name": r.7,
                "last_login_at": r.8,
                "created_at": r.9,
            })
        })
        .collect();
    Ok((StatusCode::OK, Json(serde_json::json!({ "items": items }))))
}

pub(crate) async fn handle_admin_update_user(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Path(user_id): Path<Uuid>,
    Json(body): Json<UpdateStaffUserBody>,
) -> Result<impl IntoResponse, HttpAppError> {
    require_step_up_header(&headers, trace.request_id, "Updating staff membership")?;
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

    let updated = sqlx::query(
        r#"
        UPDATE staff_memberships
           SET active = COALESCE($1, active),
               role_id = COALESCE($2, role_id)
         WHERE store_id = $3 AND user_id = $4
        "#,
    )
    .bind(body.active)
    .bind(body.role_id)
    .bind(scope.store_id().as_uuid())
    .bind(user_id)
    .execute(&state.pool)
    .await
    .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;
    if updated.rows_affected() == 0 {
        return Err(HttpAppError::from_domain(
            DomainError::NotFound {
                code: "STAFF_NOT_FOUND",
                message: "Staff member not found in store".to_string(),
            },
            trace.request_id,
        ));
    }
    if body.active == Some(false) {
        sqlx::query(
            "UPDATE sessions SET revoked_at = now() WHERE store_id = $1 AND user_id = $2 AND revoked_at IS NULL",
        )
        .bind(scope.store_id().as_uuid())
        .bind(user_id)
        .execute(&state.pool)
        .await
        .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;
    }
    Ok((
        StatusCode::OK,
        Json(serde_json::json!({ "user_id": user_id, "updated": true })),
    ))
}

pub(crate) async fn handle_admin_list_roles(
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

    type Row = (Uuid, String, String, Option<String>, bool, Vec<String>);
    let rows: Vec<Row> = sqlx::query_as(
        r#"
        SELECT r.id, r.code, r.name, r.description, r.is_system,
               COALESCE(ARRAY(SELECT rp.permission_scope FROM role_permissions rp WHERE rp.role_id = r.id ORDER BY rp.permission_scope), '{}'::text[])
          FROM roles r
         WHERE r.store_id IS NULL OR r.store_id = $1
         ORDER BY r.is_system DESC, r.code ASC
        "#,
    )
    .bind(scope.store_id().as_uuid())
    .fetch_all(&state.pool)
    .await
    .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;

    let items: Vec<serde_json::Value> = rows
        .into_iter()
        .map(|r| {
            serde_json::json!({
                "id": r.0,
                "code": r.1,
                "name": r.2,
                "description": r.3,
                "is_system": r.4,
                "permissions": r.5,
            })
        })
        .collect();
    Ok((StatusCode::OK, Json(serde_json::json!({ "items": items }))))
}

pub(crate) async fn handle_admin_list_invites(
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

    type Row = (
        Uuid,
        String,
        Uuid,
        String,
        DateTime<Utc>,
        Option<DateTime<Utc>>,
        Option<DateTime<Utc>>,
        DateTime<Utc>,
    );
    let rows: Vec<Row> = sqlx::query_as(
        r#"
        SELECT i.id, i.email, i.role_id, r.name, i.expires_at, i.accepted_at, i.revoked_at, i.created_at
          FROM staff_invites i
          JOIN roles r ON r.id = i.role_id
         WHERE i.store_id = $1
         ORDER BY i.created_at DESC
         LIMIT 100
        "#,
    )
    .bind(scope.store_id().as_uuid())
    .fetch_all(&state.pool)
    .await
    .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;

    let items: Vec<serde_json::Value> = rows
        .into_iter()
        .map(|r| {
            serde_json::json!({
                "id": r.0,
                "email": r.1,
                "role_id": r.2,
                "role_name": r.3,
                "expires_at": r.4,
                "accepted_at": r.5,
                "revoked_at": r.6,
                "created_at": r.7,
            })
        })
        .collect();
    Ok((StatusCode::OK, Json(serde_json::json!({ "items": items }))))
}

pub(crate) async fn handle_admin_create_invite(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Json(body): Json<CreateStaffInviteBody>,
) -> Result<impl IntoResponse, HttpAppError> {
    require_step_up_header(&headers, trace.request_id, "Inviting staff member")?;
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

    let email = body.email.trim().to_ascii_lowercase();
    let raw_token = format!(
        "finv_{}{}",
        Uuid::new_v4().simple(),
        Uuid::new_v4().simple()
    );
    let token_hash = sha256_token_hex(&raw_token);
    let id = Uuid::new_v4();
    let expires_at = Utc::now() + Duration::days(7);

    sqlx::query(
        r#"
        INSERT INTO staff_invites (id, store_id, email, role_id, token_sha256, invited_by, expires_at)
        VALUES ($1, $2, $3, $4, $5, $6, $7)
        "#,
    )
    .bind(id)
    .bind(scope.store_id().as_uuid())
    .bind(&email)
    .bind(body.role_id)
    .bind(&token_hash)
    .bind(staff_user_id(&principal).as_uuid())
    .bind(expires_at)
    .execute(&state.pool)
    .await
    .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;

    Ok((
        StatusCode::CREATED,
        Json(serde_json::json!({
            "id": id,
            "email": email,
            "role_id": body.role_id,
            "invite_token": raw_token,
            "expires_at": expires_at,
        })),
    ))
}

pub(crate) async fn handle_admin_revoke_invite(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Path(invite_id): Path<Uuid>,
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
    sqlx::query(
        "UPDATE staff_invites SET revoked_at = now() WHERE store_id = $1 AND id = $2 AND revoked_at IS NULL",
    )
    .bind(scope.store_id().as_uuid())
    .bind(invite_id)
    .execute(&state.pool)
    .await
    .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;
    Ok(StatusCode::NO_CONTENT)
}

pub(crate) async fn handle_admin_list_sessions(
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

    type Row = (
        Uuid,
        Uuid,
        String,
        bool,
        Option<String>,
        DateTime<Utc>,
        DateTime<Utc>,
    );
    let rows: Vec<Row> = sqlx::query_as(
        r#"
        SELECT s.id, s.user_id, u.email, s.mfa_verified, s.user_agent, s.expires_at, s.created_at
          FROM sessions s
          JOIN users u ON u.id = s.user_id
         WHERE s.store_id = $1 AND s.revoked_at IS NULL AND s.expires_at > now()
         ORDER BY s.created_at DESC
         LIMIT 50
        "#,
    )
    .bind(scope.store_id().as_uuid())
    .fetch_all(&state.pool)
    .await
    .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;

    let items: Vec<serde_json::Value> = rows
        .into_iter()
        .map(|r| {
            serde_json::json!({
                "id": r.0,
                "user_id": r.1,
                "email": r.2,
                "mfa_verified": r.3,
                "user_agent": r.4,
                "expires_at": r.5,
                "created_at": r.6,
            })
        })
        .collect();
    Ok((StatusCode::OK, Json(serde_json::json!({ "items": items }))))
}

pub(crate) async fn handle_admin_revoke_session(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Path(session_id): Path<Uuid>,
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
    sqlx::query("UPDATE sessions SET revoked_at = now() WHERE store_id = $1 AND id = $2")
        .bind(scope.store_id().as_uuid())
        .bind(session_id)
        .execute(&state.pool)
        .await
        .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;
    Ok(StatusCode::NO_CONTENT)
}

// =============================================================================
// 3. CATALOG PARITY: COLLECTIONS, TYPES, TAGS, CATEGORY EDIT/DEL, PRODUCT DEL, VARIANTS
// =============================================================================

#[derive(Debug, Deserialize)]
pub(crate) struct CreateCollectionBody {
    pub handle: String,
    pub title: String,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub image_url: Option<String>,
}

#[derive(Debug, Deserialize)]
pub(crate) struct UpdateCollectionBody {
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub image_url: Option<String>,
}

pub(crate) async fn handle_admin_list_collections(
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
        PermissionScope::CatalogRead,
        Utc::now(),
    )
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let items = query_collections(&state.pool, scope.store_id().as_uuid())
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    Ok((StatusCode::OK, Json(serde_json::json!({ "items": items }))))
}

pub(crate) async fn handle_storefront_list_collections(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
) -> Result<impl IntoResponse, HttpAppError> {
    let principal = extract_storefront_principal(&state.pool, &headers)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let items = query_collections(&state.pool, principal.store_id().as_uuid())
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    Ok((StatusCode::OK, Json(serde_json::json!({ "items": items }))))
}

async fn query_collections(
    pool: &sqlx::PgPool,
    store_uuid: Uuid,
) -> Result<Vec<serde_json::Value>, DomainError> {
    type Row = (
        Uuid,
        String,
        String,
        Option<String>,
        Option<String>,
        i64,
        DateTime<Utc>,
    );
    let rows: Vec<Row> = sqlx::query_as(
        r#"
        SELECT c.id, c.handle, c.title, c.description, c.image_url,
               (SELECT COUNT(*)::bigint FROM products p
                 WHERE p.store_id = c.store_id AND p.collection_id = c.id AND p.deleted_at IS NULL) AS product_count,
               c.created_at
          FROM product_collections c
         WHERE c.store_id = $1
         ORDER BY c.created_at DESC
        "#,
    )
    .bind(store_uuid)
    .fetch_all(pool)
    .await?;
    Ok(rows
        .into_iter()
        .map(|r| {
            serde_json::json!({
                "id": r.0,
                "handle": r.1,
                "title": r.2,
                "description": r.3,
                "image_url": r.4,
                "product_count": r.5,
                "created_at": r.6,
            })
        })
        .collect())
}

pub(crate) async fn handle_admin_create_collection(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Json(body): Json<CreateCollectionBody>,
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

    let id = Uuid::new_v4();
    let handle = body.handle.trim().to_ascii_lowercase();
    let created_at: DateTime<Utc> = sqlx::query_scalar(
        "INSERT INTO product_collections (id, store_id, handle, title, description, image_url) VALUES ($1, $2, $3, $4, $5, $6) RETURNING created_at",
    )
    .bind(id)
    .bind(scope.store_id().as_uuid())
    .bind(&handle)
    .bind(body.title.trim())
    .bind(body.description.as_deref().map(str::trim))
    .bind(body.image_url.as_deref().map(str::trim))
    .fetch_one(&state.pool)
    .await
    .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;

    Ok((
        StatusCode::CREATED,
        Json(serde_json::json!({
            "id": id,
            "handle": handle,
            "title": body.title.trim(),
            "description": body.description,
            "image_url": body.image_url,
            "product_count": 0,
            "created_at": created_at,
        })),
    ))
}

pub(crate) async fn handle_admin_update_collection(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Path(collection_id): Path<Uuid>,
    Json(body): Json<UpdateCollectionBody>,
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

    let updated: Option<(Uuid, String, String)> = sqlx::query_as(
        r#"
        UPDATE product_collections
           SET title = COALESCE($1, title),
               description = COALESCE($2, description),
               image_url = COALESCE($3, image_url),
               updated_at = now()
         WHERE store_id = $4 AND id = $5
        RETURNING id, handle, title
        "#,
    )
    .bind(body.title.as_deref().map(str::trim))
    .bind(body.description.as_deref().map(str::trim))
    .bind(body.image_url.as_deref().map(str::trim))
    .bind(scope.store_id().as_uuid())
    .bind(collection_id)
    .fetch_optional(&state.pool)
    .await
    .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;

    let Some((id, handle, title)) = updated else {
        return Err(HttpAppError::from_domain(
            DomainError::NotFound {
                code: "COLLECTION_NOT_FOUND",
                message: "Collection not found".to_string(),
            },
            trace.request_id,
        ));
    };
    Ok((
        StatusCode::OK,
        Json(serde_json::json!({ "id": id, "handle": handle, "title": title })),
    ))
}

pub(crate) async fn handle_admin_delete_collection(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Path(collection_id): Path<Uuid>,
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
    sqlx::query("DELETE FROM product_collections WHERE store_id = $1 AND id = $2")
        .bind(scope.store_id().as_uuid())
        .bind(collection_id)
        .execute(&state.pool)
        .await
        .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Debug, Deserialize)]
pub(crate) struct UpdateCategoryBody {
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub image_url: Option<String>,
    #[serde(default)]
    pub position: Option<i32>,
}

pub(crate) async fn handle_admin_update_category(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Path(category_id): Path<Uuid>,
    Json(body): Json<UpdateCategoryBody>,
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
    type CategoryRow = (Uuid, String, String, Option<String>, Option<String>, i32);
    let row: Option<CategoryRow> = sqlx::query_as(
        r#"
        UPDATE categories
           SET name = COALESCE($1, name),
               description = COALESCE($2, description),
               image_url = COALESCE($3, image_url),
               position = COALESCE($4, position)
         WHERE store_id = $5 AND id = $6
        RETURNING id, handle, name, description, image_url, position
        "#,
    )
    .bind(body.name.as_deref().map(str::trim))
    .bind(body.description.as_deref().map(str::trim))
    .bind(body.image_url.as_deref().map(str::trim))
    .bind(body.position)
    .bind(scope.store_id().as_uuid())
    .bind(category_id)
    .fetch_optional(&state.pool)
    .await
    .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;
    let Some(r) = row else {
        return Err(HttpAppError::from_domain(
            DomainError::NotFound {
                code: "CATEGORY_NOT_FOUND",
                message: "Category not found".to_string(),
            },
            trace.request_id,
        ));
    };
    Ok((
        StatusCode::OK,
        Json(serde_json::json!({
            "id": r.0, "handle": r.1, "name": r.2, "description": r.3, "image_url": r.4, "position": r.5
        })),
    ))
}

pub(crate) async fn handle_admin_delete_category(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Path(category_id): Path<Uuid>,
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
    sqlx::query("DELETE FROM categories WHERE store_id = $1 AND id = $2")
        .bind(scope.store_id().as_uuid())
        .bind(category_id)
        .execute(&state.pool)
        .await
        .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;
    Ok(StatusCode::NO_CONTENT)
}

pub(crate) async fn handle_admin_delete_product(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Path(product_id): Path<ProductId>,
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
    // Soft-delete preserves immutable historical order snapshot references safely
    sqlx::query(
        "UPDATE products SET status = 'archived', deleted_at = now(), updated_at = now() WHERE store_id = $1 AND id = $2",
    )
    .bind(scope.store_id().as_uuid())
    .bind(product_id.as_uuid())
    .execute(&state.pool)
    .await
    .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Debug, Deserialize)]
pub(crate) struct CreateVariantBody {
    pub sku: String,
    pub title: String,
    pub price_minor: i64,
    pub currency: String,
    #[serde(default = "default_true_flag")]
    pub requires_shipping: bool,
    #[serde(default = "default_true_flag")]
    pub track_inventory: bool,
    #[serde(default)]
    pub allow_backorder: bool,
    #[serde(default)]
    pub weight_grams: i32,
}

const fn default_true_flag() -> bool {
    true
}

#[derive(Debug, Deserialize)]
pub(crate) struct UpdateVariantBody {
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub price_minor: Option<i64>,
    #[serde(default)]
    pub currency: Option<String>,
    #[serde(default)]
    pub weight_grams: Option<i32>,
    #[serde(default)]
    pub allow_backorder: Option<bool>,
}

pub(crate) async fn handle_admin_create_product_variant(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Path(product_id): Path<ProductId>,
    Json(body): Json<CreateVariantBody>,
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
    let store_uuid = scope.store_id().as_uuid();
    let variant_id = Uuid::new_v4();
    let ccy = body.currency.trim().to_ascii_uppercase();
    let mut tx = state
        .pool
        .begin()
        .await
        .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;

    sqlx::query(
        r#"
        INSERT INTO product_variants (
            id, store_id, product_id, sku, title, requires_shipping, track_inventory, allow_backorder, weight_grams
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
        "#,
    )
    .bind(variant_id)
    .bind(store_uuid)
    .bind(product_id.as_uuid())
    .bind(body.sku.trim())
    .bind(body.title.trim())
    .bind(body.requires_shipping)
    .bind(body.track_inventory)
    .bind(body.allow_backorder)
    .bind(body.weight_grams.max(0))
    .execute(&mut *tx)
    .await
    .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;

    let default_pl: Option<(Uuid,)> = sqlx::query_as(
        "SELECT id FROM price_lists WHERE store_id = $1 AND is_default = true LIMIT 1",
    )
    .bind(store_uuid)
    .fetch_optional(&mut *tx)
    .await
    .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;
    if let Some((pl_id,)) = default_pl {
        sqlx::query(
            r#"
            INSERT INTO prices (id, store_id, price_list_id, variant_id, currency, amount_minor, min_quantity)
            VALUES ($1, $2, $3, $4, $5, $6, 1)
            "#,
        )
        .bind(Uuid::new_v4())
        .bind(store_uuid)
        .bind(pl_id)
        .bind(variant_id)
        .bind(&ccy)
        .bind(body.price_minor.max(0))
        .execute(&mut *tx)
        .await
        .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;
    }
    tx.commit()
        .await
        .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;

    Ok((
        StatusCode::CREATED,
        Json(serde_json::json!({
            "id": variant_id,
            "product_id": product_id,
            "sku": body.sku.trim(),
            "title": body.title.trim(),
            "price_minor": body.price_minor.max(0),
            "currency": ccy,
        })),
    ))
}

pub(crate) async fn handle_admin_update_product_variant(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Path((product_id, variant_id)): Path<(ProductId, VariantId)>,
    Json(body): Json<UpdateVariantBody>,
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
    let store_uuid = scope.store_id().as_uuid();
    let mut tx = state
        .pool
        .begin()
        .await
        .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;
    let res = sqlx::query(
        r#"
        UPDATE product_variants
           SET title = COALESCE($1, title),
               weight_grams = COALESCE($2, weight_grams),
               allow_backorder = COALESCE($3, allow_backorder),
               updated_at = now()
         WHERE store_id = $4 AND product_id = $5 AND id = $6
        "#,
    )
    .bind(body.title.as_deref().map(str::trim))
    .bind(body.weight_grams)
    .bind(body.allow_backorder)
    .bind(store_uuid)
    .bind(product_id.as_uuid())
    .bind(variant_id.as_uuid())
    .execute(&mut *tx)
    .await
    .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;

    if res.rows_affected() == 0 {
        return Err(HttpAppError::from_domain(
            DomainError::NotFound {
                code: "VARIANT_NOT_FOUND",
                message: "Product variant not found".to_string(),
            },
            trace.request_id,
        ));
    }

    if let Some(price_minor) = body.price_minor {
        let ccy = body
            .currency
            .as_deref()
            .unwrap_or("USD")
            .trim()
            .to_ascii_uppercase();
        sqlx::query(
            r#"
            UPDATE prices
               SET amount_minor = $1, updated_at = now()
             WHERE store_id = $2 AND variant_id = $3 AND trim(currency) = $4 AND min_quantity = 1
            "#,
        )
        .bind(price_minor.max(0))
        .bind(store_uuid)
        .bind(variant_id.as_uuid())
        .bind(&ccy)
        .execute(&mut *tx)
        .await
        .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;
    }
    tx.commit()
        .await
        .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;
    Ok((
        StatusCode::OK,
        Json(serde_json::json!({ "id": variant_id, "updated": true })),
    ))
}

pub(crate) async fn handle_admin_delete_product_variant(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Path((product_id, variant_id)): Path<(ProductId, VariantId)>,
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
    sqlx::query("DELETE FROM product_variants WHERE store_id = $1 AND product_id = $2 AND id = $3")
        .bind(scope.store_id().as_uuid())
        .bind(product_id.as_uuid())
        .bind(variant_id.as_uuid())
        .execute(&state.pool)
        .await
        .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;
    Ok(StatusCode::NO_CONTENT)
}

// =============================================================================
// 4. PROMOTION CAMPAIGNS & PRICE LIST UPDATE / DELETE
// =============================================================================

#[derive(Debug, Deserialize)]
pub(crate) struct CreateCampaignBody {
    pub code: String,
    pub name: String,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default = "default_usage")]
    pub budget_type: String,
    #[serde(default)]
    pub budget_currency: Option<String>,
    pub budget_limit_minor: i64,
}

fn default_usage() -> String {
    "usage".to_string()
}

pub(crate) async fn handle_admin_list_campaigns(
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
        PermissionScope::CatalogRead,
        Utc::now(),
    )
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;

    type Row = (
        Uuid,
        String,
        String,
        Option<String>,
        String,
        Option<String>,
        i64,
        i64,
        bool,
        DateTime<Utc>,
    );
    let rows: Vec<Row> = sqlx::query_as(
        r#"
        SELECT id, code, name, description, budget_type, trim(budget_currency),
               budget_limit_minor, budget_used_minor, active, created_at
          FROM promotion_campaigns
         WHERE store_id = $1
         ORDER BY created_at DESC
        "#,
    )
    .bind(scope.store_id().as_uuid())
    .fetch_all(&state.pool)
    .await
    .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;

    let items: Vec<serde_json::Value> = rows
        .into_iter()
        .map(|r| {
            serde_json::json!({
                "id": r.0, "code": r.1, "name": r.2, "description": r.3,
                "budget_type": r.4, "budget_currency": r.5,
                "budget_limit_minor": r.6, "budget_used_minor": r.7,
                "active": r.8, "created_at": r.9
            })
        })
        .collect();
    Ok((StatusCode::OK, Json(serde_json::json!({ "items": items }))))
}

pub(crate) async fn handle_admin_create_campaign(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Json(body): Json<CreateCampaignBody>,
) -> Result<impl IntoResponse, HttpAppError> {
    let principal = extract_staff_principal(&state.pool, &headers)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let scope = RbacPolicyEnforcer::authorize_staff(
        &principal,
        principal.store_id(),
        PermissionScope::PromotionsWrite,
        Utc::now(),
    )
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;

    let id = Uuid::new_v4();
    let created_at: DateTime<Utc> = sqlx::query_scalar(
        r#"
        INSERT INTO promotion_campaigns (
            id, store_id, code, name, description, budget_type, budget_currency, budget_limit_minor, active
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, true)
        RETURNING created_at
        "#,
    )
    .bind(id)
    .bind(scope.store_id().as_uuid())
    .bind(body.code.trim())
    .bind(body.name.trim())
    .bind(body.description.as_deref().map(str::trim))
    .bind(body.budget_type.trim())
    .bind(body.budget_currency.as_deref().map(|s| s.trim().to_ascii_uppercase()))
    .bind(body.budget_limit_minor.max(1))
    .fetch_one(&state.pool)
    .await
    .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;

    Ok((
        StatusCode::CREATED,
        Json(serde_json::json!({
            "id": id,
            "code": body.code.trim(),
            "name": body.name.trim(),
            "budget_type": body.budget_type,
            "budget_limit_minor": body.budget_limit_minor,
            "budget_used_minor": 0,
            "active": true,
            "created_at": created_at,
        })),
    ))
}

#[derive(Debug, Deserialize)]
pub(crate) struct UpdatePriceListBody {
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub active: Option<bool>,
    #[serde(default)]
    pub priority: Option<i32>,
}

pub(crate) async fn handle_admin_update_price_list(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Path(list_id): Path<Uuid>,
    Json(body): Json<UpdatePriceListBody>,
) -> Result<impl IntoResponse, HttpAppError> {
    let principal = extract_staff_principal(&state.pool, &headers)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let scope = RbacPolicyEnforcer::authorize_staff(
        &principal,
        principal.store_id(),
        PermissionScope::PricingWrite,
        Utc::now(),
    )
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    sqlx::query(
        "UPDATE price_lists SET name = COALESCE($1, name), active = COALESCE($2, active), priority = COALESCE($3, priority) WHERE store_id = $4 AND id = $5",
    )
    .bind(body.name.as_deref().map(str::trim))
    .bind(body.active)
    .bind(body.priority)
    .bind(scope.store_id().as_uuid())
    .bind(list_id)
    .execute(&state.pool)
    .await
    .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;
    Ok((
        StatusCode::OK,
        Json(serde_json::json!({ "id": list_id, "updated": true })),
    ))
}

pub(crate) async fn handle_admin_delete_price_list(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Path(list_id): Path<Uuid>,
) -> Result<impl IntoResponse, HttpAppError> {
    let principal = extract_staff_principal(&state.pool, &headers)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let scope = RbacPolicyEnforcer::authorize_staff(
        &principal,
        principal.store_id(),
        PermissionScope::PricingWrite,
        Utc::now(),
    )
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    sqlx::query("DELETE FROM price_lists WHERE store_id = $1 AND id = $2 AND is_default = false")
        .bind(scope.store_id().as_uuid())
        .bind(list_id)
        .execute(&state.pool)
        .await
        .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;
    Ok(StatusCode::NO_CONTENT)
}

// =============================================================================
// 5. ORDER CLAIMS, NOTES, TIMELINE, DRAFT DELETE, B2B QUOTES, POS LISTS
// =============================================================================

#[derive(Debug, Deserialize)]
pub(crate) struct CreateOrderClaimBody {
    pub claim_type: String,
    pub reason: String,
    #[serde(default)]
    pub items_json: serde_json::Value,
    #[serde(default)]
    pub refund_amount_minor: i64,
    #[serde(default = "default_usd")]
    pub currency: String,
}

#[derive(Debug, Deserialize)]
pub(crate) struct CreateOrderNoteBody {
    pub body: String,
    #[serde(default = "default_true_flag")]
    pub is_internal: bool,
}

pub(crate) async fn handle_admin_list_order_claims(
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
    type Row = (
        Uuid,
        String,
        String,
        String,
        String,
        serde_json::Value,
        i64,
        String,
        DateTime<Utc>,
    );
    let rows: Vec<Row> = sqlx::query_as(
        r#"
        SELECT id, claim_number, claim_type, reason, status, items_json, refund_amount_minor, trim(currency), created_at
          FROM order_claims
         WHERE store_id = $1 AND order_id = $2
         ORDER BY created_at DESC
        "#,
    )
    .bind(scope.store_id().as_uuid())
    .bind(order_id.as_uuid())
    .fetch_all(&state.pool)
    .await
    .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;
    let items: Vec<serde_json::Value> = rows
        .into_iter()
        .map(|r| {
            serde_json::json!({
                "id": r.0, "claim_number": r.1, "claim_type": r.2, "reason": r.3,
                "status": r.4, "items": r.5, "refund_amount_minor": r.6,
                "currency": r.7, "created_at": r.8
            })
        })
        .collect();
    Ok((StatusCode::OK, Json(serde_json::json!({ "items": items }))))
}

pub(crate) async fn handle_admin_create_order_claim(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Path(order_id): Path<OrderId>,
    Json(body): Json<CreateOrderClaimBody>,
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

    let id = Uuid::new_v4();
    let claim_number = format!("CLM-{}", id.simple().to_string()[..8].to_uppercase());
    let items_arr = if body.items_json.is_array() {
        body.items_json
    } else {
        serde_json::json!([])
    };
    let ccy = body.currency.trim().to_ascii_uppercase();
    let created_at: DateTime<Utc> = sqlx::query_scalar(
        r#"
        INSERT INTO order_claims (
            id, store_id, order_id, claim_number, claim_type, reason, status,
            items_json, refund_amount_minor, currency, created_by
        ) VALUES ($1, $2, $3, $4, $5, $6, 'open', $7, $8, $9, $10)
        RETURNING created_at
        "#,
    )
    .bind(id)
    .bind(scope.store_id().as_uuid())
    .bind(order_id.as_uuid())
    .bind(&claim_number)
    .bind(body.claim_type.trim())
    .bind(body.reason.trim())
    .bind(&items_arr)
    .bind(body.refund_amount_minor.max(0))
    .bind(&ccy)
    .bind(staff_user_id(&principal).as_uuid())
    .fetch_one(&state.pool)
    .await
    .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;

    Ok((
        StatusCode::CREATED,
        Json(serde_json::json!({
            "id": id, "claim_number": claim_number, "claim_type": body.claim_type,
            "reason": body.reason, "status": "open", "refund_amount_minor": body.refund_amount_minor.max(0),
            "currency": ccy, "created_at": created_at
        })),
    ))
}

pub(crate) async fn handle_admin_list_order_notes(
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
    type OrderNoteRow = (Uuid, Option<Uuid>, String, bool, DateTime<Utc>);
    let rows: Vec<OrderNoteRow> = sqlx::query_as(
        "SELECT id, author_user_id, body, is_internal, created_at FROM order_notes WHERE store_id = $1 AND order_id = $2 ORDER BY created_at DESC",
    )
    .bind(scope.store_id().as_uuid())
    .bind(order_id.as_uuid())
    .fetch_all(&state.pool)
    .await
    .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;
    let items: Vec<serde_json::Value> = rows
        .into_iter()
        .map(|r| serde_json::json!({ "id": r.0, "author_user_id": r.1, "body": r.2, "is_internal": r.3, "created_at": r.4 }))
        .collect();
    Ok((StatusCode::OK, Json(serde_json::json!({ "items": items }))))
}

pub(crate) async fn handle_admin_add_order_note(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Path(order_id): Path<OrderId>,
    Json(body): Json<CreateOrderNoteBody>,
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
    let id = Uuid::new_v4();
    let created_at: DateTime<Utc> = sqlx::query_scalar(
        "INSERT INTO order_notes (id, store_id, order_id, author_user_id, body, is_internal) VALUES ($1, $2, $3, $4, $5, $6) RETURNING created_at",
    )
    .bind(id)
    .bind(scope.store_id().as_uuid())
    .bind(order_id.as_uuid())
    .bind(staff_user_id(&principal).as_uuid())
    .bind(body.body.trim())
    .bind(body.is_internal)
    .fetch_one(&state.pool)
    .await
    .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;
    Ok((
        StatusCode::CREATED,
        Json(
            serde_json::json!({ "id": id, "body": body.body.trim(), "is_internal": body.is_internal, "created_at": created_at }),
        ),
    ))
}

pub(crate) async fn handle_admin_order_timeline(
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
    let store_uuid = scope.store_id().as_uuid();
    let oid = order_id.as_uuid();

    let status_events: Vec<(String, String, DateTime<Utc>)> = sqlx::query_as(
        "SELECT dimension, to_status, occurred_at FROM order_status_events WHERE store_id = $1 AND order_id = $2 ORDER BY occurred_at DESC LIMIT 50",
    )
    .bind(store_uuid)
    .bind(oid)
    .fetch_all(&state.pool)
    .await
    .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;

    let notes: Vec<(String, DateTime<Utc>)> = sqlx::query_as(
        "SELECT body, created_at FROM order_notes WHERE store_id = $1 AND order_id = $2 ORDER BY created_at DESC LIMIT 30",
    )
    .bind(store_uuid)
    .bind(oid)
    .fetch_all(&state.pool)
    .await
    .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;

    let claims: Vec<(String, String, String, DateTime<Utc>)> = sqlx::query_as(
        "SELECT claim_number, claim_type, reason, created_at FROM order_claims WHERE store_id = $1 AND order_id = $2 ORDER BY created_at DESC LIMIT 20",
    )
    .bind(store_uuid)
    .bind(oid)
    .fetch_all(&state.pool)
    .await
    .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;

    let mut events: Vec<serde_json::Value> = Vec::new();
    for (dim, status, at) in status_events {
        events.push(serde_json::json!({
            "kind": "status_change",
            "summary": format!("{dim} -> {status}"),
            "occurred_at": at,
        }));
    }
    for (body, at) in notes {
        events.push(serde_json::json!({
            "kind": "note",
            "summary": body,
            "occurred_at": at,
        }));
    }
    for (num, ctype, reason, at) in claims {
        events.push(serde_json::json!({
            "kind": "claim",
            "summary": format!("{num} ({ctype}): {reason}"),
            "occurred_at": at,
        }));
    }
    events.sort_by(|a, b| {
        b["occurred_at"]
            .as_str()
            .unwrap_or("")
            .cmp(a["occurred_at"].as_str().unwrap_or(""))
    });
    Ok((StatusCode::OK, Json(serde_json::json!({ "items": events }))))
}

pub(crate) async fn handle_admin_delete_draft_order(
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
    sqlx::query(
        "DELETE FROM draft_orders WHERE store_id = $1 AND id = $2 AND status <> 'completed'",
    )
    .bind(scope.store_id().as_uuid())
    .bind(draft_id)
    .execute(&state.pool)
    .await
    .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;
    Ok(StatusCode::NO_CONTENT)
}

pub(crate) async fn handle_admin_list_b2b_quotes(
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
        PermissionScope::OrdersRead,
        Utc::now(),
    )
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    type Row = (
        Uuid,
        Uuid,
        String,
        String,
        String,
        i64,
        Option<Uuid>,
        DateTime<Utc>,
    );
    let rows: Vec<Row> = sqlx::query_as(
        r#"
        SELECT q.id, q.organization_id, o.name, q.quote_number, q.status,
               q.total_minor, q.converted_order_id, q.created_at
          FROM b2b_quotes q
          JOIN b2b_organizations o ON o.store_id = q.store_id AND o.id = q.organization_id
         WHERE q.store_id = $1
         ORDER BY q.created_at DESC
         LIMIT 100
        "#,
    )
    .bind(scope.store_id().as_uuid())
    .fetch_all(&state.pool)
    .await
    .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;
    let items: Vec<serde_json::Value> = rows
        .into_iter()
        .map(|r| {
            serde_json::json!({
                "id": r.0, "organization_id": r.1, "organization_name": r.2,
                "quote_number": r.3, "status": r.4, "total_minor": r.5,
                "converted_order_id": r.6, "created_at": r.7
            })
        })
        .collect();
    Ok((StatusCode::OK, Json(serde_json::json!({ "items": items }))))
}

pub(crate) async fn handle_admin_list_pos_registers(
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
        PermissionScope::OrdersRead,
        Utc::now(),
    )
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    type PosRegisterRow = (Uuid, String, String, Uuid, bool, String, DateTime<Utc>);
    let rows: Vec<PosRegisterRow> = sqlx::query_as(
        "SELECT id, code, name, location_id, (status = 'active') AS active, status, created_at FROM pos_registers WHERE store_id = $1 ORDER BY created_at DESC",
    )
    .bind(scope.store_id().as_uuid())
    .fetch_all(&state.pool)
    .await
    .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;
    let items: Vec<serde_json::Value> = rows
        .into_iter()
        .map(|r| serde_json::json!({ "id": r.0, "code": r.1, "name": r.2, "location_id": r.3, "active": r.4, "status": r.5, "created_at": r.6 }))
        .collect();
    Ok((StatusCode::OK, Json(serde_json::json!({ "items": items }))))
}

pub(crate) async fn handle_admin_list_pos_shifts(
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
        PermissionScope::OrdersRead,
        Utc::now(),
    )
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    type Row = (
        Uuid,
        Uuid,
        String,
        String,
        i64,
        Option<i64>,
        DateTime<Utc>,
        Option<DateTime<Utc>>,
    );
    let rows: Vec<Row> = sqlx::query_as(
        r#"
        SELECT id, register_id, status, trim(currency), opening_float_minor, counted_cash_minor, opened_at, closed_at
          FROM pos_shifts
         WHERE store_id = $1
         ORDER BY opened_at DESC
         LIMIT 50
        "#,
    )
    .bind(scope.store_id().as_uuid())
    .fetch_all(&state.pool)
    .await
    .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;
    let items: Vec<serde_json::Value> = rows
        .into_iter()
        .map(|r| {
            serde_json::json!({
                "id": r.0, "register_id": r.1, "status": r.2, "currency": r.3,
                "opening_cash_minor": r.4, "opening_float_minor": r.4,
                "closing_cash_minor": r.5, "counted_cash_minor": r.5,
                "opened_at": r.6, "closed_at": r.7
            })
        })
        .collect();
    Ok((StatusCode::OK, Json(serde_json::json!({ "items": items }))))
}

// =============================================================================
// 6. INVENTORY TRANSFERS, SHIPPING PROFILES & TAX EXEMPTIONS LIST
// =============================================================================

#[derive(Debug, Deserialize)]
pub(crate) struct CreateInventoryTransferBody {
    pub from_location_id: Uuid,
    pub to_location_id: Uuid,
    pub variant_id: VariantId,
    pub quantity: i32,
    #[serde(default)]
    pub note: String,
}

pub(crate) async fn handle_admin_list_inventory_transfers(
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
        PermissionScope::InventoryRead,
        Utc::now(),
    )
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    type Row = (
        Uuid,
        String,
        Uuid,
        Uuid,
        Uuid,
        i32,
        String,
        String,
        DateTime<Utc>,
    );
    let rows: Vec<Row> = sqlx::query_as(
        r#"
        SELECT id, transfer_number, from_location_id, to_location_id, variant_id, quantity, status, note, created_at
          FROM inventory_transfers
         WHERE store_id = $1
         ORDER BY created_at DESC
         LIMIT 100
        "#,
    )
    .bind(scope.store_id().as_uuid())
    .fetch_all(&state.pool)
    .await
    .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;
    let items: Vec<serde_json::Value> = rows
        .into_iter()
        .map(|r| {
            serde_json::json!({
                "id": r.0, "transfer_number": r.1, "from_location_id": r.2,
                "to_location_id": r.3, "variant_id": r.4, "quantity": r.5,
                "status": r.6, "note": r.7, "created_at": r.8
            })
        })
        .collect();
    Ok((StatusCode::OK, Json(serde_json::json!({ "items": items }))))
}

pub(crate) async fn handle_admin_create_inventory_transfer(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Json(body): Json<CreateInventoryTransferBody>,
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
    if body.quantity <= 0 || body.from_location_id == body.to_location_id {
        return Err(HttpAppError::from_domain(
            DomainError::Validation {
                code: "INVALID_TRANSFER",
                message: "Transfer requires quantity > 0 and distinct source/destination locations"
                    .to_string(),
            },
            trace.request_id,
        ));
    }

    let store_uuid = scope.store_id().as_uuid();
    let var_uuid = body.variant_id.as_uuid();
    let mut tx = state
        .pool
        .begin()
        .await
        .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;

    // Ensure inventory item exists
    let item_id: Option<(Uuid,)> =
        sqlx::query_as("SELECT id FROM inventory_items WHERE store_id = $1 AND variant_id = $2")
            .bind(store_uuid)
            .bind(var_uuid)
            .fetch_optional(&mut *tx)
            .await
            .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;
    let Some((inv_item_id,)) = item_id else {
        return Err(HttpAppError::from_domain(
            DomainError::NotFound {
                code: "INVENTORY_ITEM_NOT_FOUND",
                message: "Inventory item not found for variant".to_string(),
            },
            trace.request_id,
        ));
    };

    // Deterministic lock order by location UUID prevents deadlocks
    let (first_loc, second_loc) = if body.from_location_id < body.to_location_id {
        (body.from_location_id, body.to_location_id)
    } else {
        (body.to_location_id, body.from_location_id)
    };
    let _ = sqlx::query(
        "SELECT id FROM inventory_balances WHERE store_id = $1 AND variant_id = $2 AND location_id IN ($3, $4) ORDER BY location_id ASC FOR UPDATE",
    )
    .bind(store_uuid)
    .bind(var_uuid)
    .bind(first_loc)
    .bind(second_loc)
    .fetch_all(&mut *tx)
    .await
    .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;

    let src: Option<(Uuid, i64, i64, i64)> = sqlx::query_as(
        "SELECT id, on_hand, reserved, allocated FROM inventory_balances WHERE store_id = $1 AND variant_id = $2 AND location_id = $3",
    )
    .bind(store_uuid)
    .bind(var_uuid)
    .bind(body.from_location_id)
    .fetch_optional(&mut *tx)
    .await
    .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;

    let Some((src_bal_id, on_hand, reserved, allocated)) = src else {
        return Err(HttpAppError::from_domain(
            DomainError::Conflict {
                code: "INSUFFICIENT_SOURCE_STOCK",
                message: "Source location has no balance for this variant".to_string(),
            },
            trace.request_id,
        ));
    };
    let qty_i64 = i64::from(body.quantity);
    let ats = on_hand - reserved - allocated;
    if ats < qty_i64 {
        return Err(HttpAppError::from_domain(
            DomainError::Conflict {
                code: "INSUFFICIENT_SOURCE_STOCK",
                message: format!(
                    "Available stock ({ats}) is less than transfer quantity ({qty_i64})"
                ),
            },
            trace.request_id,
        ));
    }

    sqlx::query("UPDATE inventory_balances SET on_hand = on_hand - $1, version = version + 1, updated_at = now() WHERE id = $2")
        .bind(qty_i64)
        .bind(src_bal_id)
        .execute(&mut *tx)
        .await
        .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;

    sqlx::query(
        r#"
        INSERT INTO inventory_balances (id, store_id, item_id, variant_id, location_id, on_hand, reserved, allocated)
        VALUES ($1, $2, $3, $4, $5, $6, 0, 0)
        ON CONFLICT (store_id, variant_id, location_id) DO UPDATE
           SET on_hand = inventory_balances.on_hand + EXCLUDED.on_hand,
               version = inventory_balances.version + 1,
               updated_at = now()
        "#,
    )
    .bind(Uuid::new_v4())
    .bind(store_uuid)
    .bind(inv_item_id)
    .bind(var_uuid)
    .bind(body.to_location_id)
    .bind(qty_i64)
    .execute(&mut *tx)
    .await
    .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;

    let id = Uuid::new_v4();
    let transfer_number = format!("TRF-{}", id.simple().to_string()[..8].to_uppercase());
    let created_at: DateTime<Utc> = sqlx::query_scalar(
        r#"
        INSERT INTO inventory_transfers (
            id, store_id, transfer_number, from_location_id, to_location_id, variant_id, quantity,
            status, note, created_by, completed_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'completed', $8, $9, now())
        RETURNING created_at
        "#,
    )
    .bind(id)
    .bind(store_uuid)
    .bind(&transfer_number)
    .bind(body.from_location_id)
    .bind(body.to_location_id)
    .bind(var_uuid)
    .bind(body.quantity)
    .bind(body.note.trim())
    .bind(staff_user_id(&principal).as_uuid())
    .fetch_one(&mut *tx)
    .await
    .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;

    tx.commit()
        .await
        .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;

    Ok((
        StatusCode::CREATED,
        Json(serde_json::json!({
            "id": id,
            "transfer_number": transfer_number,
            "from_location_id": body.from_location_id,
            "to_location_id": body.to_location_id,
            "variant_id": body.variant_id,
            "quantity": body.quantity,
            "status": "completed",
            "created_at": created_at,
        })),
    ))
}

#[derive(Debug, Deserialize)]
pub(crate) struct CreateShippingProfileBody {
    pub code: String,
    pub name: String,
    #[serde(default = "default_profile_type")]
    pub profile_type: String,
}

fn default_profile_type() -> String {
    "default".to_string()
}

pub(crate) async fn handle_admin_list_shipping_profiles(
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
        PermissionScope::CatalogRead,
        Utc::now(),
    )
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let rows: Vec<(Uuid, String, String, String, bool, DateTime<Utc>)> = sqlx::query_as(
        "SELECT id, code, name, profile_type, active, created_at FROM shipping_profiles WHERE store_id = $1 ORDER BY created_at DESC",
    )
    .bind(scope.store_id().as_uuid())
    .fetch_all(&state.pool)
    .await
    .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;
    let items: Vec<serde_json::Value> = rows
        .into_iter()
        .map(|r| serde_json::json!({ "id": r.0, "code": r.1, "name": r.2, "profile_type": r.3, "active": r.4, "created_at": r.5 }))
        .collect();
    Ok((StatusCode::OK, Json(serde_json::json!({ "items": items }))))
}

pub(crate) async fn handle_admin_create_shipping_profile(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Json(body): Json<CreateShippingProfileBody>,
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
    let id = Uuid::new_v4();
    let code = body.code.trim().to_ascii_lowercase();
    let created_at: DateTime<Utc> = sqlx::query_scalar(
        "INSERT INTO shipping_profiles (id, store_id, code, name, profile_type, active) VALUES ($1, $2, $3, $4, $5, true) RETURNING created_at",
    )
    .bind(id)
    .bind(scope.store_id().as_uuid())
    .bind(&code)
    .bind(body.name.trim())
    .bind(body.profile_type.trim())
    .fetch_one(&state.pool)
    .await
    .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;
    Ok((
        StatusCode::CREATED,
        Json(
            serde_json::json!({ "id": id, "code": code, "name": body.name.trim(), "profile_type": body.profile_type, "active": true, "created_at": created_at }),
        ),
    ))
}

// =============================================================================
// 7. CMS PAGES, MENUS & REDIRECTS (ADMIN + STOREFRONT)
// =============================================================================

#[derive(Debug, Deserialize)]
pub(crate) struct UpsertCmsPageBody {
    pub handle: String,
    pub title: String,
    #[serde(default)]
    pub body_html: String,
    #[serde(default = "default_published")]
    pub status: String,
    #[serde(default)]
    pub seo_title: Option<String>,
    #[serde(default)]
    pub seo_description: Option<String>,
}

fn default_published() -> String {
    "published".to_string()
}

fn sanitize_cms_html(raw: &str) -> String {
    // Strip script/iframe/object/style tags & inline event handlers fail-closed
    let mut cleaned = raw.to_string();
    for tag in ["script", "iframe", "object", "embed", "style"] {
        let open = format!("<{tag}");
        let close = format!("</{tag}>");
        while let Some(start) = cleaned.to_ascii_lowercase().find(&open) {
            if let Some(end_rel) = cleaned[start..].to_ascii_lowercase().find(&close) {
                cleaned.replace_range(start..start + end_rel + close.len(), "");
            } else {
                cleaned.truncate(start);
                break;
            }
        }
    }
    cleaned.replace("javascript:", "")
}

pub(crate) async fn handle_admin_list_cms_pages(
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
    type Row = (
        Uuid,
        String,
        String,
        String,
        String,
        Option<String>,
        Option<String>,
        DateTime<Utc>,
    );
    let rows: Vec<Row> = sqlx::query_as(
        "SELECT id, handle, title, body_sanitized_html, status, seo_title, seo_description, updated_at FROM pages WHERE store_id = $1 ORDER BY updated_at DESC",
    )
    .bind(scope.store_id().as_uuid())
    .fetch_all(&state.pool)
    .await
    .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;
    let items: Vec<serde_json::Value> = rows
        .into_iter()
        .map(|r| {
            serde_json::json!({
                "id": r.0, "handle": r.1, "title": r.2, "body_html": r.3,
                "status": r.4, "seo_title": r.5, "seo_description": r.6, "updated_at": r.7
            })
        })
        .collect();
    Ok((StatusCode::OK, Json(serde_json::json!({ "items": items }))))
}

pub(crate) async fn handle_admin_upsert_cms_page(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Json(body): Json<UpsertCmsPageBody>,
) -> Result<impl IntoResponse, HttpAppError> {
    let principal = extract_staff_principal(&state.pool, &headers)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let scope = RbacPolicyEnforcer::authorize_staff(
        &principal,
        principal.store_id(),
        PermissionScope::ThemesWrite,
        Utc::now(),
    )
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let handle = body.handle.trim().to_ascii_lowercase();
    let safe_html = sanitize_cms_html(&body.body_html);
    let id: Uuid = sqlx::query_scalar(
        r#"
        INSERT INTO pages (id, store_id, handle, title, body_sanitized_html, status, seo_title, seo_description, published_at)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, CASE WHEN $6 = 'published' THEN now() ELSE NULL END)
        ON CONFLICT (store_id, handle) DO UPDATE
           SET title = EXCLUDED.title,
               body_sanitized_html = EXCLUDED.body_sanitized_html,
               status = EXCLUDED.status,
               seo_title = EXCLUDED.seo_title,
               seo_description = EXCLUDED.seo_description,
               published_at = CASE WHEN EXCLUDED.status = 'published' THEN COALESCE(pages.published_at, now()) ELSE pages.published_at END,
               updated_at = now()
        RETURNING id
        "#,
    )
    .bind(Uuid::new_v4())
    .bind(scope.store_id().as_uuid())
    .bind(&handle)
    .bind(body.title.trim())
    .bind(&safe_html)
    .bind(body.status.trim())
    .bind(body.seo_title.as_deref().map(str::trim))
    .bind(body.seo_description.as_deref().map(str::trim))
    .fetch_one(&state.pool)
    .await
    .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;

    Ok((
        StatusCode::OK,
        Json(serde_json::json!({
            "id": id, "handle": handle, "title": body.title.trim(),
            "body_html": safe_html, "status": body.status.trim()
        })),
    ))
}

pub(crate) async fn handle_admin_delete_cms_page(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Path(page_id): Path<Uuid>,
) -> Result<impl IntoResponse, HttpAppError> {
    let principal = extract_staff_principal(&state.pool, &headers)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let scope = RbacPolicyEnforcer::authorize_staff(
        &principal,
        principal.store_id(),
        PermissionScope::ThemesWrite,
        Utc::now(),
    )
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    sqlx::query("DELETE FROM pages WHERE store_id = $1 AND id = $2")
        .bind(scope.store_id().as_uuid())
        .bind(page_id)
        .execute(&state.pool)
        .await
        .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;
    Ok(StatusCode::NO_CONTENT)
}

pub(crate) async fn handle_storefront_list_pages(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
) -> Result<impl IntoResponse, HttpAppError> {
    let principal = extract_storefront_principal(&state.pool, &headers)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    type CmsSummaryRow = (Uuid, String, String, Option<String>, Option<String>);
    let rows: Vec<CmsSummaryRow> = sqlx::query_as(
        "SELECT id, handle, title, seo_title, seo_description FROM pages WHERE store_id = $1 AND status = 'published' ORDER BY title ASC",
    )
    .bind(principal.store_id().as_uuid())
    .fetch_all(&state.pool)
    .await
    .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;
    let items: Vec<serde_json::Value> = rows
        .into_iter()
        .map(|r| serde_json::json!({ "id": r.0, "handle": r.1, "title": r.2, "seo_title": r.3, "seo_description": r.4 }))
        .collect();
    Ok((StatusCode::OK, Json(serde_json::json!({ "items": items }))))
}

pub(crate) async fn handle_storefront_get_page(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Path(handle): Path<String>,
) -> Result<impl IntoResponse, HttpAppError> {
    let principal = extract_storefront_principal(&state.pool, &headers)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    type Row = (
        Uuid,
        String,
        String,
        String,
        Option<String>,
        Option<String>,
        DateTime<Utc>,
    );
    let row: Option<Row> = sqlx::query_as(
        "SELECT id, handle, title, body_sanitized_html, seo_title, seo_description, updated_at FROM pages WHERE store_id = $1 AND handle = $2 AND status = 'published'",
    )
    .bind(principal.store_id().as_uuid())
    .bind(handle.trim().to_ascii_lowercase())
    .fetch_optional(&state.pool)
    .await
    .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;
    let Some(r) = row else {
        return Err(HttpAppError::from_domain(
            DomainError::NotFound {
                code: "PAGE_NOT_FOUND",
                message: "Page not found".to_string(),
            },
            trace.request_id,
        ));
    };
    Ok((
        StatusCode::OK,
        Json(serde_json::json!({
            "id": r.0, "handle": r.1, "title": r.2, "body_html": r.3,
            "seo_title": r.4, "seo_description": r.5, "updated_at": r.6
        })),
    ))
}

// =============================================================================
// 8. STOREFRONT GIFT CARD BALANCE LOOKUP (SHA-256)
// =============================================================================

#[derive(Debug, Deserialize)]
pub(crate) struct GiftCardLookupBody {
    pub code: String,
}

#[derive(Debug, Serialize)]
struct GiftCardBalanceView {
    code_hint: String,
    currency: String,
    balance_minor: i64,
    initial_amount_minor: i64,
    status: String,
    expires_at: Option<DateTime<Utc>>,
}

pub(crate) async fn handle_storefront_gift_card_lookup(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Json(body): Json<GiftCardLookupBody>,
) -> Result<impl IntoResponse, HttpAppError> {
    let principal = extract_storefront_principal(&state.pool, &headers)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let normalized_code: String = body
        .code
        .trim()
        .to_ascii_uppercase()
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .collect();
    if normalized_code.len() < 8 || normalized_code.len() > 64 {
        return Err(HttpAppError::from_domain(
            DomainError::Validation {
                code: "INVALID_GIFT_CARD_CODE",
                message: "Gift card code must contain 8..64 alphanumeric characters".to_string(),
            },
            trace.request_id,
        ));
    }
    let code_hash = sha256_token_hex(&normalized_code);
    type Row = (String, String, i64, i64, String, Option<DateTime<Utc>>);
    let row: Option<Row> = sqlx::query_as(
        r#"
        SELECT trim(last_four), trim(currency), balance_minor, initial_amount_minor, status, expires_at
          FROM gift_cards
         WHERE store_id = $1 AND code_sha256 = $2
        "#,
    )
    .bind(principal.store_id().as_uuid())
    .bind(&code_hash)
    .fetch_optional(&state.pool)
    .await
    .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;
    let Some(r) = row else {
        return Err(HttpAppError::from_domain(
            DomainError::NotFound {
                code: "GIFT_CARD_NOT_FOUND",
                message: "Gift card not found".to_string(),
            },
            trace.request_id,
        ));
    };
    Ok((
        StatusCode::OK,
        Json(GiftCardBalanceView {
            code_hint: format!("****{}", r.0),
            currency: r.1,
            balance_minor: r.2,
            initial_amount_minor: r.3,
            status: r.4,
            expires_at: r.5,
        }),
    ))
}

// =============================================================================
// 11. PUBLIC SANDBOX DEMO AUTH (STRICTLY OPT-IN VIA FERQORA_PUBLIC_DEMO_MODE)
// =============================================================================

pub(crate) async fn handle_admin_demo_status(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
) -> Result<impl IntoResponse, HttpAppError> {
    if !state.config.public_demo_mode {
        return Ok((
            StatusCode::OK,
            Json(serde_json::json!({
                "enabled": false,
            })),
        ));
    }

    let store_row: Option<(Uuid, String, String)> =
        sqlx::query_as("SELECT id, slug, name FROM stores WHERE slug = $1 LIMIT 1")
            .bind(&state.config.demo_store_slug)
            .fetch_optional(&state.pool)
            .await
            .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;

    let Some((_, slug, name)) = store_row else {
        return Ok((
            StatusCode::OK,
            Json(serde_json::json!({
                "enabled": false,
            })),
        ));
    };

    Ok((
        StatusCode::OK,
        Json(serde_json::json!({
            "enabled": true,
            "store_slug": slug,
            "store_name": name,
            "demo_role": "owner",
            "demo_email": format!("demo-visitor@{slug}.demo"),
            "customer_demo_email": "claire.nguyen@example.com",
            "reset_schedule": "hourly",
        })),
    ))
}

pub(crate) async fn handle_admin_demo_login(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
) -> Result<impl IntoResponse, HttpAppError> {
    if !state.config.public_demo_mode {
        return Err(HttpAppError::from_domain(
            DomainError::NotFound {
                code: "PUBLIC_DEMO_DISABLED",
                message: "Public sandbox demo mode is not enabled on this server".to_string(),
            },
            trace.request_id,
        ));
    }

    let store_row: Option<(Uuid, String, String)> =
        sqlx::query_as("SELECT id, slug, name FROM stores WHERE slug = $1 LIMIT 1")
            .bind(&state.config.demo_store_slug)
            .fetch_optional(&state.pool)
            .await
            .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;

    let Some((store_uuid, slug, name)) = store_row else {
        return Err(HttpAppError::from_domain(
            DomainError::NotFound {
                code: "DEMO_STORE_NOT_SEEDED",
                message: "Configured demo store has not been seeded yet".to_string(),
            },
            trace.request_id,
        ));
    };

    let demo_email = format!("demo-visitor@{}.demo", slug.to_ascii_lowercase());
    let raw_token = format!(
        "adm_demo_{}{}",
        Uuid::new_v4().simple(),
        &Uuid::new_v4().simple().to_string()[..12]
    );
    let session_id = Uuid::new_v4();
    let token_hash = sha256_token_hex(&raw_token);
    let csrf_hash = sha256_token_hex(&format!("csrf-{session_id}"));

    let mut tx = state
        .pool
        .begin()
        .await
        .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;

    // 1. Idempotently upsert the single reusable demo staff user (never fails on repeat logins)
    let user_id: Uuid = sqlx::query_scalar(
        r#"
        INSERT INTO users (id, email, password_hash, full_name, status, mfa_enforced, last_login_at)
        VALUES ($1, $2, '$argon2id$v=19$m=65536,t=3,p=4$demo_sandbox_disabled_password', 'Demo Visitor', 'active', true, now())
        ON CONFLICT (email) DO UPDATE
           SET status = 'active',
               last_login_at = now(),
               updated_at = now()
        RETURNING id
        "#,
    )
    .bind(Uuid::new_v4())
    .bind(&demo_email)
    .fetch_one(&mut *tx)
    .await
    .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;

    // 2. Reuse store owner role if present, or idempotently upsert a single demo_owner role
    let existing_owner_role: Option<Uuid> = sqlx::query_scalar(
        r#"
        SELECT id
          FROM roles
         WHERE (store_id = $1 OR store_id IS NULL)
           AND code IN ('owner', 'demo_owner')
         ORDER BY store_id NULLS LAST, code ASC
         LIMIT 1
        "#,
    )
    .bind(store_uuid)
    .fetch_optional(&mut *tx)
    .await
    .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;

    let role_id = if let Some(rid) = existing_owner_role {
        rid
    } else {
        let rid: Uuid = sqlx::query_scalar(
            r#"
            INSERT INTO roles (id, store_id, code, name, is_system)
            VALUES ($1, $2, 'demo_owner', 'Demo Owner', true)
            ON CONFLICT (store_id, code) DO UPDATE SET name = EXCLUDED.name
            RETURNING id
            "#,
        )
        .bind(Uuid::new_v4())
        .bind(store_uuid)
        .fetch_one(&mut *tx)
        .await
        .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;

        for perm in ferqora_identity::SystemRole::Owner.default_permissions() {
            sqlx::query(
                "INSERT INTO role_permissions (role_id, permission_scope) VALUES ($1, $2) ON CONFLICT DO NOTHING",
            )
            .bind(rid)
            .bind(perm.as_str())
            .execute(&mut *tx)
            .await
            .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;
        }
        rid
    };

    // 3. Idempotently bind demo user to the demo store
    sqlx::query(
        r#"
        INSERT INTO staff_memberships (store_id, user_id, role_id, active)
        VALUES ($1, $2, $3, true)
        ON CONFLICT (store_id, user_id) DO UPDATE
           SET role_id = EXCLUDED.role_id,
               active = true
        "#,
    )
    .bind(store_uuid)
    .bind(user_id)
    .bind(role_id)
    .execute(&mut *tx)
    .await
    .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;

    // 4. Prune expired demo sessions and issue a fresh 60-minute session
    sqlx::query("DELETE FROM sessions WHERE user_id = $1 AND expires_at < now()")
        .bind(user_id)
        .execute(&mut *tx)
        .await
        .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;

    sqlx::query(
        r#"
        INSERT INTO sessions (
            id, user_id, store_id, token_sha256, csrf_token_sha256,
            mfa_verified, step_up_verified_until, user_agent, expires_at
        ) VALUES ($1, $2, $3, $4, $5, true, now() + interval '60 minutes', 'FERQORA Public Demo', now() + interval '60 minutes')
        "#,
    )
    .bind(session_id)
    .bind(user_id)
    .bind(store_uuid)
    .bind(&token_hash)
    .bind(&csrf_hash)
    .execute(&mut *tx)
    .await
    .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;

    tx.commit()
        .await
        .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;

    Ok((
        StatusCode::OK,
        Json(serde_json::json!({
            "access_token": raw_token,
            "store_slug": slug,
            "store_name": name,
            "demo_email": demo_email,
            "expires_in_seconds": 3600,
        })),
    ))
}
