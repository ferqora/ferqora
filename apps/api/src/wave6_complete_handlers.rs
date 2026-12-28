//! Wave 6 (`FERQORA Complete Production Polish`) HTTP Handlers (`apps/api/src/wave6_complete_handlers.rs`).
//!
//! Covers:
//! 1. Direct Media Upload & Safe Binary Serving (`POST /admin/media/upload`, `GET /admin/media`, `GET /storefront/media/{asset_id}`)
//!    with strict magic-byte inspection (`PNG`, `JPEG`, `WebP`, `GIF`), SHA-256 digest & local/S3-ready public URLs.
//! 2. MoMo v2 & ZaloPay v2 Live Checkout URLs + HMAC-SHA256 IPN/Callback Reconciliation.
//! 3. Enterprise OIDC SSO HTTP Endpoints (`GET /admin/auth/sso/{store_id}/{slug}/authorize`, `POST /admin/auth/sso/{store_id}/{slug}/callback`)
//!    with RFC 7636 `S256` PKCE, constant-time HS256 JWT verification, and live Staff Session issuance.
//! 4. Meilisearch Live Catalog Index Sync (`POST /admin/search/meilisearch/sync`).

use std::path::PathBuf;

use axum::{
    extract::{Path, Query, State},
    http::{header, HeaderMap, StatusCode},
    response::IntoResponse,
    Extension, Json,
};
use chrono::{DateTime, Utc};
use ferqora_extension::{MeilisearchHttpClient, SearchIndexDocument};
use ferqora_foundation::{CurrencyCode, DomainError, OrderId, StoreId};
use ferqora_identity::{
    build_oidc_authorization_url, decrypt_secret_aead_fqmf2, generate_oidc_pkce_challenge,
    inspect_jwt_header, verify_oidc_id_token_hs256, verify_oidc_id_token_jwks,
    OidcAuthorizeUrlParams, OidcValidationExpectations, PermissionScope,
    PgEnterpriseIdentityRepository, RbacPolicyEnforcer, SecretAeadContext,
};
use ferqora_observability::RequestTraceContext;
use ferqora_payment::{
    MomoClientConfig, MomoCreatePaymentInput, MomoHttpClient, ZaloPayClientConfig,
    ZaloPayCreateOrderInput, ZaloPayHttpClient,
};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use uuid::Uuid;

use crate::{
    extract_staff_principal, extract_storefront_principal, staff_user_id, ApiAppState, HttpAppError,
};

// =============================================================================
// 1. DIRECT MEDIA UPLOAD & IMMUTABLE SERVING (ZERO PATH TRAVERSAL)
// =============================================================================

const MAX_MEDIA_BYTES: usize = 10 * 1024 * 1024; // 10 MiB

fn media_storage_dir() -> PathBuf {
    std::env::var("FERQORA_MEDIA_DIR")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| std::env::temp_dir().join("ferqora-media"))
}

fn decode_base64_standard(input: &str) -> Result<Vec<u8>, DomainError> {
    let cleaned: String = input
        .trim()
        .strip_prefix("data:")
        .and_then(|rest| rest.split_once("base64,").map(|(_, b64)| b64))
        .unwrap_or(input.trim())
        .chars()
        .filter(|c| !c.is_ascii_whitespace())
        .collect();

    if cleaned.is_empty() || !cleaned.len().is_multiple_of(4) {
        return Err(DomainError::Validation {
            code: "INVALID_BASE64_MEDIA",
            message: "Media content must be valid base64".to_string(),
        });
    }

    fn val(b: u8) -> Option<u8> {
        match b {
            b'A'..=b'Z' => Some(b - b'A'),
            b'a'..=b'z' => Some(b - b'a' + 26),
            b'0'..=b'9' => Some(b - b'0' + 52),
            b'+' => Some(62),
            b'/' => Some(63),
            _ => None,
        }
    }

    let bytes = cleaned.as_bytes();
    let mut out = Vec::with_capacity((bytes.len() / 4) * 3);
    for chunk in bytes.as_chunks::<4>().0 {
        let a = val(chunk[0]).ok_or_else(|| DomainError::Validation {
            code: "INVALID_BASE64_CHAR",
            message: "Invalid base64 character in media upload".to_string(),
        })?;
        let b = val(chunk[1]).ok_or_else(|| DomainError::Validation {
            code: "INVALID_BASE64_CHAR",
            message: "Invalid base64 character in media upload".to_string(),
        })?;
        out.push((a << 2) | (b >> 4));
        if chunk[2] != b'=' {
            let c = val(chunk[2]).ok_or_else(|| DomainError::Validation {
                code: "INVALID_BASE64_CHAR",
                message: "Invalid base64 character in media upload".to_string(),
            })?;
            out.push((b << 4) | (c >> 2));
            if chunk[3] != b'=' {
                let d = val(chunk[3]).ok_or_else(|| DomainError::Validation {
                    code: "INVALID_BASE64_CHAR",
                    message: "Invalid base64 character in media upload".to_string(),
                })?;
                out.push((c << 6) | d);
            }
        }
    }
    Ok(out)
}

fn sniff_image_magic_bytes(bytes: &[u8]) -> Result<(&'static str, &'static str), DomainError> {
    if bytes.len() >= 8 && bytes.starts_with(&[0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A]) {
        return Ok(("image/png", "png"));
    }
    if bytes.len() >= 3 && bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
        return Ok(("image/jpeg", "jpg"));
    }
    if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        return Ok(("image/webp", "webp"));
    }
    if bytes.len() >= 6 && (bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a")) {
        return Ok(("image/gif", "gif"));
    }
    Err(DomainError::Validation {
        code: "UNSUPPORTED_MEDIA_TYPE",
        message: "Only verified PNG, JPEG, WebP, or GIF image files are allowed".to_string(),
    })
}

#[derive(Debug, Deserialize)]
pub(crate) struct UploadMediaBody {
    pub filename: String,
    pub content_base64: String,
}

#[derive(Debug, Serialize)]
pub(crate) struct MediaAssetView {
    pub id: Uuid,
    pub store_id: StoreId,
    pub filename: String,
    pub mime_type: String,
    pub size_bytes: i64,
    pub sha256: String,
    pub public_url: String,
    pub created_at: DateTime<Utc>,
}

