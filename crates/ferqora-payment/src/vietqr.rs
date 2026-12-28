//! Wave 4: Production VietQR (EMVCo / Napas 247) Generator, Bank Registry & Webhook Auto-Reconciliation.
//!
//! - Implements strict EMVCo Merchant-Presented QR TLV format with Napas 247 AID (`A000000727`)
//!   and real CRC16-CCITT (`0x1021`, init `0xFFFF`) checksum calculation.
//! - Stores merchant bank config & AEAD `FQMF2` encrypted webhook secret (`sepay`/`casso`/`payos`/`custom_hmac`).
//! - Atomically reconciles incoming bank transfer webhooks into `vietqr_payment_intents`,
//!   `payment_intents`, and `orders` (`payment_status = 'paid'`).

use chrono::{DateTime, Duration, Utc};
use ferqora_foundation::{CurrencyCode, DomainError, OrderId, RequestId, StoreId, UserId};
use ferqora_identity::{decrypt_secret_aead_fqmf2, encrypt_secret_aead_fqmf2, SecretAeadContext};
use ferqora_observability::{AuditActorType, NewAuditEvent, PgAuditRepository};
use ferqora_store::StoreScopeGuard;
use serde::{Deserialize, Serialize};
use sqlx::PgPool;
use subtle::ConstantTimeEq;
use uuid::Uuid;

#[derive(Debug, Clone, Serialize)]
pub struct VnBankInfo {
    pub bin: &'static str,
    pub short_name: &'static str,
    pub full_name: &'static str,
}

pub const VN_NAPAS_BANKS: &[VnBankInfo] = &[
    VnBankInfo {
        bin: "970436",
        short_name: "VCB",
        full_name: "Vietcombank",
    },
    VnBankInfo {
        bin: "970422",
        short_name: "MB",
        full_name: "MB Bank (Quân Đội)",
    },
    VnBankInfo {
        bin: "970407",
        short_name: "TCB",
        full_name: "Techcombank",
    },
    VnBankInfo {
        bin: "970416",
        short_name: "ACB",
        full_name: "ACB (Á Châu)",
    },
    VnBankInfo {
        bin: "970418",
        short_name: "BIDV",
        full_name: "BIDV",
    },
    VnBankInfo {
        bin: "970415",
        short_name: "ICB",
        full_name: "VietinBank",
    },
    VnBankInfo {
        bin: "970432",
        short_name: "VPB",
        full_name: "VPBank",
    },
    VnBankInfo {
        bin: "970423",
        short_name: "TPB",
        full_name: "TPBank",
    },
    VnBankInfo {
        bin: "970403",
        short_name: "STB",
        full_name: "Sacombank",
    },
    VnBankInfo {
        bin: "970405",
        short_name: "VBA",
        full_name: "Agribank",
    },
    VnBankInfo {
        bin: "970437",
        short_name: "HDB",
        full_name: "HDBank",
    },
    VnBankInfo {
        bin: "970441",
        short_name: "VIB",
        full_name: "VIB",
    },
    VnBankInfo {
        bin: "970443",
        short_name: "SHB",
        full_name: "SHB",
    },
    VnBankInfo {
        bin: "970448",
        short_name: "OCB",
        full_name: "OCB",
    },
    VnBankInfo {
        bin: "970426",
        short_name: "MSB",
        full_name: "MSB",
    },
];

fn tlv(tag: &str, value: &str) -> String {
    format!("{tag}{:02}{value}", value.len())
}

/// Computes ISO/IEC 13239 CRC16-CCITT (`poly=0x1021`, `init=0xFFFF`) required by EMVCo VietQR tag `63`.
#[must_use]
pub fn crc16_ccitt(data: &[u8]) -> u16 {
    let mut crc: u16 = 0xFFFF;
    for &byte in data {
        crc ^= u16::from(byte) << 8;
        for _ in 0..8 {
            if (crc & 0x8000) != 0 {
                crc = (crc << 1) ^ 0x1021;
            } else {
                crc <<= 1;
            }
        }
    }
    crc
}

fn sanitize_ascii_memo(raw: &str) -> String {
    raw.chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == ' ' || *c == '-')
        .take(50)
        .collect::<String>()
        .trim()
        .to_string()
}

