//! Wave 5: Roadmap Closure — Carrier Status Webhooks with Atomic Auto-Restock,
//! 2-Way Marketplace Channel Sync (`Shopee`, `TikTok Shop`, `Lazada`), & Admin Declarative UI Widgets.

use std::time::Duration;

use chrono::{DateTime, Utc};
use ferqora_foundation::{
    CurrencyCode, DomainError, OrderId, RequestId, StoreId, UserId, VariantId,
};
use ferqora_identity::{decrypt_secret_aead_fqmf2, encrypt_secret_aead_fqmf2, SecretAeadContext};
use ferqora_observability::{AuditActorType, NewAuditEvent, PgAuditRepository};
use ferqora_store::StoreScopeGuard;
use hmac::{Hmac, Mac};
use reqwest::{redirect::Policy, Client};
use serde::{Deserialize, Serialize};
use sha2::Sha256;
use sqlx::PgPool;
use subtle::ConstantTimeEq;
use uuid::Uuid;

use crate::post_order::PgWorkflowRunRepository;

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

fn mask_secret(raw: &str) -> String {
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

// =============================================================================
// 1. CARRIER WEBHOOK PROCESSOR (AUTO-STATUS + COD UPDATE + AUTO-RESTOCK ON RETURN)
// =============================================================================

#[derive(Debug, Clone, Deserialize)]
pub struct CarrierWebhookPayload {
    pub tracking_code: String,
    pub status: String,
    pub cod_collected_minor: Option<i64>,
    pub note: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct CarrierWebhookOutcome {
    pub matched: bool,
    pub order_id: Option<OrderId>,
    pub tracking_code: String,
    pub normalized_status: String,
    pub restocked_units: i64,
}

pub struct PgCarrierWebhookProcessor;

impl PgCarrierWebhookProcessor {
    /// Processes a live shipping carrier webhook (`ghn`, `ghtk`, `viettel_post`, etc.):
    /// 1. Verifies store carrier API/webhook token in constant time (FQMF2 encrypted).
    /// 2. Updates `shipping_carrier_shipments.status`, `orders.fulfillment_status`, and `cod_reconciliations.status`.
    /// 3. When status transitions to `returned` / `returned_to_sender`, atomically restocks `inventory_balances.on_hand`
    ///    and appends immutable `inventory_movements` (`return_restock`) entries (idempotent via status guard).
    pub async fn process_webhook(
        pool: &PgPool,
        store_id: StoreId,
        master_key: &[u8],
        carrier_code: &str,
        provided_secret: &str,
        payload: &CarrierWebhookPayload,
    ) -> Result<CarrierWebhookOutcome, DomainError> {
        let store_uuid = store_id.as_uuid();
        let cc = carrier_code.trim().to_ascii_lowercase();
        let ct_row: Option<(Vec<u8>, bool)> = sqlx::query_as(
            "SELECT api_token_ciphertext, enabled FROM shipping_carrier_configs WHERE store_id = $1 AND carrier_code = $2",
        )
        .bind(store_uuid)
        .bind(&cc)
        .fetch_optional(pool)
        .await?;

        let (ct, enabled) = ct_row.ok_or_else(|| DomainError::Unauthorized {
            code: "CARRIER_WEBHOOK_UNCONFIGURED",
            message: format!("Carrier '{cc}' is not configured for this store"),
        })?;
        if !enabled {
            return Err(DomainError::Conflict {
                code: "CARRIER_DISABLED",
                message: format!("Carrier '{cc}' is disabled"),
            });
        }
        let expected = decrypt_secret_aead_fqmf2(
            master_key,
            SecretAeadContext {
                purpose: "shipping_carrier_token_v1",
                key_version: 1,
                owner_id: store_uuid,
                subject_id: store_uuid,
            },
            &ct,
        )?;
        let provided = provided_secret.trim().as_bytes();
        if expected.len() != provided.len() || !bool::from(expected.as_slice().ct_eq(provided)) {
            return Err(DomainError::Unauthorized {
                code: "CARRIER_WEBHOOK_SECRET_INVALID",
                message: "Invalid carrier webhook token".to_string(),
            });
        }

        let normalized = match payload.status.trim().to_ascii_lowercase().as_str() {
            "picked" | "picking" | "picked_up" => "picked_up",
            "delivering" | "in_transit" | "shipping" => "in_transit",
            "delivered" | "completed" => "delivered",
            "returned" | "return" | "returned_to_sender" | "returning" => "returned",
            "cancelled" | "cancel" => "cancelled",
            other => {
                return Err(DomainError::Validation {
                    code: "UNSUPPORTED_CARRIER_STATUS",
                    message: format!("Unsupported carrier webhook status '{other}'"),
                });
            }
        };

        let mut tx = pool.begin().await?;
        let ship: Option<(Uuid, Uuid, String)> = sqlx::query_as(
            r#"
            SELECT id, order_id, carrier_status
              FROM shipping_carrier_shipments
             WHERE store_id = $1 AND carrier_code = $2 AND external_order_code = $3
               FOR UPDATE
            "#,
        )
        .bind(store_uuid)
        .bind(&cc)
        .bind(payload.tracking_code.trim())
        .fetch_optional(&mut *tx)
        .await?;

        let Some((ship_id, order_uuid, prev_status)) = ship else {
            tx.commit().await?;
            return Ok(CarrierWebhookOutcome {
                matched: false,
                order_id: None,
                tracking_code: payload.tracking_code.trim().to_string(),
                normalized_status: normalized.to_string(),
                restocked_units: 0,
            });
        };

        sqlx::query(
            "UPDATE shipping_carrier_shipments SET carrier_status = $1, updated_at = now() WHERE store_id = $2 AND id = $3",
        )
        .bind(normalized)
        .bind(store_uuid)
        .bind(ship_id)
        .execute(&mut *tx)
        .await?;

        let mut restocked_units = 0_i64;
        match normalized {
            "delivered" => {
                sqlx::query(
                    "UPDATE orders SET fulfillment_status = 'fulfilled', updated_at = now() WHERE store_id = $1 AND id = $2",
                )
                .bind(store_uuid)
                .bind(order_uuid)
                .execute(&mut *tx)
                .await?;
                if let Some(cod_m) = payload.cod_collected_minor {
                    sqlx::query(
                        r#"
                        UPDATE cod_reconciliations
                           SET collected_cod_minor = GREATEST(collected_cod_minor, $1),
                               status = CASE WHEN status = 'pending_collection' THEN 'collected_by_carrier' ELSE status END,
                               updated_at = now()
                         WHERE store_id = $2 AND order_id = $3
                        "#,
                    )
                    .bind(cod_m.max(0))
                    .bind(store_uuid)
                    .bind(order_uuid)
                    .execute(&mut *tx)
                    .await?;
                }
            }
            "returned" => {
                sqlx::query(
                    "UPDATE orders SET return_status = 'returned', updated_at = now() WHERE store_id = $1 AND id = $2",
                )
                .bind(store_uuid)
                .bind(order_uuid)
                .execute(&mut *tx)
                .await?;
                sqlx::query(
                    "UPDATE cod_reconciliations SET status = 'returned_to_sender', updated_at = now() WHERE store_id = $1 AND order_id = $2",
                )
                .bind(store_uuid)
                .bind(order_uuid)
                .execute(&mut *tx)
                .await?;

                // Idempotent auto-restock ONLY on first transition into 'returned'
                if prev_status != "returned" {
                    let lines: Vec<(Option<Uuid>, i32)> = sqlx::query_as(
                        "SELECT variant_id, quantity FROM order_lines WHERE store_id = $1 AND order_id = $2",
                    )
                    .bind(store_uuid)
                    .bind(order_uuid)
                    .fetch_all(&mut *tx)
                    .await?;

                    for (vid_opt, qty) in lines {
                        if let Some(vid) = vid_opt {
                            let bal: Option<(Uuid, Uuid)> = sqlx::query_as(
                                r#"
                                SELECT id, location_id
                                  FROM inventory_balances
                                 WHERE store_id = $1 AND variant_id = $2
                                 ORDER BY updated_at DESC
                                 LIMIT 1
                                   FOR UPDATE
                                "#,
                            )
                            .bind(store_uuid)
                            .bind(vid)
                            .fetch_optional(&mut *tx)
                            .await?;

                            if let Some((bal_id, loc_id)) = bal {
                                sqlx::query(
                                    "UPDATE inventory_balances SET on_hand = on_hand + $1, version = version + 1, updated_at = now() WHERE store_id = $2 AND id = $3",
                                )
                                .bind(i64::from(qty))
                                .bind(store_uuid)
                                .bind(bal_id)
                                .execute(&mut *tx)
                                .await?;

                                sqlx::query(
                                    r#"
                                    INSERT INTO inventory_movements (
                                        id, store_id, balance_id, variant_id, location_id,
                                        movement_type, quantity_delta, reference_type, reference_id, reason
                                    ) VALUES ($1, $2, $3, $4, $5, 'return_restock', $6, 'carrier_return_webhook', $7, $8)
                                    "#,
                                )
                                .bind(Uuid::new_v4())
                                .bind(store_uuid)
                                .bind(bal_id)
                                .bind(vid)
                                .bind(loc_id)
                                .bind(i64::from(qty))
                                .bind(ship_id)
                                .bind(format!("Auto-restock from {cc} return ({})", payload.tracking_code.trim()))
                                .execute(&mut *tx)
                                .await?;

                                restocked_units += i64::from(qty);
                            }
                        }
                    }
                }
            }
            _ => {}
        }

        let _ = PgWorkflowRunRepository::record_completed_in_tx(
            &mut tx,
            store_uuid,
            None,
            "carrier.webhook.processed",
            Some(&format!(
                "{cc}:{}:{normalized}",
                payload.tracking_code.trim()
            )),
            &serde_json::json!({
                "carrier": cc,
                "tracking_code": payload.tracking_code.trim(),
                "status": normalized,
            }),
            &serde_json::json!({
                "order_id": order_uuid,
                "restocked_units": restocked_units,
            }),
            &[
                (
                    "verify_carrier_secret",
                    "completed",
                    serde_json::json!({ "carrier": cc }),
                ),
                (
                    "update_shipment_and_order",
                    "completed",
                    serde_json::json!({ "status": normalized }),
                ),
                (
                    "auto_restock_if_returned",
                    "completed",
                    serde_json::json!({ "restocked_units": restocked_units }),
                ),
            ],
        )
        .await?;

        tx.commit().await?;
        Ok(CarrierWebhookOutcome {
            matched: true,
            order_id: Some(OrderId::from_uuid(order_uuid)),
            tracking_code: payload.tracking_code.trim().to_string(),
            normalized_status: normalized.to_string(),
            restocked_units,
        })
    }
}

// =============================================================================
// 2. LIVE SHOPEE & TIKTOK SHOP 2-WAY MARKETPLACE SYNC
// =============================================================================

pub struct ShopeeHttpClient {
    api_base_url: String,
    partner_id: String,
    shop_id: String,
    partner_key: String,
    access_token: String,
    http: Client,
}

impl ShopeeHttpClient {
    pub fn new(
        api_base_url: &str,
        partner_id: &str,
        shop_id: &str,
        partner_key: &str,
        access_token: &str,
    ) -> Result<Self, DomainError> {
        let validated_url = ferqora_foundation::validate_outbound_http_url(api_base_url)?;
        let http = Client::builder()
            .timeout(Duration::from_secs(15))
            .redirect(Policy::none())
            .build()
            .map_err(|e| DomainError::Conflict {
                code: "SHOPEE_HTTP_INIT_FAILED",
                message: format!("Failed to initialize Shopee HTTP client: {e}"),
            })?;
        Ok(Self {
            api_base_url: validated_url,
            partner_id: partner_id.trim().to_string(),
            shop_id: shop_id.trim().to_string(),
            partner_key: partner_key.trim().to_string(),
            access_token: access_token.trim().to_string(),
            http,
        })
    }

    pub async fn push_stock(
        &self,
        external_item_id: &str,
        normal_stock: i64,
    ) -> Result<serde_json::Value, DomainError> {
        let path = "/api/v2/product/update_stock";
        let ts = Utc::now().timestamp();
        let base_str = format!(
            "{}{}{}{}{}",
            self.partner_id, path, ts, self.access_token, self.shop_id
        );
        let sign = hmac_sha256_hex(&self.partner_key, &base_str)?;
        let url = format!(
            "{}{}?partner_id={}&timestamp={}&access_token={}&shop_id={}&sign={}",
            self.api_base_url, path, self.partner_id, ts, self.access_token, self.shop_id, sign
        );
        let resp = self
            .http
            .post(&url)
            .json(&serde_json::json!({
                "item_id": external_item_id.parse::<i64>().unwrap_or(0),
                "stock_list": [{ "normal_stock": normal_stock.max(0) }]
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
        resp.json().await.map_err(|e| DomainError::Conflict {
            code: "SHOPEE_INVALID_JSON",
            message: format!("Invalid Shopee response JSON: {e}"),
        })
    }
}

pub struct TikTokShopHttpClient {
    api_base_url: String,
    app_key: String,
    shop_id: String,
    app_secret: String,
    access_token: String,
    http: Client,
}

impl TikTokShopHttpClient {
    pub fn new(
        api_base_url: &str,
        app_key: &str,
        shop_id: &str,
        app_secret: &str,
        access_token: &str,
    ) -> Result<Self, DomainError> {
        let validated_url = ferqora_foundation::validate_outbound_http_url(api_base_url)?;
        let http = Client::builder()
            .timeout(Duration::from_secs(15))
            .redirect(Policy::none())
            .build()
            .map_err(|e| DomainError::Conflict {
                code: "TIKTOK_HTTP_INIT_FAILED",
                message: format!("Failed to initialize TikTok Shop HTTP client: {e}"),
            })?;
        Ok(Self {
            api_base_url: validated_url,
            app_key: app_key.trim().to_string(),
            shop_id: shop_id.trim().to_string(),
            app_secret: app_secret.trim().to_string(),
            access_token: access_token.trim().to_string(),
            http,
        })
    }

    pub async fn push_stock(
        &self,
        external_item_id: &str,
        external_sku: &str,
        available_stock: i64,
    ) -> Result<serde_json::Value, DomainError> {
        let path = format!("/product/202309/products/{external_item_id}/inventory/update");
        let ts = Utc::now().timestamp();
        let body = serde_json::json!({
            "skus": [{ "id": external_sku, "inventory": [{ "quantity": available_stock.max(0) }] }]
        });
        let body_str = serde_json::to_string(&body).unwrap_or_default();
        let sign_input = format!(
            "{}{}app_key{}shop_cipher{}timestamp{}{}{}",
            self.app_secret, path, self.app_key, self.shop_id, ts, body_str, self.app_secret
        );
        let sign = hmac_sha256_hex(&self.app_secret, &sign_input)?;
        let url = format!(
            "{}{}?app_key={}&shop_cipher={}&timestamp={}&sign={}",
            self.api_base_url, path, self.app_key, self.shop_id, ts, sign
        );
        let resp = self
            .http
            .post(&url)
            .header("x-tts-access-token", &self.access_token)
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
        resp.json().await.map_err(|e| DomainError::Conflict {
            code: "TIKTOK_INVALID_JSON",
            message: format!("Invalid TikTok Shop response JSON: {e}"),
        })
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MarketplaceChannelView {
    pub id: Uuid,
    pub store_id: StoreId,
    pub channel: String,
    pub shop_id: String,
    pub partner_id: String,
    pub api_base_url: String,
    pub secret_hint: String,
    pub enabled: bool,
    pub last_synced_at: Option<DateTime<Utc>>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct UpsertMarketplaceChannelInput {
    pub channel: String,
    pub shop_id: String,
    pub partner_id: String,
    pub api_base_url: String,
    pub api_secret: String,
    pub access_token: Option<String>,
    pub enabled: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MarketplaceSkuMappingView {
    pub id: Uuid,
    pub channel: String,
    pub variant_id: VariantId,
    pub external_item_id: String,
    pub external_sku: String,
    pub sync_inventory: bool,
}

#[derive(Debug, Clone, Deserialize)]
pub struct UpsertMarketplaceSkuMappingInput {
    pub channel: String,
    pub variant_id: VariantId,
    pub external_item_id: String,
    pub external_sku: String,
    pub sync_inventory: bool,
}

#[derive(Debug, Clone, Deserialize)]
pub struct MarketplaceWebhookOrderLine {
    pub external_sku: String,
    pub title: String,
    pub quantity: i32,
    pub unit_amount_minor: i64,
}

#[derive(Debug, Clone, Deserialize)]
pub struct MarketplaceOrderWebhookPayload {
    pub external_order_id: String,
    pub customer_email: String,
    pub currency: CurrencyCode,
    pub shipping_minor: i64,
    pub lines: Vec<MarketplaceWebhookOrderLine>,
}

#[derive(Debug, Clone, Serialize)]
pub struct MarketplaceOrderSyncOutcome {
    pub deduplicated: bool,
    pub channel: String,
    pub external_order_id: String,
    pub internal_order_id: OrderId,
    pub order_number: String,
    pub deducted_units: i64,
}

#[derive(Debug, Clone, Serialize)]
pub struct MarketplaceStockPushResult {
    pub channel: String,
    pub pushed_skus: usize,
    pub responses: Vec<serde_json::Value>,
}

pub struct PgMarketplaceSyncRepository;

impl PgMarketplaceSyncRepository {
    pub async fn upsert_channel(
        pool: &PgPool,
        scope: StoreScopeGuard,
        actor_id: UserId,
        request_id: RequestId,
        master_key: &[u8],
        input: &UpsertMarketplaceChannelInput,
    ) -> Result<MarketplaceChannelView, DomainError> {
        let ch = input.channel.trim().to_ascii_lowercase();
        if !matches!(ch.as_str(), "shopee" | "tiktok_shop" | "lazada") {
            return Err(DomainError::Validation {
                code: "INVALID_MARKETPLACE_CHANNEL",
                message: "channel must be 'shopee', 'tiktok_shop', or 'lazada'".to_string(),
            });
        }
        let store_uuid = scope.store_id().as_uuid();
        let ct = encrypt_secret_aead_fqmf2(
            master_key,
            SecretAeadContext {
                purpose: "marketplace_secret_v1",
                key_version: 1,
                owner_id: store_uuid,
                subject_id: store_uuid,
            },
            input.api_secret.trim().as_bytes(),
        )?;
        let tok_ct = if let Some(tok) = input
            .access_token
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            Some(encrypt_secret_aead_fqmf2(
                master_key,
                SecretAeadContext {
                    purpose: "marketplace_access_token_v1",
                    key_version: 1,
                    owner_id: store_uuid,
                    subject_id: store_uuid,
                },
                tok.as_bytes(),
            )?)
        } else {
            None
        };
        let hint = mask_secret(input.api_secret.trim());

        let mut tx = pool.begin().await?;
        let (id, last_synced, updated_at): (Uuid, Option<DateTime<Utc>>, DateTime<Utc>) =
            sqlx::query_as(
                r#"
                INSERT INTO marketplace_channel_connections (
                    id, store_id, channel, shop_id, partner_id, api_base_url,
                    secret_ciphertext, secret_hint, access_token_ciphertext, enabled, updated_by, updated_at
                ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, now())
                ON CONFLICT (store_id, channel) DO UPDATE SET
                    shop_id = EXCLUDED.shop_id,
                    partner_id = EXCLUDED.partner_id,
                    api_base_url = EXCLUDED.api_base_url,
                    secret_ciphertext = EXCLUDED.secret_ciphertext,
                    secret_hint = EXCLUDED.secret_hint,
                    access_token_ciphertext = COALESCE(EXCLUDED.access_token_ciphertext, marketplace_channel_connections.access_token_ciphertext),
                    enabled = EXCLUDED.enabled,
                    updated_by = EXCLUDED.updated_by,
                    updated_at = now()
                RETURNING id, last_synced_at, updated_at
                "#,
            )
            .bind(Uuid::new_v4())
            .bind(store_uuid)
            .bind(&ch)
            .bind(input.shop_id.trim())
            .bind(input.partner_id.trim())
            .bind(input.api_base_url.trim())
            .bind(&ct)
            .bind(&hint)
            .bind(tok_ct.as_deref())
            .bind(input.enabled)
            .bind(actor_id.as_uuid())
            .fetch_one(&mut *tx)
            .await?;

        PgAuditRepository::record_in_tx(
            &mut tx,
            &NewAuditEvent {
                store_id: Some(scope.store_id()),
                actor_type: AuditActorType::Staff,
                actor_id: actor_id.as_uuid().to_string(),
                action: "marketplace.channel.updated".to_string(),
                target_type: "marketplace_channel".to_string(),
                target_id: id.to_string(),
                request_id,
                ip_hash: None,
                metadata: serde_json::json!({ "channel": ch, "shop_id": input.shop_id.trim() }),
            },
        )
        .await?;
        tx.commit().await?;

        Ok(MarketplaceChannelView {
            id,
            store_id: scope.store_id(),
            channel: ch,
            shop_id: input.shop_id.trim().to_string(),
            partner_id: input.partner_id.trim().to_string(),
            api_base_url: input.api_base_url.trim().to_string(),
            secret_hint: hint,
            enabled: input.enabled,
            last_synced_at: last_synced,
            updated_at,
        })
    }

    pub async fn list_channels(
        pool: &PgPool,
        scope: StoreScopeGuard,
    ) -> Result<Vec<MarketplaceChannelView>, DomainError> {
        type Row = (
            Uuid,
            String,
            String,
            String,
            String,
            String,
            bool,
            Option<DateTime<Utc>>,
            DateTime<Utc>,
        );
        let rows: Vec<Row> = sqlx::query_as(
            r#"
            SELECT id, channel, shop_id, partner_id, api_base_url, secret_hint, enabled, last_synced_at, updated_at
              FROM marketplace_channel_connections
             WHERE store_id = $1
             ORDER BY channel ASC
            "#,
        )
        .bind(scope.store_id().as_uuid())
        .fetch_all(pool)
        .await?;
        Ok(rows
            .into_iter()
            .map(|r| MarketplaceChannelView {
                id: r.0,
                store_id: scope.store_id(),
                channel: r.1,
                shop_id: r.2,
                partner_id: r.3,
                api_base_url: r.4,
                secret_hint: r.5,
                enabled: r.6,
                last_synced_at: r.7,
                updated_at: r.8,
            })
            .collect())
    }

    pub async fn upsert_sku_mapping(
        pool: &PgPool,
        scope: StoreScopeGuard,
        input: &UpsertMarketplaceSkuMappingInput,
    ) -> Result<MarketplaceSkuMappingView, DomainError> {
        let ch = input.channel.trim().to_ascii_lowercase();
        let store_uuid = scope.store_id().as_uuid();
        let id: Uuid = sqlx::query_scalar(
            r#"
            INSERT INTO marketplace_sku_mappings (
                id, store_id, channel, variant_id, external_item_id, external_sku, sync_inventory
            ) VALUES ($1, $2, $3, $4, $5, $6, $7)
            ON CONFLICT (store_id, channel, external_sku) DO UPDATE SET
                variant_id = EXCLUDED.variant_id,
                external_item_id = EXCLUDED.external_item_id,
                sync_inventory = EXCLUDED.sync_inventory
            RETURNING id
            "#,
        )
        .bind(Uuid::new_v4())
        .bind(store_uuid)
        .bind(&ch)
        .bind(input.variant_id.as_uuid())
        .bind(input.external_item_id.trim())
        .bind(input.external_sku.trim())
        .bind(input.sync_inventory)
        .fetch_one(pool)
        .await?;

        Ok(MarketplaceSkuMappingView {
            id,
            channel: ch,
            variant_id: input.variant_id,
            external_item_id: input.external_item_id.trim().to_string(),
            external_sku: input.external_sku.trim().to_string(),
            sync_inventory: input.sync_inventory,
        })
    }

    /// Pushes real PostgreSQL available inventory (`SUM(on_hand - reserved - allocated)`)
    /// to live Shopee or TikTok Shop APIs for every mapped SKU.
    pub async fn push_inventory_to_channel(
        pool: &PgPool,
        scope: StoreScopeGuard,
        master_key: &[u8],
        channel: &str,
    ) -> Result<MarketplaceStockPushResult, DomainError> {
        let ch = channel.trim().to_ascii_lowercase();
        let store_uuid = scope.store_id().as_uuid();
        type ConnRow = (String, String, String, Vec<u8>, Option<Vec<u8>>, bool);
        let conn: Option<ConnRow> = sqlx::query_as(
            r#"
            SELECT shop_id, partner_id, api_base_url, secret_ciphertext, access_token_ciphertext, enabled
              FROM marketplace_channel_connections
             WHERE store_id = $1 AND channel = $2
            "#,
        )
        .bind(store_uuid)
        .bind(&ch)
        .fetch_optional(pool)
        .await?;
        let (shop_id, partner_id, api_base_url, sec_ct, tok_ct, enabled) =
            conn.ok_or_else(|| DomainError::NotFound {
                code: "MARKETPLACE_CHANNEL_NOT_CONFIGURED",
                message: format!("Marketplace channel '{ch}' is not configured"),
            })?;
        if !enabled {
            return Err(DomainError::Conflict {
                code: "MARKETPLACE_CHANNEL_DISABLED",
                message: format!("Marketplace channel '{ch}' is disabled"),
            });
        }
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
            message: "Invalid UTF-8 secret".to_string(),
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
        .bind(&ch)
        .fetch_all(pool)
        .await?;

        let mut responses = Vec::with_capacity(mappings.len());
        match ch.as_str() {
            "shopee" => {
                let client = ShopeeHttpClient::new(
                    &api_base_url,
                    &partner_id,
                    &shop_id,
                    &secret,
                    &access_token,
                )?;
                for (item_id, _sku, avail) in &mappings {
                    responses.push(client.push_stock(item_id, *avail).await?);
                }
            }
            "tiktok_shop" => {
                let client = TikTokShopHttpClient::new(
                    &api_base_url,
                    &partner_id,
                    &shop_id,
                    &secret,
                    &access_token,
                )?;
                for (item_id, sku, avail) in &mappings {
                    responses.push(client.push_stock(item_id, sku, *avail).await?);
                }
            }
            _ => {
                return Err(DomainError::Validation {
                    code: "MARKETPLACE_PUSH_UNSUPPORTED",
                    message: format!(
                        "Live stock push supports shopee and tiktok_shop (got '{ch}')"
                    ),
                });
            }
        }

        sqlx::query(
            "UPDATE marketplace_channel_connections SET last_synced_at = now() WHERE store_id = $1 AND channel = $2",
        )
        .bind(store_uuid)
        .bind(&ch)
        .execute(pool)
        .await?;

        Ok(MarketplaceStockPushResult {
            channel: ch,
            pushed_skus: mappings.len(),
            responses,
        })
    }

    /// Atomically ingests an order webhook from Shopee / TikTok Shop / Lazada into FERQORA `orders`,
    /// deducting mapped `inventory_balances` without oversell (idempotent on `external_order_id`).
    pub async fn ingest_order_webhook(
        pool: &PgPool,
        store_id: StoreId,
        master_key: &[u8],
        channel: &str,
        provided_secret: &str,
        payload: &MarketplaceOrderWebhookPayload,
    ) -> Result<MarketplaceOrderSyncOutcome, DomainError> {
        let ch = channel.trim().to_ascii_lowercase();
        let store_uuid = store_id.as_uuid();
        let conn: Option<(Vec<u8>, bool)> = sqlx::query_as(
            "SELECT secret_ciphertext, enabled FROM marketplace_channel_connections WHERE store_id = $1 AND channel = $2",
        )
        .bind(store_uuid)
        .bind(&ch)
        .fetch_optional(pool)
        .await?;
        let (sec_ct, enabled) = conn.ok_or_else(|| DomainError::Unauthorized {
            code: "MARKETPLACE_UNCONFIGURED",
            message: format!("Marketplace '{ch}' not configured"),
        })?;
        if !enabled {
            return Err(DomainError::Conflict {
                code: "MARKETPLACE_DISABLED",
                message: format!("Marketplace '{ch}' is disabled"),
            });
        }
        let expected = decrypt_secret_aead_fqmf2(
            master_key,
            SecretAeadContext {
                purpose: "marketplace_secret_v1",
                key_version: 1,
                owner_id: store_uuid,
                subject_id: store_uuid,
            },
            &sec_ct,
        )?;
        if expected.len() != provided_secret.trim().len()
            || !bool::from(expected.as_slice().ct_eq(provided_secret.trim().as_bytes()))
        {
            return Err(DomainError::Unauthorized {
                code: "MARKETPLACE_SECRET_INVALID",
                message: "Invalid marketplace webhook secret".to_string(),
            });
        }

        if payload.lines.is_empty() {
            return Err(DomainError::Validation {
                code: "EMPTY_MARKETPLACE_ORDER",
                message: "Marketplace order must contain at least one line".to_string(),
            });
        }

        let mut tx = pool.begin().await?;
        // Idempotent replay check
        let existing: Option<(Uuid, String)> = sqlx::query_as(
            r#"
            SELECT m.internal_order_id, o.order_number
              FROM marketplace_synced_orders m
              JOIN orders o ON o.store_id = m.store_id AND o.id = m.internal_order_id
             WHERE m.store_id = $1 AND m.channel = $2 AND m.external_order_id = $3
            "#,
        )
        .bind(store_uuid)
        .bind(&ch)
        .bind(payload.external_order_id.trim())
        .fetch_optional(&mut *tx)
        .await?;
        if let Some((oid, onum)) = existing {
            tx.commit().await?;
            return Ok(MarketplaceOrderSyncOutcome {
                deduplicated: true,
                channel: ch,
                external_order_id: payload.external_order_id.trim().to_string(),
                internal_order_id: OrderId::from_uuid(oid),
                order_number: onum,
                deducted_units: 0,
            });
        }

        let mut subtotal = 0_i64;
        for line in &payload.lines {
            if line.quantity <= 0 || line.unit_amount_minor < 0 {
                return Err(DomainError::Validation {
                    code: "INVALID_MARKETPLACE_LINE",
                    message: "Line quantity must be > 0 and unit_amount_minor >= 0".to_string(),
                });
            }
            subtotal = subtotal
                .checked_add(
                    i64::from(line.quantity)
                        .checked_mul(line.unit_amount_minor)
                        .ok_or(DomainError::ArithmeticOverflow)?,
                )
                .ok_or(DomainError::ArithmeticOverflow)?;
        }
        let ship = payload.shipping_minor.max(0);
        let total = subtotal
            .checked_add(ship)
            .ok_or(DomainError::ArithmeticOverflow)?;

        let channel_id: Uuid = sqlx::query_scalar(
            "SELECT id FROM sales_channels WHERE store_id = $1 ORDER BY created_at ASC LIMIT 1",
        )
        .bind(store_uuid)
        .fetch_one(&mut *tx)
        .await?;

        let order_uuid = Uuid::new_v4();
        let prefix = match ch.as_str() {
            "shopee" => "SHP",
            "tiktok_shop" => "TTS",
            _ => "LZD",
        };
        let order_number = format!(
            "{prefix}-{}",
            order_uuid.simple().to_string()[..10].to_ascii_uppercase()
        );

        sqlx::query(
            r#"
            INSERT INTO orders (
                id, store_id, channel_id, order_number, customer_email, tax_inclusive,
                order_status, payment_status, fulfillment_status, return_status,
                currency, subtotal_minor, discount_minor, shipping_minor, tax_minor, total_minor,
                placed_at
            ) VALUES (
                $1, $2, $3, $4, $5, false,
                'confirmed', 'paid', 'unfulfilled', 'none',
                $6, $7, 0, $8, 0, $9,
                now()
            )
            "#,
        )
        .bind(order_uuid)
        .bind(store_uuid)
        .bind(channel_id)
        .bind(&order_number)
        .bind(payload.customer_email.trim().to_ascii_lowercase())
        .bind(payload.currency.as_str())
        .bind(subtotal)
        .bind(ship)
        .bind(total)
        .execute(&mut *tx)
        .await?;

        let mut deducted_units = 0_i64;
        for line in &payload.lines {
            let mapped_vid: Option<(Uuid,)> = sqlx::query_as(
                "SELECT variant_id FROM marketplace_sku_mappings WHERE store_id = $1 AND channel = $2 AND external_sku = $3",
            )
            .bind(store_uuid)
            .bind(&ch)
            .bind(line.external_sku.trim())
            .fetch_optional(&mut *tx)
            .await?;
            let vid = mapped_vid.map(|r| r.0);
            let line_total = i64::from(line.quantity) * line.unit_amount_minor;

            sqlx::query(
                r#"
                INSERT INTO order_lines (
                    id, store_id, order_id, variant_id, sku_snapshot, name_snapshot,
                    quantity, unit_amount_minor, subtotal_amount_minor,
                    discount_amount_minor, tax_rate_bps, tax_amount_minor, total_amount_minor
                ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 0, 0, 0, $9)
                "#,
            )
            .bind(Uuid::new_v4())
            .bind(store_uuid)
            .bind(order_uuid)
            .bind(vid)
            .bind(line.external_sku.trim())
            .bind(line.title.trim())
            .bind(line.quantity)
            .bind(line.unit_amount_minor)
            .bind(line_total)
            .execute(&mut *tx)
            .await?;

            // Atomic inventory deduction with zero-oversell guard
            if let Some(variant_uuid) = vid {
                let bal: Option<(Uuid, Uuid, i64, i64, i64, bool)> = sqlx::query_as(
                    r#"
                    SELECT id, location_id, on_hand, reserved, allocated, allow_backorder
                      FROM inventory_balances
                     WHERE store_id = $1 AND variant_id = $2
                     ORDER BY (on_hand - reserved - allocated) DESC
                     LIMIT 1
                       FOR UPDATE
                    "#,
                )
                .bind(store_uuid)
                .bind(variant_uuid)
                .fetch_optional(&mut *tx)
                .await?;

                if let Some((bal_id, loc_id, on_hand, reserved, allocated, allow_backorder)) = bal {
                    let avail = on_hand - reserved - allocated;
                    if !allow_backorder && avail < i64::from(line.quantity) {
                        return Err(DomainError::Conflict {
                            code: "MARKETPLACE_INSUFFICIENT_STOCK",
                            message: format!(
                                "Insufficient stock for SKU {} (available={}, requested={})",
                                line.external_sku, avail, line.quantity
                            ),
                        });
                    }
                    sqlx::query(
                        "UPDATE inventory_balances SET on_hand = on_hand - $1, version = version + 1, updated_at = now() WHERE store_id = $2 AND id = $3",
                    )
                    .bind(i64::from(line.quantity))
                    .bind(store_uuid)
                    .bind(bal_id)
                    .execute(&mut *tx)
                    .await?;

                    sqlx::query(
                        r#"
                        INSERT INTO inventory_movements (
                            id, store_id, balance_id, variant_id, location_id,
                            movement_type, quantity_delta, reference_type, reference_id, reason
                        ) VALUES ($1, $2, $3, $4, $5, 'fulfill_deduct', $6, 'marketplace_order', $7, $8)
                        "#,
                    )
                    .bind(Uuid::new_v4())
                    .bind(store_uuid)
                    .bind(bal_id)
                    .bind(variant_uuid)
                    .bind(loc_id)
                    .bind(-i64::from(line.quantity))
                    .bind(order_uuid)
                    .bind(format!("Synced {ch} order {}", payload.external_order_id.trim()))
                    .execute(&mut *tx)
                    .await?;

                    deducted_units += i64::from(line.quantity);
                }
            }
        }

        sqlx::query(
            r#"
            INSERT INTO marketplace_synced_orders (
                id, store_id, channel, external_order_id, internal_order_id, external_status
            ) VALUES ($1, $2, $3, $4, $5, 'confirmed')
            "#,
        )
        .bind(Uuid::new_v4())
        .bind(store_uuid)
        .bind(&ch)
        .bind(payload.external_order_id.trim())
        .bind(order_uuid)
        .execute(&mut *tx)
        .await?;

        let _ = PgWorkflowRunRepository::record_completed_in_tx(
            &mut tx,
            store_uuid,
            None,
            "marketplace.order.ingested",
            Some(&format!("{ch}:{}", payload.external_order_id.trim())),
            &serde_json::json!({
                "channel": ch,
                "external_order_id": payload.external_order_id.trim(),
            }),
            &serde_json::json!({
                "internal_order_id": order_uuid,
                "order_number": order_number,
                "deducted_units": deducted_units,
            }),
            &[
                (
                    "verify_marketplace_secret",
                    "completed",
                    serde_json::json!({ "channel": ch }),
                ),
                (
                    "create_unified_order",
                    "completed",
                    serde_json::json!({ "order_number": order_number }),
                ),
                (
                    "atomic_inventory_deduction",
                    "completed",
                    serde_json::json!({ "deducted_units": deducted_units }),
                ),
            ],
        )
        .await?;

        tx.commit().await?;
        Ok(MarketplaceOrderSyncOutcome {
            deduplicated: false,
            channel: ch,
            external_order_id: payload.external_order_id.trim().to_string(),
            internal_order_id: OrderId::from_uuid(order_uuid),
            order_number,
            deducted_units,
        })
    }
}

// =============================================================================
// 3. ADMIN DECLARATIVE UI EXTENSION WIDGETS (SAFE UI SLOTS)
// =============================================================================

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AdminUiWidgetView {
    pub id: Uuid,
    pub store_id: StoreId,
    pub slot: String,
    pub widget_key: String,
    pub title_en: String,
    pub title_vi: String,
    pub description_en: String,
    pub description_vi: String,
    pub action_type: String,
    pub action_target: String,
    pub schema_json: serde_json::Value,
    pub enabled: bool,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct UpsertAdminUiWidgetInput {
    pub slot: String,
    pub widget_key: String,
    pub title_en: String,
    pub title_vi: String,
    pub description_en: Option<String>,
    pub description_vi: Option<String>,
    pub action_type: String,
    pub action_target: String,
    pub schema_json: Option<serde_json::Value>,
    pub enabled: bool,
}

pub struct PgAdminUiWidgetRepository;

impl PgAdminUiWidgetRepository {
    pub async fn upsert_widget(
        pool: &PgPool,
        scope: StoreScopeGuard,
        actor_id: UserId,
        input: &UpsertAdminUiWidgetInput,
    ) -> Result<AdminUiWidgetView, DomainError> {
        let slot = input.slot.trim().to_ascii_lowercase();
        if !matches!(
            slot.as_str(),
            "order_detail_actions" | "dashboard_banner" | "product_detail_panel"
        ) {
            return Err(DomainError::Validation {
                code: "INVALID_WIDGET_SLOT",
                message:
                    "slot must be order_detail_actions, dashboard_banner, or product_detail_panel"
                        .to_string(),
            });
        }
        let action_type = input.action_type.trim().to_ascii_lowercase();
        if !matches!(action_type.as_str(), "http_post" | "link" | "print_label") {
            return Err(DomainError::Validation {
                code: "INVALID_WIDGET_ACTION_TYPE",
                message: "action_type must be http_post, link, or print_label".to_string(),
            });
        }
        let store_uuid = scope.store_id().as_uuid();
        let schema = input
            .schema_json
            .clone()
            .unwrap_or_else(|| serde_json::json!({}));
        let desc_en = input
            .description_en
            .as_deref()
            .unwrap_or("")
            .trim()
            .to_string();
        let desc_vi = input
            .description_vi
            .as_deref()
            .unwrap_or("")
            .trim()
            .to_string();

        let (id, updated_at): (Uuid, DateTime<Utc>) = sqlx::query_as(
            r#"
            INSERT INTO admin_ui_widgets (
                id, store_id, slot, widget_key, title_en, title_vi,
                description_en, description_vi, action_type, action_target,
                schema_json, enabled, created_by, updated_at
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, now())
            ON CONFLICT (store_id, widget_key) DO UPDATE SET
                slot = EXCLUDED.slot,
                title_en = EXCLUDED.title_en,
                title_vi = EXCLUDED.title_vi,
                description_en = EXCLUDED.description_en,
                description_vi = EXCLUDED.description_vi,
                action_type = EXCLUDED.action_type,
                action_target = EXCLUDED.action_target,
                schema_json = EXCLUDED.schema_json,
                enabled = EXCLUDED.enabled,
                updated_at = now()
            RETURNING id, updated_at
            "#,
        )
        .bind(Uuid::new_v4())
        .bind(store_uuid)
        .bind(&slot)
        .bind(input.widget_key.trim())
        .bind(input.title_en.trim())
        .bind(input.title_vi.trim())
        .bind(&desc_en)
        .bind(&desc_vi)
        .bind(&action_type)
        .bind(input.action_target.trim())
        .bind(&schema)
        .bind(input.enabled)
        .bind(actor_id.as_uuid())
        .fetch_one(pool)
        .await?;

        Ok(AdminUiWidgetView {
            id,
            store_id: scope.store_id(),
            slot,
            widget_key: input.widget_key.trim().to_string(),
            title_en: input.title_en.trim().to_string(),
            title_vi: input.title_vi.trim().to_string(),
            description_en: desc_en,
            description_vi: desc_vi,
            action_type,
            action_target: input.action_target.trim().to_string(),
            schema_json: schema,
            enabled: input.enabled,
            updated_at,
        })
    }

    pub async fn list_widgets(
        pool: &PgPool,
        scope: StoreScopeGuard,
        slot: Option<&str>,
    ) -> Result<Vec<AdminUiWidgetView>, DomainError> {
        type Row = (
            Uuid,
            String,
            String,
            String,
            String,
            String,
            String,
            String,
            String,
            serde_json::Value,
            bool,
            DateTime<Utc>,
        );
        let rows: Vec<Row> = if let Some(s) = slot.map(str::trim).filter(|s| !s.is_empty()) {
            sqlx::query_as(
                r#"
                SELECT id, slot, widget_key, title_en, title_vi, description_en, description_vi,
                       action_type, action_target, schema_json, enabled, updated_at
                  FROM admin_ui_widgets
                 WHERE store_id = $1 AND slot = $2 AND enabled = true
                 ORDER BY created_at ASC
                "#,
            )
            .bind(scope.store_id().as_uuid())
            .bind(s)
            .fetch_all(pool)
            .await?
        } else {
            sqlx::query_as(
                r#"
                SELECT id, slot, widget_key, title_en, title_vi, description_en, description_vi,
                       action_type, action_target, schema_json, enabled, updated_at
                  FROM admin_ui_widgets
                 WHERE store_id = $1
                 ORDER BY created_at ASC
                "#,
            )
            .bind(scope.store_id().as_uuid())
            .fetch_all(pool)
            .await?
        };

        Ok(rows
            .into_iter()
            .map(|r| AdminUiWidgetView {
                id: r.0,
                store_id: scope.store_id(),
                slot: r.1,
                widget_key: r.2,
                title_en: r.3,
                title_vi: r.4,
                description_en: r.5,
                description_vi: r.6,
                action_type: r.7,
                action_target: r.8,
                schema_json: r.9,
                enabled: r.10,
                updated_at: r.11,
            })
            .collect())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    #[tokio::test]
    async fn shopee_and_tiktok_shop_live_stock_push_hmac_roundtrip() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();

        let server = tokio::spawn(async move {
            for _ in 0..2 {
                let (mut stream, _) = listener.accept().await.unwrap();
                let mut buf = vec![0_u8; 4096];
                let n = stream.read(&mut buf).await.unwrap();
                let req = String::from_utf8_lossy(&buf[..n]);
                let json = if req.contains("/api/v2/product/update_stock") {
                    assert!(req.contains("sign="));
                    r#"{"error":"","message":"","response":{"success_list":[{"model_id":0,"normal_stock":42}]}}"#
                } else {
                    assert!(req.contains("x-tts-access-token: tt_tok_1"));
                    r#"{"code":0,"message":"Success","data":{"errors":[]}}"#
                };
                let resp = format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                    json.len(),
                    json
                );
                stream.write_all(resp.as_bytes()).await.unwrap();
            }
        });

        let shp = ShopeeHttpClient::new(
            &format!("http://{addr}"),
            "200999",
            "555888",
            "shopee_partner_secret",
            "shp_tok_1",
        )
        .unwrap();
        let r1 = shp.push_stock("123456789", 42).await.unwrap();
        assert_eq!(r1["error"], "");

        let tts = TikTokShopHttpClient::new(
            &format!("http://{addr}"),
            "tt_app_1",
            "CIPHER_VN_01",
            "tt_secret_1",
            "tt_tok_1",
        )
        .unwrap();
        let r2 = tts.push_stock("987654321", "SKU-VN-01", 42).await.unwrap();
        assert_eq!(r2["code"], 0);

        server.await.unwrap();
    }
}