pub(crate) async fn handle_admin_upload_media(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Json(body): Json<UploadMediaBody>,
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

    let raw_bytes = decode_base64_standard(&body.content_base64)
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    if raw_bytes.is_empty() || raw_bytes.len() > MAX_MEDIA_BYTES {
        return Err(HttpAppError::from_domain(
            DomainError::Validation {
                code: "INVALID_MEDIA_SIZE",
                message: "Uploaded image must be between 1 byte and 10 MiB".to_string(),
            },
            trace.request_id,
        ));
    }
    let (mime_type, ext) = sniff_image_magic_bytes(&raw_bytes)
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let sha256 = hex::encode(Sha256::digest(&raw_bytes));

    let asset_id = Uuid::new_v4();
    let store_uuid = scope.store_id().as_uuid();
    let storage_key = format!("{store_uuid}/{asset_id}.{ext}");
    let dir = media_storage_dir().join(store_uuid.to_string());
    tokio::fs::create_dir_all(&dir).await.map_err(|e| {
        HttpAppError::from_domain(
            DomainError::Conflict {
                code: "MEDIA_STORAGE_DIR_ERROR",
                message: format!("Failed to prepare media storage directory: {e}"),
            },
            trace.request_id,
        )
    })?;
    let file_path = dir.join(format!("{asset_id}.{ext}"));
    tokio::fs::write(&file_path, &raw_bytes)
        .await
        .map_err(|e| {
            HttpAppError::from_domain(
                DomainError::Conflict {
                    code: "MEDIA_STORAGE_WRITE_ERROR",
                    message: format!("Failed to persist media file: {e}"),
                },
                trace.request_id,
            )
        })?;

    let public_base = std::env::var("FERQORA_MEDIA_PUBLIC_URL")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| "/api/v1/storefront/media".to_string());
    let public_url = format!("{}/{}", public_base.trim_end_matches('/'), asset_id);

    let safe_filename: String = body
        .filename
        .trim()
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_' | ' '))
        .take(180)
        .collect();
    let filename = if safe_filename.is_empty() {
        format!("upload-{asset_id}.{ext}")
    } else {
        safe_filename
    };
    let size_bytes = i64::try_from(raw_bytes.len()).unwrap_or(0);

    let created_at: DateTime<Utc> = sqlx::query_scalar(
        r#"
        INSERT INTO media_assets (
            id, store_id, filename, mime_type, size_bytes, sha256,
            storage_key, public_url, uploaded_by
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
        RETURNING created_at
        "#,
    )
    .bind(asset_id)
    .bind(store_uuid)
    .bind(&filename)
    .bind(mime_type)
    .bind(size_bytes)
    .bind(&sha256)
    .bind(&storage_key)
    .bind(&public_url)
    .bind(staff_user_id(&principal).as_uuid())
    .fetch_one(&state.pool)
    .await
    .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;

    Ok((
        StatusCode::CREATED,
        Json(MediaAssetView {
            id: asset_id,
            store_id: scope.store_id(),
            filename,
            mime_type: mime_type.to_string(),
            size_bytes,
            sha256,
            public_url,
            created_at,
        }),
    ))
}

pub(crate) async fn handle_admin_list_media(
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

    type Row = (Uuid, String, String, i64, String, String, DateTime<Utc>);
    let rows: Vec<Row> = sqlx::query_as(
        r#"
        SELECT id, filename, mime_type, size_bytes, sha256, public_url, created_at
          FROM media_assets
         WHERE store_id = $1
         ORDER BY created_at DESC
         LIMIT 100
        "#,
    )
    .bind(scope.store_id().as_uuid())
    .fetch_all(&state.pool)
    .await
    .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;

    let items: Vec<MediaAssetView> = rows
        .into_iter()
        .map(|r| MediaAssetView {
            id: r.0,
            store_id: scope.store_id(),
            filename: r.1,
            mime_type: r.2,
            size_bytes: r.3,
            sha256: r.4,
            public_url: r.5,
            created_at: r.6,
        })
        .collect();
    Ok((StatusCode::OK, Json(serde_json::json!({ "items": items }))))
}

pub(crate) async fn handle_storefront_serve_media(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    Path(asset_id): Path<Uuid>,
) -> Result<impl IntoResponse, HttpAppError> {
    let row: Option<(String, String)> =
        sqlx::query_as("SELECT mime_type, storage_key FROM media_assets WHERE id = $1")
            .bind(asset_id)
            .fetch_optional(&state.pool)
            .await
            .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;

    let (mime_type, storage_key) = row.ok_or_else(|| {
        HttpAppError::from_domain(
            DomainError::NotFound {
                code: "MEDIA_ASSET_NOT_FOUND",
                message: format!("Media asset {asset_id} not found"),
            },
            trace.request_id,
        )
    })?;

    // Strict defense-in-depth path safety guard
    if storage_key.contains("..") || storage_key.starts_with('/') {
        return Err(HttpAppError::from_domain(
            DomainError::NotFound {
                code: "MEDIA_ASSET_NOT_FOUND",
                message: "Invalid storage key".to_string(),
            },
            trace.request_id,
        ));
    }

    let path = media_storage_dir().join(&storage_key);
    let bytes = tokio::fs::read(&path).await.map_err(|_| {
        HttpAppError::from_domain(
            DomainError::NotFound {
                code: "MEDIA_FILE_MISSING",
                message: "Media file not found on storage backend".to_string(),
            },
            trace.request_id,
        )
    })?;

    Ok((
        StatusCode::OK,
        [
            (header::CONTENT_TYPE, mime_type),
            (
                header::CACHE_CONTROL,
                "public, max-age=31536000, immutable".to_string(),
            ),
            (header::X_CONTENT_TYPE_OPTIONS, "nosniff".to_string()),
        ],
        bytes,
    ))
}

// =============================================================================
// 2. MOMO v2 & ZALOPAY v2 LIVE CHECKOUT + IPN / CALLBACK RECONCILIATION
// =============================================================================

#[derive(Debug, Deserialize)]
pub(crate) struct WalletCheckoutBody {
    pub return_url: String,
    #[serde(default)]
    pub ipn_url: String,
}