/// Builds a valid EMVCo / Napas 247 VietQR string scannable by all Vietnamese banking apps.
pub fn build_vietqr_emvco_payload(
    bank_bin: &str,
    account_number: &str,
    amount_vnd: i64,
    memo: &str,
) -> Result<String, DomainError> {
    let bin = bank_bin.trim();
    let acct = account_number.trim();
    if bin.len() != 6 || !bin.bytes().all(|b| b.is_ascii_digit()) {
        return Err(DomainError::Validation {
            code: "INVALID_VIETQR_BANK_BIN",
            message: "bank_bin must be a 6-digit NAPAS BIN (e.g. 970422)".to_string(),
        });
    }
    if acct.len() < 4 || acct.len() > 34 || !acct.bytes().all(|b| b.is_ascii_alphanumeric()) {
        return Err(DomainError::Validation {
            code: "INVALID_VIETQR_ACCOUNT",
            message: "account_number must be 4..34 alphanumeric characters".to_string(),
        });
    }
    if amount_vnd <= 0 {
        return Err(DomainError::Validation {
            code: "INVALID_VIETQR_AMOUNT",
            message: "VietQR amount_vnd must be > 0".to_string(),
        });
    }

    // Tag 38: Merchant Account Information (VietQR Napas 247)
    //   00 = A000000727 (Napas AID)
    //   01 = Beneficiary Organization (00 = bank BIN, 01 = account number)
    //   02 = QRIBFTTA (Transfer to Account)
    let beneficiary = format!("{}{}", tlv("00", bin), tlv("01", acct));
    let merchant_account = format!(
        "{}{}{}",
        tlv("00", "A000000727"),
        tlv("01", &beneficiary),
        tlv("02", "QRIBFTTA")
    );

    let clean_memo = sanitize_ascii_memo(memo);
    let additional_data = if clean_memo.is_empty() {
        String::new()
    } else {
        tlv("62", &tlv("08", &clean_memo))
    };

    let amount_str = amount_vnd.to_string();
    let body_without_crc = format!(
        "{}{}{}{}{}{}{}{}6304",
        tlv("00", "01"), // Payload Format Indicator
        tlv("01", "12"), // Dynamic QR (12)
        tlv("38", &merchant_account),
        tlv("53", "704"), // ISO 4217 VND (704)
        tlv("54", &amount_str),
        tlv("58", "VN"), // Country Code VN
        additional_data,
        ""
    );
    let crc = crc16_ccitt(body_without_crc.as_bytes());
    Ok(format!("{body_without_crc}{crc:04X}"))
}

