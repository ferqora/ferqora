//! Background worker dispatch helpers for 2-way marketplace inventory sync
//! (`marketplace_sync` jobs) and incremental SIEM `webhook_ndjson` streaming.
//!
//! Lives in `ferqora-extension` (`L2`) so `ferqora-worker` stays strictly within
//! the documented L0-L4 crate DAG (`ferqora-extension` already owns outbound
//! HTTP transport, SSRF enforcement, and `ferqora-identity` secret decryption).

use std::time::Duration;

use chrono::{DateTime, Utc};
use ferqora_foundation::{validate_outbound_http_url, DomainError};
use ferqora_identity::{decrypt_secret_aead_fqmf2, SecretAeadContext};
use hmac::{Hmac, Mac};
use reqwest::{redirect::Policy, Client};
use sha2::Sha256;
use sqlx::PgPool;
use uuid::Uuid;

type HmacSha256 = Hmac<Sha256>;

fn hmac_sha256_hex(secret: &str, data: &str) -> Result<String, DomainError> {
    let mut mac =
        HmacSha256::new_from_slice(secret.as_bytes()).map_err(|_| DomainError::Validation {
            code: "INVALID_HMAC_SECRET",
            message: "HMAC secret must be valid bytes".to_string(),
        })?;
    mac.update(data.as_bytes());
    Ok(hex::encode(mac.finalize().into_bytes()))
}

/// Claims up to `batch_size` due `marketplace_sync` (`push_inventory`) jobs using
/// `FOR UPDATE SKIP LOCKED` and pushes live PostgreSQL available inventory
/// (`SUM(GREATEST(0, on_hand - reserved - allocated))`) to Shopee or TikTok Shop.
pub async fn dispatch_marketplace_sync_jobs_batch(
    pool: &PgPool,
    master_key: &[u8],
    batch_size: u32,
) -> Result<usize, DomainError> {
    let limit = i64::from(batch_size.clamp(1, 50));
    let claimed_sync_jobs: Vec<(Uuid, Option<Uuid>, serde_json::Value, i32, i32)> = sqlx::query_as(
        r#"
        WITH due AS (
            SELECT id FROM jobs
             WHERE queue_name = 'marketplace_sync'
               AND job_type = 'push_inventory'
               AND status = 'queued'
               AND run_at <= now()
             ORDER BY run_at ASC
             LIMIT $1
             FOR UPDATE SKIP LOCKED
        )
        UPDATE jobs
           SET status = 'running',
               attempts = attempts + 1
          FROM due
         WHERE jobs.id = due.id
        RETURNING jobs.id, jobs.store_id, jobs.payload, jobs.attempts, jobs.max_attempts
        "#,
    )
    .bind(limit)
    .fetch_all(pool)
    .await?;

    if claimed_sync_jobs.is_empty() {
        return Ok(0);
    }

    let http = Client::builder()
        .timeout(Duration::from_secs(15))
        .redirect(Policy::none())
        .build()
        .map_err(|e| DomainError::Conflict {
            code: "MARKETPLACE_HTTP_INIT_FAILED",
            message: format!("Failed to initialize marketplace HTTP client: {e}"),
        })?;

    let mut executed = 0_usize;
    for (job_id, store_opt, payload, attempts, max_attempts) in claimed_sync_jobs {
        let channel = payload
            .get("channel")
            .and_then(serde_json::Value::as_str)
            .unwrap_or_default()
            .trim()
            .to_ascii_lowercase();

        let push_result = if let (Some(store_uuid), false) = (store_opt, channel.is_empty()) {
            push_store_channel_inventory(pool, &http, master_key, store_uuid, &channel)
                .await
                .map(|_| store_uuid)
        } else {
            Err(DomainError::Validation {
                code: "INVALID_MARKETPLACE_JOB",
                message: "marketplace_sync job missing store_id or channel".to_string(),
            })
        };

        match push_result {
            Ok(store_uuid) => {
                sqlx::query(
                    "UPDATE jobs SET status = 'succeeded', completed_at = now(), last_error = NULL WHERE id = $1",
                )
                .bind(job_id)
                .execute(pool)
                .await?;
                sqlx::query(
                    "UPDATE marketplace_channel_connections SET last_synced_at = now() WHERE store_id = $1 AND channel = $2",
                )
                .bind(store_uuid)
                .bind(&channel)
                .execute(pool)
                .await?;
                executed += 1;
            }
            Err(err) => {
                let next_status = if attempts >= max_attempts {
                    "dead_letter"
                } else {
                    "queued"
                };
                let backoff_secs = (30_i64 << attempts.clamp(0, 6)).min(3600);
                sqlx::query(
                    r#"
                    UPDATE jobs
                       SET status = $1,
                           last_error = $2,
                           run_at = now() + ($3 * interval '1 second')
                     WHERE id = $4
                    "#,
                )
                .bind(next_status)
                .bind(err.to_string())
                .bind(backoff_secs)
                .bind(job_id)
                .execute(pool)
                .await?;
                tracing::warn!(
                    job_id = %job_id,
                    channel = %channel,
                    attempts,
                    next_status,
                    error = %err,
                    "Marketplace inventory sync job failed"
                );
            }
        }
    }

    Ok(executed)
}