fn resolve_store_scoped_callback_url(
    raw_url: &str,
    headers: &HeaderMap,
    route_prefix: &str,
    store_id: StoreId,
) -> String {
    let trimmed = raw_url.trim();
    if let Some(pos) = trimmed.find(route_prefix) {
        let base = &trimmed[..pos];
        return format!("{base}{route_prefix}/{store_id}");
    }
    if !trimmed.is_empty() {
        return trimmed.to_string();
    }
    let origin = std::env::var("FERQORA_PUBLIC_BASE_URL")
        .ok()
        .map(|s| s.trim().trim_end_matches('/').to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| {
            let host = headers
                .get(header::HOST)
                .and_then(|v| v.to_str().ok())
                .unwrap_or("127.0.0.1:8090");
            let scheme = headers
                .get("x-forwarded-proto")
                .and_then(|v| v.to_str().ok())
                .unwrap_or("http");
            format!("{scheme}://{host}")
        });
    format!("{origin}/api/v1{route_prefix}/{store_id}")
}

#[derive(Debug, Deserialize)]
pub(crate) struct MomoIpnBody {
    #[serde(rename = "partnerCode")]
    pub partner_code: String,
    #[serde(rename = "orderId")]
    pub order_id: String,
    #[serde(rename = "requestId")]
    pub request_id: String,
    pub amount: i64,
    #[serde(rename = "orderInfo")]
    pub order_info: String,
    #[serde(rename = "orderType")]
    pub order_type: String,
    #[serde(rename = "transId")]
    pub trans_id: i64,
    #[serde(rename = "resultCode")]
    pub result_code: i32,
    pub message: String,
    #[serde(rename = "payType")]
    pub pay_type: String,
    #[serde(rename = "responseTime")]
    pub response_time: i64,
    #[serde(rename = "extraData")]
    pub extra_data: String,
    pub signature: String,
}

#[derive(Debug, Deserialize)]
pub(crate) struct ZaloPayCallbackBody {
    pub data: String,
    pub mac: String,
}

async fn load_wallet_adapter(
    pool: &sqlx::PgPool,
    store_id: StoreId,
    master_key: &[u8],
    kind: &str,
) -> Result<(String, String, String, serde_json::Value), DomainError> {
    let store_uuid = store_id.as_uuid();
    type Row = (
        bool,
        Option<String>,
        Option<String>,
        Option<Vec<u8>>,
        serde_json::Value,
    );
    let row: Option<Row> = sqlx::query_as(
        r#"
        SELECT enabled, endpoint_url, public_identifier, secret_ciphertext, settings_json
          FROM store_adapter_configs
         WHERE store_id = $1 AND adapter_kind = $2
        "#,
    )
    .bind(store_uuid)
    .bind(kind)
    .fetch_optional(pool)
    .await?;

    let (enabled, endpoint_opt, pub_opt, ct_opt, settings) =
        row.ok_or_else(|| DomainError::Conflict {
            code: "WALLET_ADAPTER_NOT_CONFIGURED",
            message: format!("Adapter '{kind}' is not configured for this store"),
        })?;
    if !enabled {
        return Err(DomainError::Conflict {
            code: "WALLET_ADAPTER_DISABLED",
            message: format!("Adapter '{kind}' is disabled"),
        });
    }
    let endpoint = endpoint_opt
        .filter(|s| !s.trim().is_empty())
        .ok_or_else(|| DomainError::Conflict {
            code: "WALLET_ENDPOINT_MISSING",
            message: format!("Adapter '{kind}' endpoint_url is required"),
        })?;
    let pub_id = pub_opt
        .filter(|s| !s.trim().is_empty())
        .ok_or_else(|| DomainError::Conflict {
            code: "WALLET_PUBLIC_ID_MISSING",
            message: format!("Adapter '{kind}' public_identifier is required"),
        })?;
    let ct = ct_opt.ok_or_else(|| DomainError::Conflict {
        code: "WALLET_SECRET_MISSING",
        message: format!("Adapter '{kind}' secret is required"),
    })?;
    let plain = decrypt_secret_aead_fqmf2(
        master_key,
        SecretAeadContext {
            purpose: "adapter_secret_v1",
            key_version: 1,
            owner_id: store_uuid,
            subject_id: store_uuid,
        },
        &ct,
    )?;
    let secret = String::from_utf8(plain).map_err(|_| DomainError::Conflict {
        code: "WALLET_SECRET_CORRUPT",
        message: "Decrypted adapter secret is not UTF-8".to_string(),
    })?;
    Ok((endpoint, pub_id, secret, settings))
}

async fn settle_order_paid_by_clean_ref(
    pool: &sqlx::PgPool,
    store_id: StoreId,
    clean_order_ref: &str,
    amount_vnd: i64,
    workflow_name: &str,
    idem_key: &str,
) -> Result<Option<OrderId>, DomainError> {
    let store_uuid = store_id.as_uuid();
    let mut tx = pool.begin().await?;
    let ord: Option<(Uuid, i64, String)> = sqlx::query_as(
        r#"
        SELECT id, total_minor, payment_status
          FROM orders
         WHERE store_id = $1
           AND (order_number = $2 OR regexp_replace(order_number, '[^A-Za-z0-9]', '', 'g') = $2)
           FOR UPDATE
        "#,
    )
    .bind(store_uuid)
    .bind(clean_order_ref)
    .fetch_optional(&mut *tx)
    .await?;

    let Some((order_uuid, expected_total, pay_status)) = ord else {
        tx.commit().await?;
        return Ok(None);
    };
    if amount_vnd >= expected_total && pay_status != "paid" {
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
        .bind(expected_total)
        .bind(store_uuid)
        .bind(order_uuid)
        .execute(&mut *tx)
        .await?;

        sqlx::query(
            r#"
            UPDATE orders
               SET payment_status = 'paid',
                   order_status = CASE WHEN order_status = 'placed' THEN 'confirmed' ELSE order_status END,
                   updated_at = now()
             WHERE store_id = $1 AND id = $2
            "#,
        )
        .bind(store_uuid)
        .bind(order_uuid)
        .execute(&mut *tx)
        .await?;

        sqlx::query(
            r#"
            INSERT INTO workflow_runs (
                id, store_id, workflow_name, idempotency_key, status,
                input_json, output_json, started_at, finished_at
            ) VALUES ($1, $2, $3, $4, 'completed', $5, $6, now(), now())
            "#,
        )
        .bind(Uuid::new_v4())
        .bind(store_uuid)
        .bind(workflow_name)
        .bind(idem_key)
        .bind(serde_json::json!({ "order_ref": clean_order_ref, "amount_vnd": amount_vnd }))
        .bind(serde_json::json!({ "order_id": order_uuid, "paid": true }))
        .execute(&mut *tx)
        .await?;
    }
    tx.commit().await?;
    Ok(Some(OrderId::from_uuid(order_uuid)))
}