pub fn build_vietqr_image_url(
    bank_bin: &str,
    account_number: &str,
    account_name: &str,
    amount_vnd: i64,
    memo: &str,
) -> String {
    fn enc(s: &str) -> String {
        let mut out = String::with_capacity(s.len());
        for b in s.bytes() {
            match b {
                b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' => out.push(b as char),
                b' ' => out.push_str("%20"),
                other => out.push_str(&format!("%{other:02X}")),
            }
        }
        out
    }
    format!(
        "https://img.vietqr.io/image/{}-{}-compact2.png?amount={}&addInfo={}&accountName={}",
        bank_bin.trim(),
        account_number.trim(),
        amount_vnd,
        enc(&sanitize_ascii_memo(memo)),
        enc(account_name.trim())
    )
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VietQrConfigView {
    pub store_id: StoreId,
    pub enabled: bool,
    pub bank_bin: String,
    pub bank_short_name: String,
    pub account_number: String,
    pub account_name: String,
    pub memo_prefix: String,
    pub webhook_provider: String,
    pub has_webhook_secret: bool,
    pub secret_hint: Option<String>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct UpsertVietQrConfigInput {
    pub enabled: bool,
    pub bank_bin: String,
    pub bank_short_name: String,
    pub account_number: String,
    pub account_name: String,
    pub memo_prefix: Option<String>,
    pub webhook_provider: Option<String>,
    pub webhook_secret: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VietQrIntentView {
    pub id: Uuid,
    pub store_id: StoreId,
    pub order_id: OrderId,
    pub transfer_code: String,
    pub bank_bin: String,
    pub account_number: String,
    pub account_name: String,
    pub amount_minor: i64,
    pub currency: CurrencyCode,
    pub emvco_qr_payload: String,
    pub qr_image_url: String,
    pub status: String,
    pub external_tx_id: Option<String>,
    pub paid_amount_minor: i64,
    pub paid_at: Option<DateTime<Utc>>,
    pub expires_at: DateTime<Utc>,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct VietQrWebhookPayload {
    pub external_tx_id: String,
    pub transfer_content: String,
    pub amount_minor: i64,
    pub account_number: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VietQrReconcileOutcome {
    pub matched: bool,
    pub deduplicated: bool,
    pub order_id: Option<OrderId>,
    pub transfer_code: Option<String>,
    pub status: String,
}

pub struct PgVietQrRepository;

impl PgVietQrRepository {
    pub async fn get_config(
        pool: &PgPool,
        scope: StoreScopeGuard,
    ) -> Result<Option<VietQrConfigView>, DomainError> {
        let store_uuid = scope.store_id().as_uuid();
        type Row = (
            bool,
            String,
            String,
            String,
            String,
            String,
            String,
            bool,
            Option<String>,
            DateTime<Utc>,
        );
        let row: Option<Row> = sqlx::query_as(
            r#"
            SELECT enabled, bank_bin, bank_short_name, account_number, account_name,
                   memo_prefix, webhook_provider, (webhook_secret_ciphertext IS NOT NULL),
                   secret_hint, updated_at
              FROM vietqr_payment_configs
             WHERE store_id = $1
            "#,
        )
        .bind(store_uuid)
        .fetch_optional(pool)
        .await?;

        Ok(row.map(|r| VietQrConfigView {
            store_id: scope.store_id(),
            enabled: r.0,
            bank_bin: r.1,
            bank_short_name: r.2,
            account_number: r.3,
            account_name: r.4,
            memo_prefix: r.5,
            webhook_provider: r.6,
            has_webhook_secret: r.7,
            secret_hint: r.8,
            updated_at: r.9,
        }))
    }

    pub async fn upsert_config(
        pool: &PgPool,
        scope: StoreScopeGuard,
        actor_id: UserId,
        request_id: RequestId,
        master_key: &[u8],
        input: &UpsertVietQrConfigInput,
    ) -> Result<VietQrConfigView, DomainError> {
        let bin = input.bank_bin.trim();
        let acct = input.account_number.trim();
        let name = input.account_name.trim();
        let short = input.bank_short_name.trim().to_ascii_uppercase();
        let prefix = input
            .memo_prefix
            .as_deref()
            .unwrap_or("FQ")
            .trim()
            .to_ascii_uppercase();
        let provider = input
            .webhook_provider
            .as_deref()
            .unwrap_or("sepay")
            .trim()
            .to_ascii_lowercase();

        // Validate EMVCo inputs immediately
        let _ = build_vietqr_emvco_payload(bin, acct, 10_000, &format!("{prefix}TEST"))?;
        if !matches!(
            provider.as_str(),
            "sepay" | "casso" | "payos" | "custom_hmac"
        ) {
            return Err(DomainError::Validation {
                code: "INVALID_VIETQR_PROVIDER",
                message: format!("Unsupported webhook_provider '{provider}'"),
            });
        }
        if prefix.len() < 2
            || prefix.len() > 10
            || !prefix.bytes().all(|b| b.is_ascii_alphanumeric())
        {
            return Err(DomainError::Validation {
                code: "INVALID_VIETQR_PREFIX",
                message: "memo_prefix must be 2..10 uppercase alphanumeric characters".to_string(),
            });
        }

        let store_uuid = scope.store_id().as_uuid();
        let (ct_opt, hint_opt) = if let Some(sec) = input
            .webhook_secret
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            let ct = encrypt_secret_aead_fqmf2(
                master_key,
                SecretAeadContext {
                    purpose: "vietqr_webhook_secret_v1",
                    key_version: 1,
                    owner_id: store_uuid,
                    subject_id: store_uuid,
                },
                sec.as_bytes(),
            )?;
            let suffix: String = sec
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
        let (has_sec, ret_hint, updated_at): (bool, Option<String>, DateTime<Utc>) = sqlx::query_as(
            r#"
            INSERT INTO vietqr_payment_configs (
                id, store_id, enabled, bank_bin, bank_short_name, account_number,
                account_name, memo_prefix, webhook_provider, webhook_secret_ciphertext,
                secret_hint, updated_by, updated_at
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, now())
            ON CONFLICT (store_id) DO UPDATE SET
                enabled = EXCLUDED.enabled,
                bank_bin = EXCLUDED.bank_bin,
                bank_short_name = EXCLUDED.bank_short_name,
                account_number = EXCLUDED.account_number,
                account_name = EXCLUDED.account_name,
                memo_prefix = EXCLUDED.memo_prefix,
                webhook_provider = EXCLUDED.webhook_provider,
                webhook_secret_ciphertext = COALESCE(EXCLUDED.webhook_secret_ciphertext, vietqr_payment_configs.webhook_secret_ciphertext),
                secret_hint = COALESCE(EXCLUDED.secret_hint, vietqr_payment_configs.secret_hint),
                updated_by = EXCLUDED.updated_by,
                updated_at = now()
            RETURNING (webhook_secret_ciphertext IS NOT NULL), secret_hint, updated_at
            "#,
        )
        .bind(Uuid::new_v4())
        .bind(store_uuid)
        .bind(input.enabled)
        .bind(bin)
        .bind(&short)
        .bind(acct)
        .bind(name)
        .bind(&prefix)
        .bind(&provider)
        .bind(ct_opt.as_deref())
        .bind(hint_opt.as_deref())
        .bind(actor_id.as_uuid())
        .fetch_one(&mut *tx)
        .await?;

        PgAuditRepository::record_in_tx(
            &mut tx,
            &NewAuditEvent {
                store_id: Some(scope.store_id()),
                actor_type: AuditActorType::Staff,
                actor_id: actor_id.as_uuid().to_string(),
                action: "payment.vietqr_config.updated".to_string(),
                target_type: "vietqr_payment_config".to_string(),
                target_id: store_uuid.to_string(),
                request_id,
                ip_hash: None,
                metadata: serde_json::json!({
                    "enabled": input.enabled,
                    "bank_bin": bin,
                    "webhook_provider": provider,
                }),
            },
        )
        .await?;
        tx.commit().await?;

        Ok(VietQrConfigView {
            store_id: scope.store_id(),
            enabled: input.enabled,
            bank_bin: bin.to_string(),
            bank_short_name: short,
            account_number: acct.to_string(),
            account_name: name.to_string(),
            memo_prefix: prefix,
            webhook_provider: provider,
            has_webhook_secret: has_sec,
            secret_hint: ret_hint,
            updated_at,
        })
    }

    pub async fn create_intent_for_order(
        pool: &PgPool,
        scope: StoreScopeGuard,
        order_id: OrderId,
    ) -> Result<VietQrIntentView, DomainError> {
        let store_uuid = scope.store_id().as_uuid();
        let cfg = Self::get_config(pool, scope)
            .await?
            .filter(|c| c.enabled)
            .ok_or_else(|| DomainError::Conflict {
                code: "VIETQR_NOT_CONFIGURED",
                message: "VietQR bank transfer is not enabled for this store".to_string(),
            })?;

        let ord: Option<(String, String, i64)> = sqlx::query_as(
            "SELECT order_number, trim(currency), total_minor FROM orders WHERE store_id = $1 AND id = $2",
        )
        .bind(store_uuid)
        .bind(order_id.as_uuid())
        .fetch_optional(pool)
        .await?;
        let (order_number, ccy_str, total_minor) = ord.ok_or_else(|| DomainError::NotFound {
            code: "ORDER_NOT_FOUND",
            message: format!("Order {order_id} not found"),
        })?;
        let currency: CurrencyCode = ccy_str.parse()?;
        if currency != CurrencyCode::VND {
            return Err(DomainError::Validation {
                code: "VIETQR_REQUIRES_VND",
                message: format!(
                    "VietQR requires VND order currency (got {})",
                    currency.as_str()
                ),
            });
        }

        let clean_ord: String = order_number
            .chars()
            .filter(char::is_ascii_alphanumeric)
            .collect();
        let transfer_code = format!("{}{}", cfg.memo_prefix, clean_ord);
        let payload = build_vietqr_emvco_payload(
            &cfg.bank_bin,
            &cfg.account_number,
            total_minor,
            &transfer_code,
        )?;
        let image_url = build_vietqr_image_url(
            &cfg.bank_bin,
            &cfg.account_number,
            &cfg.account_name,
            total_minor,
            &transfer_code,
        );
        let expires_at = Utc::now() + Duration::hours(24);

        type IRow = (
            Uuid,
            String,
            Option<String>,
            i64,
            Option<DateTime<Utc>>,
            DateTime<Utc>,
            DateTime<Utc>,
        );
        let (id, status, ext_tx, paid_m, paid_at, exp_at, created_at): IRow = sqlx::query_as(
            r#"
            INSERT INTO vietqr_payment_intents (
                id, store_id, order_id, transfer_code, bank_bin, account_number, account_name,
                amount_minor, currency, emvco_qr_payload, qr_image_url, status, expires_at
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'VND', $9, $10, 'pending', $11)
            ON CONFLICT (store_id, transfer_code) DO UPDATE SET
                amount_minor = EXCLUDED.amount_minor,
                emvco_qr_payload = EXCLUDED.emvco_qr_payload,
                qr_image_url = EXCLUDED.qr_image_url
            RETURNING id, status, external_tx_id, paid_amount_minor, paid_at, expires_at, created_at
            "#,
        )
        .bind(Uuid::new_v4())
        .bind(store_uuid)
        .bind(order_id.as_uuid())
        .bind(&transfer_code)
        .bind(&cfg.bank_bin)
        .bind(&cfg.account_number)
        .bind(&cfg.account_name)
        .bind(total_minor)
        .bind(&payload)
        .bind(&image_url)
        .bind(expires_at)
        .fetch_one(pool)
        .await?;

        Ok(VietQrIntentView {
            id,
            store_id: scope.store_id(),
            order_id,
            transfer_code,
            bank_bin: cfg.bank_bin,
            account_number: cfg.account_number,
            account_name: cfg.account_name,
            amount_minor: total_minor,
            currency,
            emvco_qr_payload: payload,
            qr_image_url: image_url,
            status,
            external_tx_id: ext_tx,
            paid_amount_minor: paid_m,
            paid_at,
            expires_at: exp_at,
            created_at,
        })
    }

    /// Reconciles an incoming bank-transfer webhook (SePay / Casso / PayOS / custom) atomically.
    pub async fn reconcile_webhook(
        pool: &PgPool,
        store_id: StoreId,
        master_key: &[u8],
        provided_secret: &str,
        payload: &VietQrWebhookPayload,
    ) -> Result<VietQrReconcileOutcome, DomainError> {
        let store_uuid = store_id.as_uuid();
        let secret_row: Option<(Vec<u8>, bool)> = sqlx::query_as(
            "SELECT webhook_secret_ciphertext, enabled FROM vietqr_payment_configs WHERE store_id = $1 AND webhook_secret_ciphertext IS NOT NULL",
        )
        .bind(store_uuid)
        .fetch_optional(pool)
        .await?;

        let (ct, enabled) = secret_row.ok_or_else(|| DomainError::Unauthorized {
            code: "VIETQR_WEBHOOK_UNCONFIGURED",
            message: "VietQR webhook secret is not configured for this store".to_string(),
        })?;
        if !enabled {
            return Err(DomainError::Conflict {
                code: "VIETQR_DISABLED",
                message: "VietQR is disabled for this store".to_string(),
            });
        }

        let expected = decrypt_secret_aead_fqmf2(
            master_key,
            SecretAeadContext {
                purpose: "vietqr_webhook_secret_v1",
                key_version: 1,
                owner_id: store_uuid,
                subject_id: store_uuid,
            },
            &ct,
        )?;
        let provided_bytes = provided_secret.trim().as_bytes();
        if expected.len() != provided_bytes.len()
            || !bool::from(expected.as_slice().ct_eq(provided_bytes))
        {
            return Err(DomainError::Unauthorized {
                code: "VIETQR_WEBHOOK_SECRET_INVALID",
                message: "Invalid VietQR webhook secret".to_string(),
            });
        }

        let mut tx = pool.begin().await?;

        // Idempotent replay check on external_tx_id
        let dup: Option<(Uuid, String)> = sqlx::query_as(
            "SELECT order_id, transfer_code FROM vietqr_payment_intents WHERE store_id = $1 AND external_tx_id = $2",
        )
        .bind(store_uuid)
        .bind(payload.external_tx_id.trim())
        .fetch_optional(&mut *tx)
        .await?;
        if let Some((oid, tcode)) = dup {
            tx.commit().await?;
            return Ok(VietQrReconcileOutcome {
                matched: true,
                deduplicated: true,
                order_id: Some(OrderId::from_uuid(oid)),
                transfer_code: Some(tcode),
                status: "paid".to_string(),
            });
        }

        // Match pending VietQR intent whose transfer_code appears inside bank transfer content
        // Extract exact alphanumeric tokens from the transfer memo (split on whitespace/punctuation)
        // so e.g. `FQORD100` never falsely matches pending code `FQORD10`, and lock only the matched row.
        let mut tokens: Vec<String> = payload
            .transfer_content
            .split(|c: char| !c.is_ascii_alphanumeric())
            .filter(|t| t.len() >= 4)
            .map(str::to_ascii_uppercase)
            .collect();
        tokens.sort();
        tokens.dedup();

        let matched_intent: Option<(Uuid, Uuid, String, i64)> = if tokens.is_empty() {
            None
        } else {
            sqlx::query_as(
                r#"
                SELECT id, order_id, transfer_code, amount_minor
                  FROM vietqr_payment_intents
                 WHERE store_id = $1
                   AND status = 'pending'
                   AND upper(transfer_code) = ANY($2)
                 ORDER BY length(transfer_code) DESC, created_at ASC
                 LIMIT 1
                   FOR UPDATE
                "#,
            )
            .bind(store_uuid)
            .bind(&tokens)
            .fetch_optional(&mut *tx)
            .await?
        };

        let Some((intent_id, order_uuid, transfer_code, expected_minor)) = matched_intent else {
            tx.commit().await?;
            return Ok(VietQrReconcileOutcome {
                matched: false,
                deduplicated: false,
                order_id: None,
                transfer_code: None,
                status: "unmatched".to_string(),
            });
        };

        let next_status = if payload.amount_minor >= expected_minor {
            if payload.amount_minor > expected_minor {
                "overpaid"
            } else {
                "paid"
            }
        } else {
            "underpaid"
        };

        sqlx::query(
            r#"
            UPDATE vietqr_payment_intents
               SET status = $1,
                   external_tx_id = $2,
                   paid_amount_minor = $3,
                   paid_at = now()
             WHERE store_id = $4 AND id = $5
            "#,
        )
        .bind(next_status)
        .bind(payload.external_tx_id.trim())
        .bind(payload.amount_minor)
        .bind(store_uuid)
        .bind(intent_id)
        .execute(&mut *tx)
        .await?;

        if payload.amount_minor >= expected_minor {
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
            .bind(store_uuid)
            .bind(order_uuid)
            .execute(&mut *tx)
            .await?;

            sqlx::query(
                "UPDATE orders SET payment_status = 'paid', order_status = CASE WHEN order_status = 'placed' THEN 'confirmed' ELSE order_status END, updated_at = now() WHERE store_id = $1 AND id = $2",
            )
            .bind(store_uuid)
            .bind(order_uuid)
            .execute(&mut *tx)
            .await?;
        }

        // Record durable workflow run
        let wf_id = Uuid::new_v4();
        sqlx::query(
            r#"
            INSERT INTO workflow_runs (
                id, store_id, workflow_name, idempotency_key, status,
                input_json, output_json, started_at, finished_at
            ) VALUES ($1, $2, 'vietqr.reconcile', $3, 'completed', $4, $5, now(), now())
            "#,
        )
        .bind(wf_id)
        .bind(store_uuid)
        .bind(payload.external_tx_id.trim())
        .bind(serde_json::json!({
            "external_tx_id": payload.external_tx_id,
            "amount_minor": payload.amount_minor,
            "transfer_code": transfer_code,
        }))
        .bind(serde_json::json!({
            "order_id": order_uuid,
            "status": next_status,
        }))
        .execute(&mut *tx)
        .await?;

        tx.commit().await?;

        Ok(VietQrReconcileOutcome {
            matched: true,
            deduplicated: false,
            order_id: Some(OrderId::from_uuid(order_uuid)),
            transfer_code: Some(transfer_code),
            status: next_status.to_string(),
        })
    }
}

// =============================================================================
// SEA NATIONAL EMVCo QR GENERATORS (PromptPay TH, PayNow SG, DuitNow MY, QRIS ID)
// =============================================================================

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SeaQrPayloadView {
    pub country_code: String,
    pub rail_name: String,
    pub currency: String,
    pub amount_minor: i64,
    pub reference: String,
    pub emvco_qr_payload: String,
}

fn format_two_decimal_amount(amount_minor: i64) -> String {
    format!("{}.{:02}", amount_minor / 100, (amount_minor % 100).abs())
}

/// Generates a real EMVCo Merchant-Presented QR payload with ISO/IEC 13239 CRC16-CCITT (`0x1021`)
/// for Southeast Asian instant QR payment rails (`TH` PromptPay, `SG` PayNow, `MY` DuitNow, `ID` QRIS).
pub fn build_sea_emvco_qr_payload(
    country_code: &str,
    merchant_proxy_id: &str,
    amount_minor: i64,
    reference: &str,
) -> Result<SeaQrPayloadView, DomainError> {
    let cc = country_code.trim().to_ascii_uppercase();
    let proxy = merchant_proxy_id.trim();
    if proxy.len() < 4 || proxy.len() > 64 {
        return Err(DomainError::Validation {
            code: "INVALID_SEA_QR_MERCHANT_ID",
            message: "merchant_proxy_id must be 4..64 chars".to_string(),
        });
    }
    if amount_minor <= 0 {
        return Err(DomainError::Validation {
            code: "INVALID_SEA_QR_AMOUNT",
            message: "amount_minor must be > 0".to_string(),
        });
    }
    let clean_ref: String = reference
        .chars()
        .filter(char::is_ascii_alphanumeric)
        .take(25)
        .collect();

    let (rail_name, currency, iso_ccy_num, tag26_or_29, amount_str) = match cc.as_str() {
        "TH" => {
            // PromptPay Thailand: Tag 29, AID A000000677010111, Subtag 01 (mobile formatted 0066...) or 02 (Tax ID)
            let normalized = if proxy.starts_with('0') && proxy.len() == 10 {
                format!("0066{}", &proxy[1..])
            } else {
                proxy.to_string()
            };
            let sub_tag = if normalized.len() == 13 && normalized.starts_with("0066") {
                "01"
            } else {
                "02"
            };
            let mai = format!(
                "{}{}",
                tlv("00", "A000000677010111"),
                tlv(sub_tag, &normalized)
            );
            (
                "PromptPay QR",
                "THB",
                "764",
                tlv("29", &mai),
                format_two_decimal_amount(amount_minor),
            )
        }
        "SG" => {
            // PayNow Singapore: Tag 26, AID SG.PAYNOW, 01=2 (UEN) or 0 (mobile), 02=proxy, 03=0 (fixed amount)
            let proxy_type = if proxy.starts_with('+') || proxy.chars().all(|c| c.is_ascii_digit())
            {
                "0"
            } else {
                "2"
            };
            let mai = format!(
                "{}{}{}{}",
                tlv("00", "SG.PAYNOW"),
                tlv("01", proxy_type),
                tlv("02", proxy),
                tlv("03", "0")
            );
            (
                "PayNow QR",
                "SGD",
                "702",
                tlv("26", &mai),
                format_two_decimal_amount(amount_minor),
            )
        }
        "MY" => {
            // DuitNow Malaysia: Tag 26, AID A0000006150001, 01=01, 02=merchant_id
            let mai = format!(
                "{}{}{}",
                tlv("00", "A0000006150001"),
                tlv("01", "01"),
                tlv("02", proxy)
            );
            (
                "DuitNow QR",
                "MYR",
                "458",
                tlv("26", &mai),
                format_two_decimal_amount(amount_minor),
            )
        }
        "ID" => {
            // QRIS Indonesia: Tag 26, Reverse Domain ID.CO.QRIS.WWW, 01=NMID/PAN, 03=UMI
            let mai = format!(
                "{}{}{}",
                tlv("00", "ID.CO.QRIS.WWW"),
                tlv("01", proxy),
                tlv("03", "UMI")
            );
            (
                "QRIS",
                "IDR",
                "360",
                tlv("26", &mai),
                amount_minor.to_string(),
            )
        }
        _ => {
            return Err(DomainError::Validation {
                code: "UNSUPPORTED_SEA_QR_COUNTRY",
                message: format!(
                    "Unsupported SEA QR country '{cc}'; supported: TH (PromptPay), SG (PayNow), MY (DuitNow), ID (QRIS)"
                ),
            });
        }
    };

    let mut body = String::new();
    body.push_str(&tlv("00", "01")); // Payload Format Indicator
    body.push_str(&tlv("01", "12")); // Dynamic QR
    body.push_str(&tag26_or_29);
    body.push_str(&tlv("52", "5999")); // MCC
    body.push_str(&tlv("53", iso_ccy_num));
    body.push_str(&tlv("54", &amount_str));
    body.push_str(&tlv("58", &cc));
    if !clean_ref.is_empty() {
        let add_data = tlv("01", &clean_ref);
        body.push_str(&tlv("62", &add_data));
    }
    body.push_str("6304");
    let crc = crc16_ccitt(body.as_bytes());
    body.push_str(&format!("{crc:04X}"));

    Ok(SeaQrPayloadView {
        country_code: cc,
        rail_name: rail_name.to_string(),
        currency: currency.to_string(),
        amount_minor,
        reference: clean_ref,
        emvco_qr_payload: body,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn vietqr_emvco_payload_contains_napas_aid_vnd_and_valid_crc16() {
        let qr = build_vietqr_emvco_payload("970422", "0123456789", 250_000, "FQORD1001").unwrap();
        assert!(qr.starts_with("000201010212"));
        assert!(qr.contains("A000000727"));
        assert!(qr.contains("970422"));
        assert!(qr.contains("5303704"));
        assert!(qr.contains("5406250000"));
        assert!(qr.contains("5802VN"));
        assert!(qr.contains("FQORD1001"));

        // Verify trailing 4-hex CRC16-CCITT matches payload prefix
        let (prefix, crc_hex) = qr.split_at(qr.len() - 4);
        assert!(prefix.ends_with("6304"));
        let recomputed = format!("{:04X}", crc16_ccitt(prefix.as_bytes()));
        assert_eq!(crc_hex, recomputed);
    }

    #[test]
    fn sea_emvco_qr_generators_produce_valid_crc16_for_th_sg_my_id() {
        for (cc, proxy, amount, ccy_num) in [
            ("TH", "0812345678", 12_500_i64, "764"),
            ("SG", "UEN202600001A", 4_990_i64, "702"),
            ("MY", "MYMERCHANT01", 8_950_i64, "458"),
            ("ID", "ID2026123456789", 250_000_i64, "360"),
        ] {
            let res = build_sea_emvco_qr_payload(cc, proxy, amount, "ORD9001").unwrap();
            assert_eq!(res.country_code, cc);
            assert!(res.emvco_qr_payload.contains(&format!("5303{ccy_num}")));
            assert!(res.emvco_qr_payload.contains(&format!("5802{cc}")));
            let (prefix, crc_hex) = res
                .emvco_qr_payload
                .split_at(res.emvco_qr_payload.len() - 4);
            assert!(prefix.ends_with("6304"));
            assert_eq!(crc_hex, format!("{:04X}", crc16_ccitt(prefix.as_bytes())));
        }
    }
}