async fn push_store_channel_inventory(
    pool: &PgPool,
    http: &Client,
    master_key: &[u8],
    store_uuid: Uuid,
    channel: &str,
) -> Result<usize, DomainError> {
    type ConnRow = (String, String, String, Vec<u8>, Option<Vec<u8>>, bool);
    let conn: Option<ConnRow> = sqlx::query_as(
        r#"
        SELECT shop_id, partner_id, api_base_url, secret_ciphertext, access_token_ciphertext, enabled
          FROM marketplace_channel_connections
         WHERE store_id = $1 AND channel = $2
        "#,
    )
    .bind(store_uuid)
    .bind(channel)
    .fetch_optional(pool)
    .await?;

    let (shop_id, partner_id, api_base_url, sec_ct, tok_ct, enabled) =
        conn.ok_or_else(|| DomainError::NotFound {
            code: "MARKETPLACE_CHANNEL_NOT_CONFIGURED",
            message: format!("Marketplace channel '{channel}' is not configured"),
        })?;
    if !enabled {
        return Err(DomainError::Conflict {
            code: "MARKETPLACE_CHANNEL_DISABLED",
            message: format!("Marketplace channel '{channel}' is disabled"),
        });
    }

    let validated_base = validate_outbound_http_url(&api_base_url)?;
    let secret = String::from_utf8(decrypt_secret_aead_fqmf2(
        master_key,
        SecretAeadContext {
            purpose: "marketplace_secret_v1",
            key_version: 1,
            owner_id: store_uuid,
            subject_id: store_uuid,
        },
        &sec_ct,
    )?)
    .map_err(|_| DomainError::Conflict {
        code: "MARKETPLACE_SECRET_CORRUPT",
        message: "Invalid UTF-8 marketplace secret".to_string(),
    })?;
    let access_token = match tok_ct {
        Some(ct) => String::from_utf8(decrypt_secret_aead_fqmf2(
            master_key,
            SecretAeadContext {
                purpose: "marketplace_access_token_v1",
                key_version: 1,
                owner_id: store_uuid,
                subject_id: store_uuid,
            },
            &ct,
        )?)
        .unwrap_or_default(),
        None => String::new(),
    };

    let mappings: Vec<(String, String, i64)> = sqlx::query_as(
        r#"
        SELECT m.external_item_id, m.external_sku,
               COALESCE(SUM(GREATEST(0, b.on_hand - b.reserved - b.allocated)), 0)::bigint AS avail
          FROM marketplace_sku_mappings m
          LEFT JOIN inventory_balances b ON b.store_id = m.store_id AND b.variant_id = m.variant_id
         WHERE m.store_id = $1 AND m.channel = $2 AND m.sync_inventory = true
         GROUP BY m.external_item_id, m.external_sku
        "#,
    )
    .bind(store_uuid)
    .bind(channel)
    .fetch_all(pool)
    .await?;

    let shop_id = shop_id.trim();
    let partner_id = partner_id.trim();
    let secret = secret.trim();
    let access_token = access_token.trim();

    match channel {
        "shopee" => {
            for (item_id, _sku, avail) in &mappings {
                let path = "/api/v2/product/update_stock";
                let ts = Utc::now().timestamp();
                let base_str = format!("{partner_id}{path}{ts}{access_token}{shop_id}");
                let sign = hmac_sha256_hex(secret, &base_str)?;
                let url = format!(
                    "{validated_base}{path}?partner_id={partner_id}&timestamp={ts}&access_token={access_token}&shop_id={shop_id}&sign={sign}"
                );
                let resp = http
                    .post(&url)
                    .json(&serde_json::json!({
                        "item_id": item_id.parse::<i64>().unwrap_or(0),
                        "stock_list": [{ "normal_stock": (*avail).max(0) }]
                    }))
                    .send()
                    .await
                    .map_err(|e| DomainError::Conflict {
                        code: "SHOPEE_PUSH_STOCK_ERROR",
                        message: format!(
                            "Shopee update_stock request failed (status={:?}, timeout={}, connect={})",
                            e.status().map(|s| s.as_u16()),
                            e.is_timeout(),
                            e.is_connect()
                        ),
                    })?;
                if !resp.status().is_success() {
                    return Err(DomainError::Conflict {
                        code: "SHOPEE_PUSH_STOCK_HTTP_ERROR",
                        message: format!(
                            "Shopee update_stock returned HTTP {}",
                            resp.status().as_u16()
                        ),
                    });
                }
            }
        }
        "tiktok_shop" => {
            for (item_id, sku, avail) in &mappings {
                let path = format!("/product/202309/products/{item_id}/inventory/update");
                let ts = Utc::now().timestamp();
                let body = serde_json::json!({
                    "skus": [{ "id": sku, "inventory": [{ "quantity": (*avail).max(0) }] }]
                });
                let body_str = serde_json::to_string(&body).unwrap_or_default();
                let sign_input = format!(
                    "{secret}{path}app_key{partner_id}shop_cipher{shop_id}timestamp{ts}{body_str}{secret}"
                );
                let sign = hmac_sha256_hex(secret, &sign_input)?;
                let url = format!(
                    "{validated_base}{path}?app_key={partner_id}&shop_cipher={shop_id}&timestamp={ts}&sign={sign}"
                );
                let resp = http
                    .post(&url)
                    .header("x-tts-access-token", access_token)
                    .json(&body)
                    .send()
                    .await
                    .map_err(|e| DomainError::Conflict {
                        code: "TIKTOK_PUSH_STOCK_ERROR",
                        message: format!(
                            "TikTok Shop inventory update failed (status={:?}, timeout={}, connect={})",
                            e.status().map(|s| s.as_u16()),
                            e.is_timeout(),
                            e.is_connect()
                        ),
                    })?;
                if !resp.status().is_success() {
                    return Err(DomainError::Conflict {
                        code: "TIKTOK_PUSH_STOCK_HTTP_ERROR",
                        message: format!(
                            "TikTok Shop inventory update returned HTTP {}",
                            resp.status().as_u16()
                        ),
                    });
                }
            }
        }
        other => {
            return Err(DomainError::Validation {
                code: "MARKETPLACE_PUSH_UNSUPPORTED",
                message: format!("Live stock push supports shopee and tiktok_shop (got '{other}')"),
            });
        }
    }

    Ok(mappings.len())
}