pub(crate) async fn handle_storefront_create_momo_url(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Path(order_id): Path<OrderId>,
    Json(body): Json<WalletCheckoutBody>,
) -> Result<impl IntoResponse, HttpAppError> {
    let principal = extract_storefront_principal(&state.pool, &headers)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let store_id = principal.store_id();
    let (endpoint, partner_code, secret_key, settings) = load_wallet_adapter(
        &state.pool,
        store_id,
        state.config.master_key.expose_secret().as_bytes(),
        "momo",
    )
    .await
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;

    let ord: Option<(String, String, i64)> = sqlx::query_as(
        "SELECT order_number, trim(currency), total_minor FROM orders WHERE store_id = $1 AND id = $2",
    )
    .bind(store_id.as_uuid())
    .bind(order_id.as_uuid())
    .fetch_optional(&state.pool)
    .await
    .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;
    let (order_number, ccy_str, total_minor) = ord.ok_or_else(|| {
        HttpAppError::from_domain(
            DomainError::NotFound {
                code: "ORDER_NOT_FOUND",
                message: format!("Order {order_id} not found"),
            },
            trace.request_id,
        )
    })?;
    let currency: CurrencyCode = ccy_str
        .parse()
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    if currency != CurrencyCode::VND {
        return Err(HttpAppError::from_domain(
            DomainError::Validation {
                code: "MOMO_REQUIRES_VND",
                message: "MoMo requires VND order currency".to_string(),
            },
            trace.request_id,
        ));
    }

    let access_key = settings
        .get("access_key")
        .and_then(serde_json::Value::as_str)
        .unwrap_or(&partner_code)
        .to_string();
    let client = MomoHttpClient::new(MomoClientConfig {
        partner_code,
        access_key,
        secret_key,
        api_base_url: endpoint,
    })
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;

    let resolved_ipn_url = resolve_store_scoped_callback_url(
        &body.ipn_url,
        &headers,
        "/integrations/momo/ipn",
        store_id,
    );
    let res = client
        .create_payment(&MomoCreatePaymentInput {
            order_id: order_number.clone(),
            request_id: format!("REQ-{}", Uuid::new_v4().simple()),
            amount_vnd: total_minor,
            order_info: format!("Thanh toan don {order_number}"),
            redirect_url: body.return_url,
            ipn_url: resolved_ipn_url,
            extra_data: String::new(),
        })
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;

    Ok((StatusCode::OK, Json(res)))
}

pub(crate) async fn handle_integration_momo_ipn(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    Path(store_id): Path<StoreId>,
    Json(body): Json<MomoIpnBody>,
) -> Result<impl IntoResponse, HttpAppError> {
    let (endpoint, partner_code, secret_key, settings) = load_wallet_adapter(
        &state.pool,
        store_id,
        state.config.master_key.expose_secret().as_bytes(),
        "momo",
    )
    .await
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let access_key = settings
        .get("access_key")
        .and_then(serde_json::Value::as_str)
        .unwrap_or(&partner_code)
        .to_string();
    let client = MomoHttpClient::new(MomoClientConfig {
        partner_code: partner_code.clone(),
        access_key: access_key.clone(),
        secret_key,
        api_base_url: endpoint,
    })
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;

    let canonical = format!(
        "accessKey={}&amount={}&extraData={}&message={}&orderId={}&orderInfo={}&orderType={}&partnerCode={}&payType={}&requestId={}&responseTime={}&resultCode={}&transId={}",
        access_key,
        body.amount,
        body.extra_data,
        body.message,
        body.order_id,
        body.order_info,
        body.order_type,
        body.partner_code,
        body.pay_type,
        body.request_id,
        body.response_time,
        body.result_code,
        body.trans_id
    );
    if body.partner_code.trim() != partner_code {
        return Err(HttpAppError::from_domain(
            DomainError::Unauthorized {
                code: "MOMO_PARTNER_CODE_MISMATCH",
                message: "MoMo IPN partnerCode does not match configured store partner".to_string(),
            },
            trace.request_id,
        ));
    }

    let valid = client
        .verify_ipn_signature(&canonical, &body.signature)
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    if !valid {
        return Err(HttpAppError::from_domain(
            DomainError::Unauthorized {
                code: "MOMO_SIGNATURE_INVALID",
                message: "MoMo IPN HMAC-SHA256 signature verification failed".to_string(),
            },
            trace.request_id,
        ));
    }

    let settled = if body.result_code == 0 {
        settle_order_paid_by_clean_ref(
            &state.pool,
            store_id,
            &body.order_id,
            body.amount,
            "momo.ipn",
            &body.trans_id.to_string(),
        )
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?
    } else {
        None
    };

    Ok((
        StatusCode::OK,
        Json(serde_json::json!({
            "resultCode": 0,
            "message": "Confirm Success",
            "order_id": settled,
        })),
    ))
}

