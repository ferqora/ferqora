//! Wave 4: Live Zalo OA / ZNS Transactional Notification Adapter (`zalo_zns.rs`).
//!
//! Normalizes Vietnamese mobile numbers (`09...` -> `849...`), encrypts OA access tokens
//! at rest via `FQMF2` AEAD, sends real HTTPS template notifications to Zalo ZNS OpenAPI,
//! and logs every delivery attempt in `zalo_zns_deliveries`.

use std::time::Duration;

use chrono::{DateTime, Utc};
use ferqora_foundation::{DomainError, OrderId, RequestId, StoreId, UserId};
use ferqora_identity::{decrypt_secret_aead_fqmf2, encrypt_secret_aead_fqmf2, SecretAeadContext};
use ferqora_observability::{AuditActorType, NewAuditEvent, PgAuditRepository};
use ferqora_store::StoreScopeGuard;
use reqwest::{redirect::Policy, Client};
use serde::{Deserialize, Serialize};
use sqlx::PgPool;
use uuid::Uuid;

/// Normalizes Vietnam phone numbers (`0901234567` / `+84901234567`) into Zalo ZNS format (`84901234567`).
pub fn normalize_vn_zns_phone(raw: &str) -> Result<String, DomainError> {
    let digits: String = raw.chars().filter(char::is_ascii_digit).collect();
    let normalized = if let Some(rest) = digits.strip_prefix('0') {
        format!("84{rest}")
    } else if digits.starts_with("84") {
        digits
    } else {
        return Err(DomainError::Validation {
            code: "INVALID_VN_PHONE",
            message: "Vietnamese phone number must start with 0 or 84".to_string(),
        });
    };
    if normalized.len() < 10 || normalized.len() > 12 {
        return Err(DomainError::Validation {
            code: "INVALID_VN_PHONE_LENGTH",
            message: "Normalized VN phone must be 10..12 digits".to_string(),
        });
    }
    Ok(normalized)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ZaloZnsConfigView {
    pub store_id: StoreId,
    pub enabled: bool,
    pub oa_id: String,
    pub api_base_url: String,
    pub has_access_token: bool,
    pub token_hint: Option<String>,
    pub templates: serde_json::Value,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct UpsertZaloZnsConfigInput {
    pub enabled: bool,
    pub oa_id: String,
    pub api_base_url: Option<String>,
    pub access_token: Option<String>,
    pub templates: Option<serde_json::Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ZaloZnsDeliveryView {
    pub id: Uuid,
    pub store_id: StoreId,
    pub order_id: Option<OrderId>,
    pub recipient_phone: String,
    pub template_id: String,
    pub tracking_id: String,
    pub status: String,
    pub provider_msg_id: Option<String>,
    pub error_message: Option<String>,
    pub created_at: DateTime<Utc>,
}

#[derive(Clone)]
pub struct ZaloZnsHttpClient {
    api_base_url: String,
    access_token: String,
    http: Client,
}

impl std::fmt::Debug for ZaloZnsHttpClient {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("ZaloZnsHttpClient")
            .field("api_base_url", &self.api_base_url)
            .field("access_token", &"[REDACTED]")
            .finish()
    }
}

impl ZaloZnsHttpClient {
    pub fn new(api_base_url: &str, access_token: &str) -> Result<Self, DomainError> {
        if access_token.trim().is_empty() {
            return Err(DomainError::Validation {
                code: "MISSING_ZALO_TOKEN",
                message: "Zalo ZNS access token is required".to_string(),
            });
        }
        let validated_url = ferqora_foundation::validate_outbound_http_url(api_base_url)?;
        let http = Client::builder()
            .timeout(Duration::from_secs(12))
            .redirect(Policy::none())
            .build()
            .map_err(|e| DomainError::Conflict {
                code: "ZALO_HTTP_CLIENT_ERROR",
                message: format!("Failed to build Zalo ZNS HTTP client: {e}"),
            })?;
        Ok(Self {
            api_base_url: validated_url,
            access_token: access_token.trim().to_string(),
            http,
        })
    }

    pub async fn send_template(
        &self,
        phone_84: &str,
        template_id: &str,
        template_data: &serde_json::Value,
        tracking_id: &str,
    ) -> Result<String, DomainError> {
        let url = format!("{}/message/template", self.api_base_url);
        let payload = serde_json::json!({
            "phone": phone_84,
            "template_id": template_id,
            "template_data": template_data,
            "tracking_id": tracking_id,
        });
        let resp = self
            .http
            .post(&url)
            .header("access_token", &self.access_token)
            .json(&payload)
            .send()
            .await
            .map_err(|e| DomainError::Conflict {
                code: "ZALO_ZNS_HTTP_ERROR",
                message: format!("Zalo ZNS request failed: {e}"),
            })?;
        if !resp.status().is_success() {
            return Err(DomainError::Conflict {
                code: "ZALO_ZNS_HTTP_STATUS",
                message: format!("Zalo ZNS returned HTTP {}", resp.status().as_u16()),
            });
        }
        let body: serde_json::Value = resp.json().await.map_err(|e| DomainError::Conflict {
            code: "ZALO_ZNS_DECODE_ERROR",
            message: format!("Zalo ZNS response decode error: {e}"),
        })?;
        let err_code = body
            .get("error")
            .and_then(serde_json::Value::as_i64)
            .unwrap_or(-1);
        if err_code != 0 {
            let msg = body
                .get("message")
                .and_then(serde_json::Value::as_str)
                .unwrap_or("Zalo ZNS returned error");
            return Err(DomainError::Conflict {
                code: "ZALO_ZNS_API_ERROR",
                message: format!("Zalo ZNS error {err_code}: {msg}"),
            });
        }
        let msg_id = body
            .get("data")
            .and_then(|d| d.get("msg_id"))
            .and_then(serde_json::Value::as_str)
            .unwrap_or(tracking_id)
            .to_string();
        Ok(msg_id)
    }
}

pub struct PgZaloZnsRepository;

impl PgZaloZnsRepository {
    pub async fn get_config(
        pool: &PgPool,
        scope: StoreScopeGuard,
    ) -> Result<Option<ZaloZnsConfigView>, DomainError> {
        let store_uuid = scope.store_id().as_uuid();
        type Row = (
            bool,
            String,
            String,
            bool,
            Option<String>,
            serde_json::Value,
            DateTime<Utc>,
        );
        let row: Option<Row> = sqlx::query_as(
            r#"
            SELECT enabled, oa_id, api_base_url, (access_token_ciphertext IS NOT NULL),
                   token_hint, templates_json, updated_at
              FROM zalo_zns_configs
             WHERE store_id = $1
            "#,
        )
        .bind(store_uuid)
        .fetch_optional(pool)
        .await?;

        Ok(row.map(|r| ZaloZnsConfigView {
            store_id: scope.store_id(),
            enabled: r.0,
            oa_id: r.1,
            api_base_url: r.2,
            has_access_token: r.3,
            token_hint: r.4,
            templates: r.5,
            updated_at: r.6,
        }))
    }

    pub async fn upsert_config(
        pool: &PgPool,
        scope: StoreScopeGuard,
        actor_id: UserId,
        request_id: RequestId,
        master_key: &[u8],
        input: &UpsertZaloZnsConfigInput,
    ) -> Result<ZaloZnsConfigView, DomainError> {
        let oa_id = input.oa_id.trim();
        if oa_id.is_empty() {
            return Err(DomainError::Validation {
                code: "MISSING_ZALO_OA_ID",
                message: "oa_id is required".to_string(),
            });
        }
        let base_url = input
            .api_base_url
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("https://business.openapi.zalo.me");
        let templates = input
            .templates
            .clone()
            .unwrap_or_else(|| serde_json::json!({}));
        let store_uuid = scope.store_id().as_uuid();

        let (ct_opt, hint_opt) = if let Some(tok) = input
            .access_token
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            let ct = encrypt_secret_aead_fqmf2(
                master_key,
                SecretAeadContext {
                    purpose: "zalo_zns_access_token_v1",
                    key_version: 1,
                    owner_id: store_uuid,
                    subject_id: store_uuid,
                },
                tok.as_bytes(),
            )?;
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

        let mut tx = pool.begin().await?;
        let (has_tok, ret_hint, updated_at): (bool, Option<String>, DateTime<Utc>) = sqlx::query_as(
            r#"
            INSERT INTO zalo_zns_configs (
                id, store_id, enabled, oa_id, api_base_url, access_token_ciphertext,
                token_hint, templates_json, updated_by, updated_at
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, now())
            ON CONFLICT (store_id) DO UPDATE SET
                enabled = EXCLUDED.enabled,
                oa_id = EXCLUDED.oa_id,
                api_base_url = EXCLUDED.api_base_url,
                access_token_ciphertext = COALESCE(EXCLUDED.access_token_ciphertext, zalo_zns_configs.access_token_ciphertext),
                token_hint = COALESCE(EXCLUDED.token_hint, zalo_zns_configs.token_hint),
                templates_json = EXCLUDED.templates_json,
                updated_by = EXCLUDED.updated_by,
                updated_at = now()
            RETURNING (access_token_ciphertext IS NOT NULL), token_hint, updated_at
            "#,
        )
        .bind(Uuid::new_v4())
        .bind(store_uuid)
        .bind(input.enabled)
        .bind(oa_id)
        .bind(base_url)
        .bind(ct_opt.as_deref())
        .bind(hint_opt.as_deref())
        .bind(&templates)
        .bind(actor_id.as_uuid())
        .fetch_one(&mut *tx)
        .await?;

        PgAuditRepository::record_in_tx(
            &mut tx,
            &NewAuditEvent {
                store_id: Some(scope.store_id()),
                actor_type: AuditActorType::Staff,
                actor_id: actor_id.as_uuid().to_string(),
                action: "notification.zalo_zns_config.updated".to_string(),
                target_type: "zalo_zns_config".to_string(),
                target_id: store_uuid.to_string(),
                request_id,
                ip_hash: None,
                metadata: serde_json::json!({ "oa_id": oa_id, "enabled": input.enabled }),
            },
        )
        .await?;
        tx.commit().await?;

        Ok(ZaloZnsConfigView {
            store_id: scope.store_id(),
            enabled: input.enabled,
            oa_id: oa_id.to_string(),
            api_base_url: base_url.to_string(),
            has_access_token: has_tok,
            token_hint: ret_hint,
            templates,
            updated_at,
        })
    }

    #[allow(clippy::too_many_arguments)]
    pub async fn send_and_record(
        pool: &PgPool,
        scope: StoreScopeGuard,
        master_key: &[u8],
        order_id: Option<OrderId>,
        raw_phone: &str,
        template_id: &str,
        template_data: &serde_json::Value,
    ) -> Result<ZaloZnsDeliveryView, DomainError> {
        let phone = normalize_vn_zns_phone(raw_phone)?;
        let store_uuid = scope.store_id().as_uuid();
        let row: Option<(bool, String, Option<Vec<u8>>)> = sqlx::query_as(
            "SELECT enabled, api_base_url, access_token_ciphertext FROM zalo_zns_configs WHERE store_id = $1",
        )
        .bind(store_uuid)
        .fetch_optional(pool)
        .await?;
        let (enabled, api_base_url, ct_opt) = row.ok_or_else(|| DomainError::Conflict {
            code: "ZALO_ZNS_NOT_CONFIGURED",
            message: "Zalo ZNS is not configured for this store".to_string(),
        })?;
        if !enabled {
            return Err(DomainError::Conflict {
                code: "ZALO_ZNS_DISABLED",
                message: "Zalo ZNS is disabled".to_string(),
            });
        }
        let ct = ct_opt.ok_or_else(|| DomainError::Conflict {
            code: "ZALO_ZNS_NO_TOKEN",
            message: "Zalo ZNS access token has not been set".to_string(),
        })?;
        let plain = decrypt_secret_aead_fqmf2(
            master_key,
            SecretAeadContext {
                purpose: "zalo_zns_access_token_v1",
                key_version: 1,
                owner_id: store_uuid,
                subject_id: store_uuid,
            },
            &ct,
        )?;
        let token = String::from_utf8_lossy(&plain).to_string();
        let client = ZaloZnsHttpClient::new(&api_base_url, &token)?;
        let tracking_id = format!("fq_zns_{}", Uuid::new_v4().simple());

        let (status, msg_id, err_msg) = match client
            .send_template(&phone, template_id.trim(), template_data, &tracking_id)
            .await
        {
            Ok(mid) => ("sent", Some(mid), None),
            Err(e) => ("failed", None, Some(e.to_string())),
        };

        let did = Uuid::new_v4();
        let created_at: DateTime<Utc> = sqlx::query_scalar(
            r#"
            INSERT INTO zalo_zns_deliveries (
                id, store_id, order_id, recipient_phone, template_id, tracking_id,
                status, provider_msg_id, error_message
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
            RETURNING created_at
            "#,
        )
        .bind(did)
        .bind(store_uuid)
        .bind(order_id.map(OrderId::as_uuid))
        .bind(&phone)
        .bind(template_id.trim())
        .bind(&tracking_id)
        .bind(status)
        .bind(msg_id.as_deref())
        .bind(err_msg.as_deref())
        .fetch_one(pool)
        .await?;

        Ok(ZaloZnsDeliveryView {
            id: did,
            store_id: scope.store_id(),
            order_id,
            recipient_phone: phone,
            template_id: template_id.trim().to_string(),
            tracking_id,
            status: status.to_string(),
            provider_msg_id: msg_id,
            error_message: err_msg,
            created_at,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    #[test]
    fn normalizes_vn_mobile_numbers() {
        assert_eq!(
            normalize_vn_zns_phone("0901 234 567").unwrap(),
            "84901234567"
        );
        assert_eq!(
            normalize_vn_zns_phone("+84987654321").unwrap(),
            "84987654321"
        );
        assert!(normalize_vn_zns_phone("12345").is_err());
    }

    #[tokio::test]
    async fn zalo_zns_http_client_sends_template_over_http() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();

        let server = tokio::spawn(async move {
            let (mut stream, _) = listener.accept().await.unwrap();
            let mut buf = vec![0_u8; 4096];
            let _ = stream.read(&mut buf).await.unwrap();
            let json = r#"{"error":0,"message":"Success","data":{"msg_id":"zns_msg_001"}}"#;
            let resp = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                json.len(),
                json
            );
            stream.write_all(resp.as_bytes()).await.unwrap();
        });

        let client = ZaloZnsHttpClient::new(&format!("http://{addr}"), "oa_tok_live").unwrap();
        let msg_id = client
            .send_template(
                "84901234567",
                "tmpl_order_ok",
                &serde_json::json!({ "order_code": "ORD-001", "amount": "250.000đ" }),
                "trk_1",
            )
            .await
            .unwrap();
        assert_eq!(msg_id, "zns_msg_001");
        server.await.unwrap();
    }
}