/// Streams incremental redacted `audit_events` to enabled `siem_sink_configs`
/// configured with `sink_kind = 'webhook_ndjson'`, advancing `last_delivered_at`.
pub async fn dispatch_siem_webhook_ndjson_batch(
    pool: &PgPool,
    master_key: &[u8],
) -> Result<usize, DomainError> {
    type SiemSinkRow = (Uuid, Uuid, String, Option<Vec<u8>>, Option<DateTime<Utc>>);
    let sinks: Vec<SiemSinkRow> = sqlx::query_as(
        r#"
        SELECT id, store_id, endpoint_url, auth_token_ciphertext, last_delivered_at
          FROM siem_sink_configs
         WHERE enabled = true AND sink_kind = 'webhook_ndjson'
         LIMIT 20
        "#,
    )
    .fetch_all(pool)
    .await?;

    if sinks.is_empty() {
        return Ok(0);
    }

    let Ok(http) = Client::builder()
        .timeout(Duration::from_secs(10))
        .redirect(Policy::none())
        .build()
    else {
        return Ok(0);
    };

    let mut streamed = 0_usize;
    for (sink_id, store_uuid, endpoint_url, token_ct_opt, last_deliv) in sinks {
        let validated_ep = match validate_outbound_http_url(&endpoint_url) {
            Ok(u) => u,
            Err(err) => {
                let _ = sqlx::query(
                    "UPDATE siem_sink_configs SET last_delivery_error = $1 WHERE id = $2",
                )
                .bind(err.to_string())
                .bind(sink_id)
                .execute(pool)
                .await;
                continue;
            }
        };

        type AuditRow = (
            Uuid,
            String,
            String,
            String,
            String,
            String,
            serde_json::Value,
            DateTime<Utc>,
        );
        let events: Vec<AuditRow> = sqlx::query_as(
            r#"
            SELECT id, actor_type, actor_id, action, target_type, target_id, metadata, occurred_at
              FROM audit_events
             WHERE store_id = $1
               AND occurred_at > COALESCE($2, now() - interval '24 hours')
             ORDER BY occurred_at ASC
             LIMIT 100
            "#,
        )
        .bind(store_uuid)
        .bind(last_deliv)
        .fetch_all(pool)
        .await?;

        if events.is_empty() {
            continue;
        }

        let last_ts = events.last().map(|e| e.7);
        let mut ndjson = String::new();
        for (eid, atype, aid, act, ttype, tid, meta, ts) in &events {
            let line = serde_json::json!({
                "id": eid,
                "store_id": store_uuid,
                "actor_type": atype,
                "actor_id": aid,
                "action": act,
                "target_type": ttype,
                "target_id": tid,
                "metadata": ferqora_observability::redact_sensitive_json(meta),
                "occurred_at": ts,
            });
            if let Ok(s) = serde_json::to_string(&line) {
                ndjson.push_str(&s);
                ndjson.push('\n');
            }
        }

        let mut req = http
            .post(&validated_ep)
            .header("Content-Type", "application/x-ndjson")
            .body(ndjson);
        if let Some(ct) = token_ct_opt {
            if let Ok(plain) = decrypt_secret_aead_fqmf2(
                master_key,
                SecretAeadContext {
                    purpose: "siem_auth_token_v1",
                    key_version: 1,
                    owner_id: store_uuid,
                    subject_id: store_uuid,
                },
                &ct,
            ) {
                let token = String::from_utf8_lossy(&plain).to_string();
                req = req.bearer_auth(token);
            }
        }

        match req.send().await {
            Ok(resp) if resp.status().is_success() => {
                let _ = sqlx::query(
                    "UPDATE siem_sink_configs SET last_delivered_at = $1, last_delivery_error = NULL WHERE id = $2",
                )
                .bind(last_ts)
                .bind(sink_id)
                .execute(pool)
                .await;
                streamed += events.len();
            }
            Ok(resp) => {
                let msg = format!("SIEM sink returned HTTP {}", resp.status().as_u16());
                tracing::warn!(sink_id = %sink_id, error = %msg, "SIEM webhook delivery rejected");
                let _ = sqlx::query(
                    "UPDATE siem_sink_configs SET last_delivery_error = $1 WHERE id = $2",
                )
                .bind(msg)
                .bind(sink_id)
                .execute(pool)
                .await;
            }
            Err(err) => {
                let msg = format!(
                    "SIEM webhook transport error (timeout={}, connect={})",
                    err.is_timeout(),
                    err.is_connect()
                );
                tracing::warn!(sink_id = %sink_id, error = %msg, "SIEM webhook delivery failed");
                let _ = sqlx::query(
                    "UPDATE siem_sink_configs SET last_delivery_error = $1 WHERE id = $2",
                )
                .bind(msg)
                .bind(sink_id)
                .execute(pool)
                .await;
            }
        }
    }

    Ok(streamed)
}