pub(crate) async fn handle_storefront_create_zalopay_url(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Path(order_id): Path<OrderId>,
    Json(body): Json<WalletCheckoutBody>,
) -> Result<impl IntoResponse, HttpAppError> {
    let principal = extract_storefront_principal(&state.pool, &headers)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let store_id = principal.store_id();
    let (endpoint, app_id_str, key1, settings) = load_wallet_adapter(
        &state.pool,
        store_id,
        state.config.master_key.expose_secret().as_bytes(),
        "zalopay",
    )
    .await
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;

    let ord: Option<(String, String, String, i64)> = sqlx::query_as(
        "SELECT order_number, customer_email, trim(currency), total_minor FROM orders WHERE store_id = $1 AND id = $2",
    )
    .bind(store_id.as_uuid())
    .bind(order_id.as_uuid())
    .fetch_optional(&state.pool)
    .await
    .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;
    let (order_number, email, ccy_str, total_minor) = ord.ok_or_else(|| {
        HttpAppError::from_domain(
            DomainError::NotFound {
                code: "ORDER_NOT_FOUND",
                message: format!("Order {order_id} not found"),
            },
            trace.request_id,
        )
    })?;
    let currency: CurrencyCode = ccy_str
        .parse()
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    if currency != CurrencyCode::VND {
        return Err(HttpAppError::from_domain(
            DomainError::Validation {
                code: "ZALOPAY_REQUIRES_VND",
                message: "ZaloPay requires VND order currency".to_string(),
            },
            trace.request_id,
        ));
    }
    let app_id: i64 = app_id_str.trim().parse().map_err(|_| {
        HttpAppError::from_domain(
            DomainError::Validation {
                code: "INVALID_ZALOPAY_APP_ID",
                message: "ZaloPay app_id must be a configured numeric identifier".to_string(),
            },
            trace.request_id,
        )
    })?;
    let key2 = settings
        .get("key2")
        .and_then(serde_json::Value::as_str)
        .unwrap_or(&key1)
        .to_string();
    let client = ZaloPayHttpClient::new(ZaloPayClientConfig {
        app_id,
        key1,
        key2,
        api_base_url: endpoint,
    })
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;

    let clean_ord: String = order_number
        .chars()
        .filter(char::is_ascii_alphanumeric)
        .collect();
    let app_trans_id = format!("{}_{clean_ord}", Utc::now().format("%y%m%d"));
    let resolved_callback_url = resolve_store_scoped_callback_url(
        &body.ipn_url,
        &headers,
        "/integrations/zalopay/callback",
        store_id,
    );
    let res = client
        .create_order(&ZaloPayCreateOrderInput {
            app_trans_id,
            app_user: email,
            amount_vnd: total_minor,
            app_time_ms: Utc::now().timestamp_millis(),
            description: format!("Thanh toan don hang {order_number}"),
            embed_data_json: serde_json::json!({ "redirecturl": body.return_url }).to_string(),
            item_json: "[]".to_string(),
            callback_url: resolved_callback_url,
        })
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;

    Ok((StatusCode::OK, Json(res)))
}

pub(crate) async fn handle_integration_zalopay_callback(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    Path(store_id): Path<StoreId>,
    Json(body): Json<ZaloPayCallbackBody>,
) -> Result<impl IntoResponse, HttpAppError> {
    let (endpoint, app_id_str, key1, settings) = load_wallet_adapter(
        &state.pool,
        store_id,
        state.config.master_key.expose_secret().as_bytes(),
        "zalopay",
    )
    .await
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let app_id: i64 = app_id_str.trim().parse().map_err(|_| {
        HttpAppError::from_domain(
            DomainError::Validation {
                code: "INVALID_ZALOPAY_APP_ID",
                message: "ZaloPay app_id must be a configured numeric identifier".to_string(),
            },
            trace.request_id,
        )
    })?;
    let key2 = settings
        .get("key2")
        .and_then(serde_json::Value::as_str)
        .unwrap_or(&key1)
        .to_string();
    let client = ZaloPayHttpClient::new(ZaloPayClientConfig {
        app_id,
        key1,
        key2,
        api_base_url: endpoint,
    })
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;

    let valid = client
        .verify_callback_mac(&body.data, &body.mac)
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    if !valid {
        return Ok((
            StatusCode::OK,
            Json(serde_json::json!({ "return_code": -1, "return_message": "mac not equal" })),
        ));
    }

    let parsed: serde_json::Value = serde_json::from_str(&body.data).unwrap_or_default();
    let app_trans_id = parsed
        .get("app_trans_id")
        .and_then(serde_json::Value::as_str)
        .unwrap_or("");
    let order_ref = app_trans_id
        .split_once('_')
        .map(|(_, suffix)| suffix)
        .unwrap_or(app_trans_id);
    let amount = parsed
        .get("amount")
        .and_then(serde_json::Value::as_i64)
        .unwrap_or(0);

    let settled = settle_order_paid_by_clean_ref(
        &state.pool,
        store_id,
        order_ref,
        amount,
        "zalopay.callback",
        app_trans_id,
    )
    .await
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;

    Ok((
        StatusCode::OK,
        Json(serde_json::json!({
            "return_code": 1,
            "return_message": "success",
            "order_id": settled,
        })),
    ))
}

// =============================================================================
// 3. ENTERPRISE OIDC SSO HTTP ENDPOINTS (AUTHORIZE + HS256 ID TOKEN CALLBACK)
// =============================================================================

#[derive(Debug, Deserialize)]
pub(crate) struct SsoAuthorizeQuery {
    pub redirect_uri: String,
    pub scope: Option<String>,
}

#[derive(Debug, Deserialize)]
pub(crate) struct SsoCallbackBody {
    pub id_token: Option<String>,
    pub code: Option<String>,
    pub state: Option<String>,
    pub expected_nonce: Option<String>,
}

pub(crate) async fn handle_admin_sso_authorize(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    Path((store_id, slug)): Path<(StoreId, String)>,
    Query(q): Query<SsoAuthorizeQuery>,
) -> Result<impl IntoResponse, HttpAppError> {
    let row: Option<(String, String, bool)> = sqlx::query_as(
        r#"
        SELECT issuer_url, client_id, enabled
          FROM enterprise_sso_providers
         WHERE store_id = $1 AND slug = $2
        "#,
    )
    .bind(store_id.as_uuid())
    .bind(slug.trim().to_ascii_lowercase())
    .fetch_optional(&state.pool)
    .await
    .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;

    let (issuer_url, client_id, enabled) = row.ok_or_else(|| {
        HttpAppError::from_domain(
            DomainError::NotFound {
                code: "SSO_PROVIDER_NOT_FOUND",
                message: format!("SSO provider '{slug}' not found"),
            },
            trace.request_id,
        )
    })?;
    if !enabled {
        return Err(HttpAppError::from_domain(
            DomainError::Conflict {
                code: "SSO_PROVIDER_DISABLED",
                message: format!("SSO provider '{slug}' is disabled"),
            },
            trace.request_id,
        ));
    }

    let redirect_trimmed = q.redirect_uri.trim();
    let is_https = redirect_trimmed.starts_with("https://");
    let is_dev_loopback = !state.config.env.is_production_like()
        && (redirect_trimmed.starts_with("http://localhost")
            || redirect_trimmed.starts_with("http://127.0.0.1"));
    if (!is_https && !is_dev_loopback)
        || redirect_trimmed.contains('\r')
        || redirect_trimmed.contains('\n')
    {
        return Err(HttpAppError::from_domain(
            DomainError::Validation {
                code: "INVALID_SSO_REDIRECT_URI",
                message:
                    "SSO redirect_uri must use https:// (or loopback http:// in non-production)"
                        .to_string(),
            },
            trace.request_id,
        ));
    }

    let pkce = generate_oidc_pkce_challenge();
    PgEnterpriseIdentityRepository::store_sso_auth_state(
        &state.pool,
        store_id,
        &slug,
        &pkce,
        redirect_trimmed,
    )
    .await
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;

    let auth_endpoint = format!("{}/authorize", issuer_url.trim_end_matches('/'));
    let auth_url = build_oidc_authorization_url(&OidcAuthorizeUrlParams {
        authorization_endpoint: &auth_endpoint,
        client_id: &client_id,
        redirect_uri: redirect_trimmed,
        scope: q.scope.as_deref().unwrap_or("openid email profile"),
        pkce: &pkce,
    })
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;

    Ok((
        StatusCode::OK,
        Json(serde_json::json!({
            "authorization_url": auth_url,
            "state": pkce.state,
            "nonce": pkce.nonce,
            "code_verifier": pkce.code_verifier,
            "code_challenge_method": pkce.code_challenge_method,
        })),
    ))
}

pub(crate) async fn handle_admin_sso_callback(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    Extension(auth_limiter): Extension<crate::AdminAuthRateLimiter>,
    headers: HeaderMap,
    Path((store_id, slug)): Path<(StoreId, String)>,
    Json(body): Json<SsoCallbackBody>,
) -> Result<impl IntoResponse, HttpAppError> {
    let client_ip = if state.config.trust_proxy_headers {
        headers
            .get("x-forwarded-for")
            .and_then(|v| v.to_str().ok())
            .and_then(|s| s.split(',').next())
            .map(str::trim)
            .filter(|s| !s.is_empty())
    } else {
        None
    };
    if !auth_limiter.check_and_record(&format!("sso_cb:{}:{slug}", store_id.as_uuid()), client_ip) {
        return Err(HttpAppError::from_domain(
            DomainError::Conflict {
                code: "SSO_RATE_LIMITED",
                message: "Too many SSO callback attempts; retry shortly".to_string(),
            },
            trace.request_id,
        ));
    }

    let store_uuid = store_id.as_uuid();
    let row: Option<(String, String, Option<Vec<u8>>, bool)> = sqlx::query_as(
        r#"
        SELECT issuer_url, client_id, client_secret_ciphertext, enabled
          FROM enterprise_sso_providers
         WHERE store_id = $1 AND slug = $2
        "#,
    )
    .bind(store_uuid)
    .bind(slug.trim().to_ascii_lowercase())
    .fetch_optional(&state.pool)
    .await
    .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;

    let (issuer_url, client_id, secret_ct_opt, enabled) = row.ok_or_else(|| {
        HttpAppError::from_domain(
            DomainError::NotFound {
                code: "SSO_PROVIDER_NOT_FOUND",
                message: format!("SSO provider '{slug}' not found"),
            },
            trace.request_id,
        )
    })?;
    if !enabled {
        return Err(HttpAppError::from_domain(
            DomainError::Conflict {
                code: "SSO_PROVIDER_DISABLED",
                message: "SSO provider is disabled".to_string(),
            },
            trace.request_id,
        ));
    }

    let client_secret_opt: Option<String> = if let Some(secret_ct) = secret_ct_opt {
        let secret_bytes = decrypt_secret_aead_fqmf2(
            state.config.master_key.expose_secret().as_bytes(),
            SecretAeadContext {
                purpose: "enterprise_sso_secret_v1",
                key_version: 1,
                owner_id: store_uuid,
                subject_id: store_uuid,
            },
            &secret_ct,
        )
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
        Some(String::from_utf8_lossy(&secret_bytes).to_string())
    } else {
        None
    };

    // Support both OIDC Authorization Code + PKCE server-to-server token exchange AND direct id_token callback
    let (raw_id_token, expected_nonce): (String, Option<String>) = if let Some(code) = body
        .code
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        let raw_state = body
            .state
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .ok_or_else(|| {
                HttpAppError::from_domain(
                    DomainError::Validation {
                        code: "SSO_STATE_REQUIRED",
                        message: "OIDC authorization code callback requires state parameter"
                            .to_string(),
                    },
                    trace.request_id,
                )
            })?;
        let consumed = PgEnterpriseIdentityRepository::consume_sso_auth_state(
            &state.pool,
            store_id,
            &slug,
            raw_state,
        )
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;

        let validated_issuer = ferqora_foundation::validate_outbound_http_url(&issuer_url)
            .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
        let token_endpoint = format!("{validated_issuer}/token");
        let http = reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(12))
            .redirect(reqwest::redirect::Policy::none())
            .build()
            .map_err(|e| {
                HttpAppError::from_domain(
                    DomainError::Conflict {
                        code: "OIDC_HTTP_INIT_FAILED",
                        message: format!("Failed to initialize OIDC HTTP client: {e}"),
                    },
                    trace.request_id,
                )
            })?;

        let mut form_params = vec![
            ("grant_type", "authorization_code".to_string()),
            ("code", code.to_string()),
            ("redirect_uri", consumed.redirect_uri),
            ("client_id", client_id.clone()),
            ("code_verifier", consumed.code_verifier),
        ];
        if let Some(ref secret) = client_secret_opt {
            form_params.push(("client_secret", secret.clone()));
        }
        let resp = http
            .post(&token_endpoint)
            .form(&form_params)
            .send()
            .await
            .map_err(|_| {
                HttpAppError::from_domain(
                    DomainError::Unauthorized {
                        code: "OIDC_TOKEN_EXCHANGE_FAILED",
                        message: "Failed to exchange OIDC authorization code with provider"
                            .to_string(),
                    },
                    trace.request_id,
                )
            })?;
        if !resp.status().is_success() {
            return Err(HttpAppError::from_domain(
                DomainError::Unauthorized {
                    code: "OIDC_TOKEN_EXCHANGE_REJECTED",
                    message: format!(
                        "OIDC token endpoint rejected authorization code (HTTP {})",
                        resp.status().as_u16()
                    ),
                },
                trace.request_id,
            ));
        }
        let token_json: serde_json::Value = resp.json().await.map_err(|_| {
            HttpAppError::from_domain(
                DomainError::Unauthorized {
                    code: "OIDC_INVALID_TOKEN_RESPONSE",
                    message: "OIDC token endpoint returned invalid JSON".to_string(),
                },
                trace.request_id,
            )
        })?;
        let exchanged = token_json
            .get("id_token")
            .and_then(serde_json::Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .ok_or_else(|| {
                HttpAppError::from_domain(
                    DomainError::Unauthorized {
                        code: "OIDC_MISSING_ID_TOKEN",
                        message: "OIDC token endpoint response missing id_token".to_string(),
                    },
                    trace.request_id,
                )
            })?
            .to_string();
        (exchanged, Some(consumed.nonce))
    } else {
        let direct_tok = body
            .id_token
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .ok_or_else(|| {
                HttpAppError::from_domain(
                    DomainError::Validation {
                        code: "SSO_TOKEN_OR_CODE_REQUIRED",
                        message: "SSO callback requires either (code + state) or id_token"
                            .to_string(),
                    },
                    trace.request_id,
                )
            })?
            .to_string();
        let resolved_nonce = if let Some(raw_state) = body
            .state
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            let consumed = PgEnterpriseIdentityRepository::consume_sso_auth_state(
                &state.pool,
                store_id,
                &slug,
                raw_state,
            )
            .await
            .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
            Some(consumed.nonce)
        } else {
            body.expected_nonce.clone()
        };
        (direct_tok, resolved_nonce)
    };

    let (alg, _kid) = inspect_jwt_header(&raw_id_token)
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
    let expectations = OidcValidationExpectations {
        expected_issuer: &issuer_url,
        expected_client_id: &client_id,
        expected_nonce: expected_nonce.as_deref(),
        now_unix: Utc::now().timestamp(),
        clock_skew_seconds: 60,
    };

    let claims = if alg == "RS256" || alg == "ES256" {
        let validated_issuer = ferqora_foundation::validate_outbound_http_url(&issuer_url)
            .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
        let http = reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(10))
            .redirect(reqwest::redirect::Policy::none())
            .build()
            .map_err(|e| {
                HttpAppError::from_domain(
                    DomainError::Conflict {
                        code: "OIDC_HTTP_INIT_FAILED",
                        message: format!("Failed to initialize OIDC JWKS HTTP client: {e}"),
                    },
                    trace.request_id,
                )
            })?;
        let discovery_url = format!("{validated_issuer}/.well-known/openid-configuration");
        let jwks_uri = match http.get(&discovery_url).send().await {
            Ok(resp) if resp.status().is_success() => resp
                .json::<serde_json::Value>()
                .await
                .ok()
                .and_then(|v| {
                    v.get("jwks_uri")
                        .and_then(serde_json::Value::as_str)
                        .map(String::from)
                })
                .unwrap_or_else(|| format!("{validated_issuer}/.well-known/jwks.json")),
            _ => format!("{validated_issuer}/.well-known/jwks.json"),
        };
        let validated_jwks_uri = ferqora_foundation::validate_outbound_http_url(&jwks_uri)
            .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;
        let jwks_resp = http.get(&validated_jwks_uri).send().await.map_err(|_| {
            HttpAppError::from_domain(
                DomainError::Unauthorized {
                    code: "OIDC_JWKS_FETCH_FAILED",
                    message: "Failed to fetch OIDC JWKS document".to_string(),
                },
                trace.request_id,
            )
        })?;
        let jwks_json: serde_json::Value = jwks_resp.json().await.map_err(|_| {
            HttpAppError::from_domain(
                DomainError::Unauthorized {
                    code: "OIDC_INVALID_JWKS",
                    message: "OIDC JWKS endpoint returned invalid JSON".to_string(),
                },
                trace.request_id,
            )
        })?;
        verify_oidc_id_token_jwks(&raw_id_token, &jwks_json, &expectations)
            .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?
    } else {
        let client_secret = client_secret_opt.ok_or_else(|| {
            HttpAppError::from_domain(
                DomainError::Conflict {
                    code: "SSO_SECRET_MISSING",
                    message: "SSO client_secret is required for HS256 ID token verification"
                        .to_string(),
                },
                trace.request_id,
            )
        })?;
        verify_oidc_id_token_hs256(&raw_id_token, &client_secret, &expectations)
            .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?
    };

    if claims.email_verified == Some(false)
        || (state.config.env.is_production_like() && claims.email_verified != Some(true))
    {
        return Err(HttpAppError::from_domain(
            DomainError::Unauthorized {
                code: "SSO_EMAIL_NOT_VERIFIED",
                message: "OIDC ID token email must be verified by the identity provider"
                    .to_string(),
            },
            trace.request_id,
        ));
    }

    // Single-use ID token replay guard (prevents replaying a captured ID token before exp)
    {
        static USED_SSO_TOKENS: std::sync::OnceLock<
            std::sync::Mutex<std::collections::HashMap<String, i64>>,
        > = std::sync::OnceLock::new();
        let replay_key = format!(
            "{}:{}",
            store_uuid,
            hex::encode(Sha256::digest(raw_id_token.as_bytes()))
        );
        let now_unix = Utc::now().timestamp();
        let cache =
            USED_SSO_TOKENS.get_or_init(|| std::sync::Mutex::new(std::collections::HashMap::new()));
        if let Ok(mut guard) = cache.lock() {
            if guard.len() > 4096 {
                guard.retain(|_, exp| *exp > now_unix);
            }
            if guard.contains_key(&replay_key) {
                return Err(HttpAppError::from_domain(
                    DomainError::Unauthorized {
                        code: "SSO_TOKEN_REPLAYED",
                        message: "OIDC ID token has already been consumed".to_string(),
                    },
                    trace.request_id,
                ));
            }
            guard.insert(replay_key, claims.exp.max(now_unix + 300));
        }
    }

    let email = claims
        .email
        .as_deref()
        .map(|s| s.trim().to_ascii_lowercase())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| {
            HttpAppError::from_domain(
                DomainError::Unauthorized {
                    code: "SSO_EMAIL_CLAIM_REQUIRED",
                    message: "OIDC ID token must include email claim".to_string(),
                },
                trace.request_id,
            )
        })?;

    // Resolve federated staff user from SCIM directory or existing store staff membership
    let user_row: Option<(Uuid, String)> = sqlx::query_as(
        r#"
        SELECT u.id, u.full_name
          FROM users u
         WHERE lower(u.email) = $1
           AND u.status = 'active'
           AND (
               EXISTS (SELECT 1 FROM staff_memberships sm WHERE sm.store_id = $2 AND sm.user_id = u.id AND sm.active = true)
               OR EXISTS (SELECT 1 FROM scim_directory_users su WHERE su.store_id = $2 AND su.linked_user_id = u.id AND su.active = true)
           )
        "#,
    )
    .bind(&email)
    .bind(store_uuid)
    .fetch_optional(&state.pool)
    .await
    .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;

    let (user_id, full_name) = user_row.ok_or_else(|| {
        HttpAppError::from_domain(
            DomainError::Forbidden {
                code: "SSO_USER_NOT_PROVISIONED",
                message: format!("Federated user '{email}' is not active in this store"),
            },
            trace.request_id,
        )
    })?;

    let raw_token = format!("sso_{}{}", Uuid::new_v4().simple(), Uuid::new_v4().simple());
    let token_hash = hex::encode(Sha256::digest(raw_token.as_bytes()));
    let csrf_hash = hex::encode(Sha256::digest(format!("csrf:{raw_token}").as_bytes()));
    let expires_at = Utc::now() + chrono::Duration::hours(8);

    sqlx::query(
        r#"
        INSERT INTO sessions (
            id, user_id, store_id, token_sha256, csrf_token_sha256, mfa_verified, expires_at
        ) VALUES ($1, $2, $3, $4, $5, true, $6)
        "#,
    )
    .bind(Uuid::new_v4())
    .bind(user_id)
    .bind(store_uuid)
    .bind(&token_hash)
    .bind(&csrf_hash)
    .bind(expires_at)
    .execute(&state.pool)
    .await
    .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;

    Ok((
        StatusCode::OK,
        Json(serde_json::json!({
            "token": raw_token,
            "user_id": user_id,
            "email": email,
            "full_name": full_name,
            "store_id": store_id,
            "expires_at": expires_at,
        })),
    ))
}

// =============================================================================
// 4. MEILISEARCH LIVE CATALOG SYNC (PUSHES REAL POSTGRES PRODUCTS TO MEILISEARCH)
// =============================================================================

pub(crate) async fn handle_admin_sync_meilisearch(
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
        PermissionScope::CatalogWrite,
        Utc::now(),
    )
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;

    let store_id = scope.store_id();
    let store_uuid = store_id.as_uuid();
    let (endpoint, index_uid, api_key, _settings) = load_wallet_adapter(
        &state.pool,
        store_id,
        state.config.master_key.expose_secret().as_bytes(),
        "meilisearch",
    )
    .await
    .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;

    type ProdRow = (
        Uuid,
        String,
        String,
        Option<String>,
        String,
        Option<i64>,
        Option<String>,
        Vec<String>,
    );
    let client = MeilisearchHttpClient::new(&endpoint, Some(api_key))
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;

    const BATCH_SIZE: i64 = 500;
    let mut offset: i64 = 0;
    let mut total_indexed: usize = 0;
    let mut last_task = serde_json::Value::Null;

    loop {
        let rows: Vec<ProdRow> = sqlx::query_as(
            r#"
            SELECT p.id, p.handle, p.title, p.description_html, p.status,
                   (SELECT MIN(pr.amount_minor) FROM product_variants pv
                      JOIN prices pr ON pr.store_id = pv.store_id AND pr.variant_id = pv.id
                     WHERE pv.store_id = p.store_id AND pv.product_id = p.id) AS min_price,
                   (SELECT trim(st.default_currency) FROM stores st WHERE st.id = p.store_id) AS ccy,
                   COALESCE(
                       ARRAY(
                           SELECT c.handle
                             FROM product_categories pc
                             JOIN categories c ON c.store_id = pc.store_id AND c.id = pc.category_id
                            WHERE pc.store_id = p.store_id AND pc.product_id = p.id
                            ORDER BY c.handle ASC
                       ),
                       ARRAY[]::text[]
                   ) AS category_handles
              FROM products p
             WHERE p.store_id = $1 AND p.status = 'active'
             ORDER BY p.created_at DESC, p.id ASC
             LIMIT $2 OFFSET $3
            "#,
        )
        .bind(store_uuid)
        .bind(BATCH_SIZE)
        .bind(offset)
        .fetch_all(&state.pool)
        .await
        .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;

        let batch_len = rows.len();
        if batch_len == 0 && offset > 0 {
            break;
        }

        let docs: Vec<SearchIndexDocument> = rows
            .into_iter()
            .map(
                |(id, handle, title, desc, status, min_price, ccy, category_handles)| {
                    SearchIndexDocument {
                        id: id.to_string(),
                        store_id: store_uuid.to_string(),
                        handle,
                        title,
                        description: desc,
                        price_minor: min_price,
                        currency: ccy,
                        category_handles,
                        active: status == "active",
                    }
                },
            )
            .collect();

        total_indexed += docs.len();
        last_task = client
            .upsert_documents(&index_uid, &docs)
            .await
            .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;

        if (batch_len as i64) < BATCH_SIZE {
            break;
        }
        offset += BATCH_SIZE;
    }

    Ok((
        StatusCode::OK,
        Json(serde_json::json!({
            "index_uid": index_uid,
            "indexed_documents": total_indexed,
            "task": last_task,
        })),
    ))
}
