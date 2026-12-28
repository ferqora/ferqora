//! Wave 2 M2.4 (Upgraded): Extended Payment & Tax Adapters (`VNPay` v2.1.0, `PayPal` Orders v2, `Stripe Tax`).
//!
//! Includes:
//! - Deterministic `VNPay` HMAC-SHA512 checksum, signed checkout URL builder, IPN/Return verifier,
//!   and live `reqwest` QueryDR HTTP client (`VnpayHttpClient`).
//! - Live `PayPal` OAuth2 + Orders v2 create/capture HTTP client (`PayPalHttpClient`) + webhook HMAC helper.
//! - Deterministic `Stripe Tax` minor-unit parity evaluator.

use std::time::Duration;

use chrono::{DateTime, FixedOffset, Utc};
use ferqora_foundation::{CurrencyCode, DomainError, OrderId, StoreId};
use ferqora_identity::{decrypt_secret_aead_fqmf2, SecretAeadContext};
use hmac::{Hmac, Mac};
use reqwest::{redirect::Policy, Client};
use serde::{Deserialize, Serialize};
use sha2::{Sha256, Sha512};
use sqlx::PgPool;
use uuid::Uuid;

type HmacSha512 = Hmac<Sha512>;
type HmacSha256 = Hmac<Sha256>;

fn percent_encode_form(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for b in input.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(b as char);
            }
            b' ' => out.push('+'),
            other => {
                out.push('%');
                out.push_str(&format!("{other:02X}"));
            }
        }
    }
    out
}

/// Deterministic `VNPay` HMAC-SHA512 checksum generator over sorted canonical `k=v` pairs.
pub fn compute_vnpay_hmac_sha512(
    secret: &str,
    params: &[(&str, &str)],
) -> Result<String, DomainError> {
    if secret.trim().is_empty() {
        return Err(DomainError::Validation {
            code: "MISSING_VNPAY_SECRET",
            message: "VNPay hash secret must not be empty".to_string(),
        });
    }
    let mut sorted: Vec<(&str, &str)> = params
        .iter()
        .copied()
        .filter(|(k, _)| *k != "vnp_SecureHash" && *k != "vnp_SecureHashType")
        .collect();
    sorted.sort_by_key(|(k, _)| *k);
    let hash_data = sorted
        .iter()
        .map(|(k, v)| format!("{k}={v}"))
        .collect::<Vec<_>>()
        .join("&");

    let mut mac =
        HmacSha512::new_from_slice(secret.as_bytes()).map_err(|_| DomainError::Validation {
            code: "INVALID_VNPAY_HMAC_KEY",
            message: "Invalid HMAC-SHA512 key".to_string(),
        })?;
    mac.update(hash_data.as_bytes());
    Ok(hex::encode(mac.finalize().into_bytes()))
}

pub fn verify_vnpay_hmac_sha512(
    secret: &str,
    params: &[(&str, &str)],
    provided_hex: &str,
) -> Result<bool, DomainError> {
    let expected = compute_vnpay_hmac_sha512(secret, params)?;
    let provided = provided_hex.trim().to_ascii_lowercase();
    if expected.len() != provided.len() {
        return Ok(false);
    }
    let diff = expected
        .as_bytes()
        .iter()
        .zip(provided.as_bytes())
        .fold(0_u8, |acc, (a, b)| acc | (a ^ b));
    Ok(diff == 0)
}

/// Converts FERQORA zero-decimal `VND` integer amount into VNPay's `amount * 100` wire field.
pub fn encode_vnpay_amount(amount_minor: i64, currency: CurrencyCode) -> Result<i64, DomainError> {
    if currency != CurrencyCode::VND || amount_minor <= 0 {
        return Err(DomainError::Validation {
            code: "INVALID_VNPAY_AMOUNT_OR_CURRENCY",
            message: "VNPay requires positive VND minor-unit amount".to_string(),
        });
    }
    amount_minor
        .checked_mul(100)
        .ok_or(DomainError::ArithmeticOverflow)
}

/// Decodes VNPay's `vnp_Amount` (`vnd * 100`) back into FERQORA zero-decimal `VND` minor units.
pub fn decode_vnpay_amount(vnp_amount_wire: i64) -> Result<i64, DomainError> {
    if vnp_amount_wire <= 0 || vnp_amount_wire % 100 != 0 {
        return Err(DomainError::Validation {
            code: "INVALID_VNPAY_WIRE_AMOUNT",
            message: "VNPay wire amount must be a positive multiple of 100".to_string(),
        });
    }
    Ok(vnp_amount_wire / 100)
}

// =============================================================================
// LIVE VNPAY v2.1.0 CLIENT (Signed Redirect URL, IPN Verifier & QueryDR HTTP)
// =============================================================================

#[derive(Debug, Clone)]
pub struct VnpayClientConfig {
    pub tmn_code: String,
    pub hash_secret: String,
    pub payment_gateway_url: String,
    pub api_transaction_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VnpayCreatePaymentInput {
    pub txn_ref: String,
    pub amount_vnd: i64,
    pub order_info: String,
    pub return_url: String,
    pub client_ip: String,
    pub locale: String,
    pub order_type: String,
    pub bank_code: Option<String>,
    pub created_at_utc: DateTime<Utc>,
    pub expire_minutes: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VnpayIpnVerification {
    pub signature_valid: bool,
    pub txn_ref: String,
    pub transaction_no: Option<String>,
    pub amount_vnd: i64,
    pub response_code: String,
    pub transaction_status: String,
    pub is_paid: bool,
    pub ack_rsp_code: &'static str,
    pub ack_message: &'static str,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VnpayQueryDrInput {
    pub txn_ref: String,
    pub order_info: String,
    pub transaction_date_gmt7: String,
    pub client_ip: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VnpayQueryDrResponse {
    pub response_code: String,
    pub transaction_status: Option<String>,
    pub message: Option<String>,
    pub raw: serde_json::Value,
}

#[derive(Debug, Clone)]
pub struct VnpayHttpClient {
    config: VnpayClientConfig,
    http: Client,
}

impl VnpayHttpClient {
    pub fn new(config: VnpayClientConfig) -> Result<Self, DomainError> {
        if config.tmn_code.trim().is_empty() || config.hash_secret.trim().is_empty() {
            return Err(DomainError::Validation {
                code: "INVALID_VNPAY_CONFIG",
                message: "VNPay tmn_code and hash_secret are required".to_string(),
            });
        }
        let _ = ferqora_foundation::validate_outbound_http_url(&config.payment_gateway_url)?;
        let _ = ferqora_foundation::validate_outbound_http_url(&config.api_transaction_url)?;
        let http = Client::builder()
            .timeout(Duration::from_secs(15))
            .redirect(Policy::none())
            .build()
            .map_err(|e| DomainError::Conflict {
                code: "VNPAY_HTTP_CLIENT_ERROR",
                message: format!("Failed to build VNPay HTTP client: {e}"),
            })?;
        Ok(Self { config, http })
    }

    /// Generates a signed VNPay v2.1.0 hosted payment redirect URL.
    pub fn build_payment_url(
        &self,
        input: &VnpayCreatePaymentInput,
    ) -> Result<String, DomainError> {
        let wire_amount = encode_vnpay_amount(input.amount_vnd, CurrencyCode::VND)?;
        let gmt7 = FixedOffset::east_opt(7 * 3600).ok_or_else(|| DomainError::Validation {
            code: "INVALID_TIMEZONE_OFFSET",
            message: "Invalid GMT+7 fixed offset".to_string(),
        })?;
        let created = input.created_at_utc.with_timezone(&gmt7);
        let expire = (input.created_at_utc
            + chrono::Duration::minutes(input.expire_minutes.clamp(5, 120)))
        .with_timezone(&gmt7);

        let create_date = created.format("%Y%m%d%H%M%S").to_string();
        let expire_date = expire.format("%Y%m%d%H%M%S").to_string();
        let amount_str = wire_amount.to_string();
        let locale = if input.locale.eq_ignore_ascii_case("en") {
            "en"
        } else {
            "vn"
        };

        let mut encoded_pairs: Vec<(String, String)> = vec![
            ("vnp_Amount".to_string(), percent_encode_form(&amount_str)),
            ("vnp_Command".to_string(), "pay".to_string()),
            ("vnp_CreateDate".to_string(), create_date),
            ("vnp_CurrCode".to_string(), "VND".to_string()),
            ("vnp_ExpireDate".to_string(), expire_date),
            (
                "vnp_IpAddr".to_string(),
                percent_encode_form(input.client_ip.trim()),
            ),
            ("vnp_Locale".to_string(), locale.to_string()),
            (
                "vnp_OrderInfo".to_string(),
                percent_encode_form(input.order_info.trim()),
            ),
            (
                "vnp_OrderType".to_string(),
                percent_encode_form(if input.order_type.trim().is_empty() {
                    "other"
                } else {
                    input.order_type.trim()
                }),
            ),
            (
                "vnp_ReturnUrl".to_string(),
                percent_encode_form(input.return_url.trim()),
            ),
            (
                "vnp_TmnCode".to_string(),
                percent_encode_form(self.config.tmn_code.trim()),
            ),
            (
                "vnp_TxnRef".to_string(),
                percent_encode_form(input.txn_ref.trim()),
            ),
            ("vnp_Version".to_string(), "2.1.0".to_string()),
        ];

        if let Some(bank) = input
            .bank_code
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            encoded_pairs.push(("vnp_BankCode".to_string(), percent_encode_form(bank)));
        }

        encoded_pairs.sort_by(|a, b| a.0.cmp(&b.0));
        let ref_pairs: Vec<(&str, &str)> = encoded_pairs
            .iter()
            .map(|(k, v)| (k.as_str(), v.as_str()))
            .collect();
        let signature = compute_vnpay_hmac_sha512(&self.config.hash_secret, &ref_pairs)?;
        let query = encoded_pairs
            .iter()
            .map(|(k, v)| format!("{k}={v}"))
            .collect::<Vec<_>>()
            .join("&");

        let base = self.config.payment_gateway_url.trim_end_matches('?');
        Ok(format!("{base}?{query}&vnp_SecureHash={signature}"))
    }

    /// Verifies a VNPay IPN / Return query parameter map and returns the canonical VNPay ACK code.
    pub fn verify_ipn_params(
        &self,
        params: &[(String, String)],
    ) -> Result<VnpayIpnVerification, DomainError> {
        let mut provided_hash = String::new();
        let mut txn_ref = String::new();
        let mut transaction_no = None;
        let mut response_code = String::new();
        let mut transaction_status = String::new();
        let mut wire_amount_str = String::new();

        let mut encoded_for_mac: Vec<(String, String)> = Vec::with_capacity(params.len());
        for (k, v) in params {
            match k.as_str() {
                "vnp_SecureHash" => provided_hash = v.clone(),
                "vnp_SecureHashType" => {}
                other => {
                    if other == "vnp_TxnRef" {
                        txn_ref = v.clone();
                    } else if other == "vnp_TransactionNo" {
                        transaction_no = Some(v.clone());
                    } else if other == "vnp_ResponseCode" {
                        response_code = v.clone();
                    } else if other == "vnp_TransactionStatus" {
                        transaction_status = v.clone();
                    } else if other == "vnp_Amount" {
                        wire_amount_str = v.clone();
                    }
                    encoded_for_mac.push((k.clone(), percent_encode_form(v)));
                }
            }
        }

        let ref_pairs: Vec<(&str, &str)> = encoded_for_mac
            .iter()
            .map(|(k, v)| (k.as_str(), v.as_str()))
            .collect();
        let sig_ok =
            verify_vnpay_hmac_sha512(&self.config.hash_secret, &ref_pairs, &provided_hash)?;

        if !sig_ok {
            return Ok(VnpayIpnVerification {
                signature_valid: false,
                txn_ref,
                transaction_no,
                amount_vnd: 0,
                response_code,
                transaction_status,
                is_paid: false,
                ack_rsp_code: "97",
                ack_message: "Invalid Checksum",
            });
        }

        let wire_amount: i64 = wire_amount_str
            .parse()
            .map_err(|_| DomainError::Validation {
                code: "INVALID_VNPAY_WIRE_AMOUNT",
                message: "vnp_Amount is missing or non-numeric".to_string(),
            })?;
        let amount_vnd = decode_vnpay_amount(wire_amount)?;
        let is_paid = response_code == "00" && transaction_status == "00";

        Ok(VnpayIpnVerification {
            signature_valid: true,
            txn_ref,
            transaction_no,
            amount_vnd,
            response_code,
            transaction_status,
            is_paid,
            ack_rsp_code: "00",
            ack_message: "Confirm Success",
        })
    }

    /// Calls VNPay's `querydr` merchant transaction API over HTTPS with HMAC-SHA512 pipe signature.
    pub async fn query_transaction(
        &self,
        input: &VnpayQueryDrInput,
    ) -> Result<VnpayQueryDrResponse, DomainError> {
        let gmt7 = FixedOffset::east_opt(7 * 3600).ok_or_else(|| DomainError::Validation {
            code: "INVALID_TIMEZONE_OFFSET",
            message: "Invalid GMT+7 fixed offset".to_string(),
        })?;
        let request_id = Uuid::new_v4().simple().to_string();
        let create_date = Utc::now()
            .with_timezone(&gmt7)
            .format("%Y%m%d%H%M%S")
            .to_string();

        // VNPay QueryDR signature format:
        // requestId|version|command|tmnCode|txnRef|transactionDate|createDate|ipAddr|orderInfo
        let hash_input = format!(
            "{}|2.1.0|querydr|{}|{}|{}|{}|{}|{}",
            request_id,
            self.config.tmn_code.trim(),
            input.txn_ref.trim(),
            input.transaction_date_gmt7.trim(),
            create_date,
            input.client_ip.trim(),
            input.order_info.trim()
        );
        let mut mac =
            HmacSha512::new_from_slice(self.config.hash_secret.as_bytes()).map_err(|_| {
                DomainError::Validation {
                    code: "INVALID_VNPAY_HMAC_KEY",
                    message: "Invalid HMAC-SHA512 key".to_string(),
                }
            })?;
        mac.update(hash_input.as_bytes());
        let secure_hash = hex::encode(mac.finalize().into_bytes());

        let payload = serde_json::json!({
            "vnp_RequestId": request_id,
            "vnp_Version": "2.1.0",
            "vnp_Command": "querydr",
            "vnp_TmnCode": self.config.tmn_code.trim(),
            "vnp_TxnRef": input.txn_ref.trim(),
            "vnp_OrderInfo": input.order_info.trim(),
            "vnp_TransactionDate": input.transaction_date_gmt7.trim(),
            "vnp_CreateDate": create_date,
            "vnp_IpAddr": input.client_ip.trim(),
            "vnp_SecureHash": secure_hash,
        });

        let resp = self
            .http
            .post(&self.config.api_transaction_url)
            .json(&payload)
            .send()
            .await
            .map_err(|e| DomainError::Conflict {
                code: "VNPAY_QUERYDR_HTTP_ERROR",
                message: format!("VNPay QueryDR request failed: {e}"),
            })?;

        let status = resp.status();
        let body: serde_json::Value = resp.json().await.map_err(|e| DomainError::Conflict {
            code: "VNPAY_QUERYDR_DECODE_ERROR",
            message: format!("VNPay QueryDR JSON decode error: {e}"),
        })?;
        if !status.is_success() {
            return Err(DomainError::Conflict {
                code: "VNPAY_QUERYDR_HTTP_STATUS",
                message: format!("VNPay QueryDR returned HTTP {}: {body}", status.as_u16()),
            });
        }

        Ok(VnpayQueryDrResponse {
            response_code: body
                .get("vnp_ResponseCode")
                .and_then(serde_json::Value::as_str)
                .unwrap_or("99")
                .to_string(),
            transaction_status: body
                .get("vnp_TransactionStatus")
                .and_then(serde_json::Value::as_str)
                .map(String::from),
            message: body
                .get("vnp_Message")
                .and_then(serde_json::Value::as_str)
                .map(String::from),
            raw: body,
        })
    }
}

// =============================================================================
// LIVE PAYPAL ORDERS v2 HTTP CLIENT (OAuth2 + Create/Capture Order)
// =============================================================================

#[derive(Debug, Clone)]
pub struct PayPalClientConfig {
    pub api_base_url: String,
    pub client_id: String,
    pub client_secret: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PayPalOrderOutcome {
    pub id: String,
    pub status: String,
    pub approve_url: Option<String>,
    pub raw: serde_json::Value,
}

#[derive(Debug, Clone)]
pub struct PayPalHttpClient {
    config: PayPalClientConfig,
    http: Client,
}

impl PayPalHttpClient {
    pub fn new(config: PayPalClientConfig) -> Result<Self, DomainError> {
        if config.client_id.trim().is_empty() || config.client_secret.trim().is_empty() {
            return Err(DomainError::Validation {
                code: "INVALID_PAYPAL_CONFIG",
                message: "PayPal client_id and client_secret are required".to_string(),
            });
        }
        let _ = ferqora_foundation::validate_outbound_http_url(&config.api_base_url)?;
        let http = Client::builder()
            .timeout(Duration::from_secs(15))
            .redirect(Policy::none())
            .build()
            .map_err(|e| DomainError::Conflict {
                code: "PAYPAL_HTTP_CLIENT_ERROR",
                message: format!("Failed to build PayPal HTTP client: {e}"),
            })?;
        Ok(Self { config, http })
    }

    pub async fn fetch_access_token(&self) -> Result<String, DomainError> {
        let url = format!(
            "{}/v1/oauth2/token",
            self.config.api_base_url.trim_end_matches('/')
        );
        let resp = self
            .http
            .post(&url)
            .basic_auth(
                self.config.client_id.trim(),
                Some(self.config.client_secret.trim()),
            )
            .form(&[("grant_type", "client_credentials")])
            .send()
            .await
            .map_err(|e| DomainError::Conflict {
                code: "PAYPAL_OAUTH_HTTP_ERROR",
                message: format!("PayPal OAuth2 token request failed: {e}"),
            })?;
        if !resp.status().is_success() {
            return Err(DomainError::Conflict {
                code: "PAYPAL_OAUTH_HTTP_STATUS",
                message: format!("PayPal OAuth2 returned HTTP {}", resp.status().as_u16()),
            });
        }
        let body: serde_json::Value = resp.json().await.map_err(|e| DomainError::Conflict {
            code: "PAYPAL_OAUTH_DECODE_ERROR",
            message: format!("PayPal OAuth2 decode error: {e}"),
        })?;
        body.get("access_token")
            .and_then(serde_json::Value::as_str)
            .map(String::from)
            .ok_or_else(|| DomainError::Conflict {
                code: "PAYPAL_OAUTH_MISSING_TOKEN",
                message: "PayPal OAuth2 missing access_token".to_string(),
            })
    }

    pub async fn create_order(
        &self,
        access_token: &str,
        reference_id: &str,
        currency: CurrencyCode,
        amount_decimal: &str,
        return_url: &str,
        cancel_url: &str,
    ) -> Result<PayPalOrderOutcome, DomainError> {
        let url = format!(
            "{}/v2/checkout/orders",
            self.config.api_base_url.trim_end_matches('/')
        );
        let payload = serde_json::json!({
            "intent": "CAPTURE",
            "purchase_units": [{
                "reference_id": reference_id,
                "amount": {
                    "currency_code": currency.as_str(),
                    "value": amount_decimal,
                }
            }],
            "application_context": {
                "return_url": return_url,
                "cancel_url": cancel_url,
            }
        });
        let resp = self
            .http
            .post(&url)
            .bearer_auth(access_token)
            .header("PayPal-Request-Id", reference_id)
            .json(&payload)
            .send()
            .await
            .map_err(|e| DomainError::Conflict {
                code: "PAYPAL_ORDER_HTTP_ERROR",
                message: format!("PayPal create order failed: {e}"),
            })?;
        if !resp.status().is_success() {
            return Err(DomainError::Conflict {
                code: "PAYPAL_ORDER_HTTP_STATUS",
                message: format!(
                    "PayPal create order returned HTTP {}",
                    resp.status().as_u16()
                ),
            });
        }
        let body: serde_json::Value = resp.json().await.map_err(|e| DomainError::Conflict {
            code: "PAYPAL_ORDER_DECODE_ERROR",
            message: format!("PayPal order JSON decode error: {e}"),
        })?;
        let approve_url = body
            .get("links")
            .and_then(serde_json::Value::as_array)
            .and_then(|arr| {
                arr.iter()
                    .find(|l| l.get("rel").and_then(serde_json::Value::as_str) == Some("approve"))
            })
            .and_then(|l| l.get("href").and_then(serde_json::Value::as_str))
            .map(String::from);

        Ok(PayPalOrderOutcome {
            id: body
                .get("id")
                .and_then(serde_json::Value::as_str)
                .unwrap_or_default()
                .to_string(),
            status: body
                .get("status")
                .and_then(serde_json::Value::as_str)
                .unwrap_or("UNKNOWN")
                .to_string(),
            approve_url,
            raw: body,
        })
    }

    pub async fn capture_order(
        &self,
        access_token: &str,
        paypal_order_id: &str,
    ) -> Result<PayPalOrderOutcome, DomainError> {
        let url = format!(
            "{}/v2/checkout/orders/{}/capture",
            self.config.api_base_url.trim_end_matches('/'),
            percent_encode_form(paypal_order_id)
        );
        let resp = self
            .http
            .post(&url)
            .bearer_auth(access_token)
            .header("Content-Type", "application/json")
            .body("{}")
            .send()
            .await
            .map_err(|e| DomainError::Conflict {
                code: "PAYPAL_CAPTURE_HTTP_ERROR",
                message: format!("PayPal capture order failed: {e}"),
            })?;
        if !resp.status().is_success() {
            return Err(DomainError::Conflict {
                code: "PAYPAL_CAPTURE_HTTP_STATUS",
                message: format!(
                    "PayPal capture order returned HTTP {}",
                    resp.status().as_u16()
                ),
            });
        }
        let body: serde_json::Value = resp.json().await.map_err(|e| DomainError::Conflict {
            code: "PAYPAL_CAPTURE_DECODE_ERROR",
            message: format!("PayPal capture decode error: {e}"),
        })?;
        Ok(PayPalOrderOutcome {
            id: body
                .get("id")
                .and_then(serde_json::Value::as_str)
                .unwrap_or(paypal_order_id)
                .to_string(),
            status: body
                .get("status")
                .and_then(serde_json::Value::as_str)
                .unwrap_or("UNKNOWN")
                .to_string(),
            approve_url: None,
            raw: body,
        })
    }
}

// =============================================================================
// STRIPE TAX PARITY & PAYPAL WEBHOOK HMAC HELPERS
// =============================================================================

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct StripeTaxLineResult {
    pub reference: String,
    pub amount_minor: i64,
    pub tax_amount_minor: i64,
    pub rate_bps: i32,
}

/// Deterministic `Stripe Tax` minor-unit parity evaluator matching half-up bps rounding.
pub fn evaluate_stripe_tax_line_parity(
    reference: &str,
    amount_minor: i64,
    rate_bps: i32,
    tax_inclusive: bool,
) -> Result<StripeTaxLineResult, DomainError> {
    if amount_minor < 0 || !(0..=10_000).contains(&rate_bps) {
        return Err(DomainError::Validation {
            code: "INVALID_STRIPE_TAX_INPUT",
            message: "amount_minor >= 0 and rate_bps in 0..=10000 required".to_string(),
        });
    }
    let amt = i128::from(amount_minor);
    let bps = i128::from(rate_bps);
    let tax_128 = if tax_inclusive {
        (amt * bps + (10_000 + bps) / 2) / (10_000 + bps)
    } else {
        (amt * bps + 5_000) / 10_000
    };
    let tax_amount_minor = i64::try_from(tax_128).map_err(|_| DomainError::ArithmeticOverflow)?;
    Ok(StripeTaxLineResult {
        reference: reference.to_string(),
        amount_minor,
        tax_amount_minor,
        rate_bps,
    })
}

/// Deterministic PayPal webhook MAC verifier (`transmission_id|timestamp|webhook_id|crc_hex`).
pub fn compute_paypal_webhook_hmac(
    secret: &str,
    transmission_id: &str,
    timestamp: &str,
    webhook_id: &str,
    payload_sha256_hex: &str,
) -> Result<String, DomainError> {
    let msg = format!("{transmission_id}|{timestamp}|{webhook_id}|{payload_sha256_hex}");
    let mut mac =
        HmacSha256::new_from_slice(secret.as_bytes()).map_err(|_| DomainError::Validation {
            code: "INVALID_PAYPAL_HMAC_KEY",
            message: "Invalid HMAC-SHA256 key".to_string(),
        })?;
    mac.update(msg.as_bytes());
    Ok(hex::encode(mac.finalize().into_bytes()))
}

// =============================================================================
// LIVE MOMO v2 & ZALOPAY v2 HTTP CLIENTS (VIETNAM E-WALLETS)
// =============================================================================

fn compute_hmac_sha256_hex(secret: &str, data: &str) -> Result<String, DomainError> {
    if secret.trim().is_empty() {
        return Err(DomainError::Validation {
            code: "MISSING_HMAC_SECRET",
            message: "HMAC secret must not be empty".to_string(),
        });
    }
    let mut mac =
        HmacSha256::new_from_slice(secret.as_bytes()).map_err(|_| DomainError::Validation {
            code: "INVALID_HMAC_KEY",
            message: "Invalid HMAC-SHA256 key".to_string(),
        })?;
    mac.update(data.as_bytes());
    Ok(hex::encode(mac.finalize().into_bytes()))
}

fn ct_eq_hex(expected: &str, provided: &str) -> bool {
    let p = provided.trim().to_ascii_lowercase();
    if expected.len() != p.len() {
        return false;
    }
    expected
        .as_bytes()
        .iter()
        .zip(p.as_bytes())
        .fold(0_u8, |acc, (a, b)| acc | (a ^ b))
        == 0
}

#[derive(Debug, Clone)]
pub struct MomoClientConfig {
    pub partner_code: String,
    pub access_key: String,
    pub secret_key: String,
    pub api_base_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MomoCreatePaymentInput {
    pub order_id: String,
    pub request_id: String,
    pub amount_vnd: i64,
    pub order_info: String,
    pub redirect_url: String,
    pub ipn_url: String,
    pub extra_data: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MomoCreatePaymentResponse {
    pub result_code: i32,
    pub message: String,
    pub pay_url: String,
}

pub struct MomoHttpClient {
    config: MomoClientConfig,
    http: Client,
}

impl MomoHttpClient {
    pub fn new(config: MomoClientConfig) -> Result<Self, DomainError> {
        let _ = ferqora_foundation::validate_outbound_http_url(&config.api_base_url)?;
        let http = Client::builder()
            .timeout(Duration::from_secs(15))
            .redirect(Policy::none())
            .build()
            .map_err(|e| DomainError::Conflict {
                code: "MOMO_HTTP_INIT_FAILED",
                message: format!("Failed to initialize MoMo HTTP client: {e}"),
            })?;
        Ok(Self { config, http })
    }

    pub async fn create_payment(
        &self,
        input: &MomoCreatePaymentInput,
    ) -> Result<MomoCreatePaymentResponse, DomainError> {
        if input.amount_vnd <= 0 {
            return Err(DomainError::Validation {
                code: "INVALID_MOMO_AMOUNT",
                message: "MoMo amount_vnd must be positive".to_string(),
            });
        }
        let request_type = "captureWallet";
        let raw_sig = format!(
            "accessKey={}&amount={}&extraData={}&ipnUrl={}&orderId={}&orderInfo={}&partnerCode={}&redirectUrl={}&requestId={}&requestType={}",
            self.config.access_key,
            input.amount_vnd,
            input.extra_data,
            input.ipn_url,
            input.order_id,
            input.order_info,
            self.config.partner_code,
            input.redirect_url,
            input.request_id,
            request_type
        );
        let signature = compute_hmac_sha256_hex(&self.config.secret_key, &raw_sig)?;
        let url = format!(
            "{}/v2/gateway/api/create",
            self.config.api_base_url.trim_end_matches('/')
        );
        let resp = self
            .http
            .post(&url)
            .json(&serde_json::json!({
                "partnerCode": self.config.partner_code,
                "accessKey": self.config.access_key,
                "requestId": input.request_id,
                "amount": input.amount_vnd,
                "orderId": input.order_id,
                "orderInfo": input.order_info,
                "redirectUrl": input.redirect_url,
                "ipnUrl": input.ipn_url,
                "extraData": input.extra_data,
                "requestType": request_type,
                "signature": signature,
                "lang": "vi"
            }))
            .send()
            .await
            .map_err(|e| DomainError::Conflict {
                code: "MOMO_HTTP_ERROR",
                message: format!("MoMo API request failed: {e}"),
            })?;
        let json: serde_json::Value = resp.json().await.map_err(|e| DomainError::Conflict {
            code: "MOMO_INVALID_JSON",
            message: format!("Invalid MoMo response JSON: {e}"),
        })?;
        Ok(MomoCreatePaymentResponse {
            result_code: json
                .get("resultCode")
                .and_then(serde_json::Value::as_i64)
                .unwrap_or(-1) as i32,
            message: json
                .get("message")
                .and_then(serde_json::Value::as_str)
                .unwrap_or("")
                .to_string(),
            pay_url: json
                .get("payUrl")
                .and_then(serde_json::Value::as_str)
                .unwrap_or("")
                .to_string(),
        })
    }

    pub fn verify_ipn_signature(
        &self,
        raw_canonical_fields: &str,
        provided_signature: &str,
    ) -> Result<bool, DomainError> {
        let expected = compute_hmac_sha256_hex(&self.config.secret_key, raw_canonical_fields)?;
        Ok(ct_eq_hex(&expected, provided_signature))
    }
}

#[derive(Debug, Clone)]
pub struct ZaloPayClientConfig {
    pub app_id: i64,
    pub key1: String,
    pub key2: String,
    pub api_base_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ZaloPayCreateOrderInput {
    pub app_trans_id: String,
    pub app_user: String,
    pub amount_vnd: i64,
    pub app_time_ms: i64,
    pub description: String,
    pub embed_data_json: String,
    pub item_json: String,
    pub callback_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ZaloPayCreateOrderResponse {
    pub return_code: i32,
    pub return_message: String,
    pub order_url: String,
    pub zp_trans_token: String,
}

pub struct ZaloPayHttpClient {
    config: ZaloPayClientConfig,
    http: Client,
}

impl ZaloPayHttpClient {
    pub fn new(config: ZaloPayClientConfig) -> Result<Self, DomainError> {
        let _ = ferqora_foundation::validate_outbound_http_url(&config.api_base_url)?;
        let http = Client::builder()
            .timeout(Duration::from_secs(15))
            .redirect(Policy::none())
            .build()
            .map_err(|e| DomainError::Conflict {
                code: "ZALOPAY_HTTP_INIT_FAILED",
                message: format!("Failed to initialize ZaloPay HTTP client: {e}"),
            })?;
        Ok(Self { config, http })
    }

    pub async fn create_order(
        &self,
        input: &ZaloPayCreateOrderInput,
    ) -> Result<ZaloPayCreateOrderResponse, DomainError> {
        if input.amount_vnd <= 0 {
            return Err(DomainError::Validation {
                code: "INVALID_ZALOPAY_AMOUNT",
                message: "ZaloPay amount_vnd must be positive".to_string(),
            });
        }
        let mac_input = format!(
            "{}|{}|{}|{}|{}|{}|{}",
            self.config.app_id,
            input.app_trans_id,
            input.app_user,
            input.amount_vnd,
            input.app_time_ms,
            input.embed_data_json,
            input.item_json
        );
        let mac = compute_hmac_sha256_hex(&self.config.key1, &mac_input)?;
        let url = format!(
            "{}/v2/create",
            self.config.api_base_url.trim_end_matches('/')
        );
        let resp = self
            .http
            .post(&url)
            .json(&serde_json::json!({
                "app_id": self.config.app_id,
                "app_trans_id": input.app_trans_id,
                "app_user": input.app_user,
                "amount": input.amount_vnd,
                "app_time": input.app_time_ms,
                "description": input.description,
                "embed_data": input.embed_data_json,
                "item": input.item_json,
                "callback_url": input.callback_url,
                "mac": mac
            }))
            .send()
            .await
            .map_err(|e| DomainError::Conflict {
                code: "ZALOPAY_HTTP_ERROR",
                message: format!("ZaloPay API request failed: {e}"),
            })?;
        let json: serde_json::Value = resp.json().await.map_err(|e| DomainError::Conflict {
            code: "ZALOPAY_INVALID_JSON",
            message: format!("Invalid ZaloPay response JSON: {e}"),
        })?;
        Ok(ZaloPayCreateOrderResponse {
            return_code: json
                .get("return_code")
                .and_then(serde_json::Value::as_i64)
                .unwrap_or(-1) as i32,
            return_message: json
                .get("return_message")
                .and_then(serde_json::Value::as_str)
                .unwrap_or("")
                .to_string(),
            order_url: json
                .get("order_url")
                .and_then(serde_json::Value::as_str)
                .unwrap_or("")
                .to_string(),
            zp_trans_token: json
                .get("zp_trans_token")
                .and_then(serde_json::Value::as_str)
                .unwrap_or("")
                .to_string(),
        })
    }

    pub fn compute_callback_mac(&self, data_json: &str) -> Result<String, DomainError> {
        compute_hmac_sha256_hex(&self.config.key2, data_json)
    }

    pub fn verify_callback_mac(
        &self,
        data_json: &str,
        provided_mac: &str,
    ) -> Result<bool, DomainError> {
        let expected = self.compute_callback_mac(data_json)?;
        Ok(ct_eq_hex(&expected, provided_mac))
    }
}

// =============================================================================
// DB-BACKED VNPAY LIVE CHECKOUT URL & ATOMIC IPN RECONCILIATION
// =============================================================================

#[derive(Debug, Clone, Serialize)]
pub struct VnpayCheckoutUrlView {
    pub order_id: OrderId,
    pub order_number: String,
    pub txn_ref: String,
    pub amount_vnd: i64,
    pub payment_url: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct VnpayIpnAckResponse {
    #[serde(rename = "RspCode")]
    pub rsp_code: String,
    #[serde(rename = "Message")]
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub order_id: Option<OrderId>,
}

pub struct PgVnpayReconciliationRepository;

impl PgVnpayReconciliationRepository {
    async fn load_vnpay_client(
        pool: &PgPool,
        store_id: StoreId,
        master_key: &[u8],
    ) -> Result<VnpayHttpClient, DomainError> {
        let store_uuid = store_id.as_uuid();
        type Row = (bool, Option<String>, Option<String>, Option<Vec<u8>>);
        let row: Option<Row> = sqlx::query_as(
            r#"
            SELECT enabled, endpoint_url, public_identifier, secret_ciphertext
              FROM store_adapter_configs
             WHERE store_id = $1 AND adapter_kind = 'vnpay'
            "#,
        )
        .bind(store_uuid)
        .fetch_optional(pool)
        .await?;

        let (enabled, endpoint_opt, tmn_opt, ct_opt) =
            row.ok_or_else(|| DomainError::Conflict {
                code: "VNPAY_NOT_CONFIGURED",
                message: "VNPay adapter is not configured for this store".to_string(),
            })?;
        if !enabled {
            return Err(DomainError::Conflict {
                code: "VNPAY_DISABLED",
                message: "VNPay adapter is disabled for this store".to_string(),
            });
        }
        let tmn_code =
            tmn_opt
                .filter(|s| !s.trim().is_empty())
                .ok_or_else(|| DomainError::Conflict {
                    code: "VNPAY_TMN_CODE_MISSING",
                    message: "VNPay tmn_code (public_identifier) is required".to_string(),
                })?;
        let ct = ct_opt.ok_or_else(|| DomainError::Conflict {
            code: "VNPAY_SECRET_MISSING",
            message: "VNPay hash secret is not configured".to_string(),
        })?;
        let secret_bytes = decrypt_secret_aead_fqmf2(
            master_key,
            SecretAeadContext {
                purpose: "adapter_secret_v1",
                key_version: 1,
                owner_id: store_uuid,
                subject_id: store_uuid,
            },
            &ct,
        )?;
        let hash_secret = String::from_utf8(secret_bytes).map_err(|_| DomainError::Conflict {
            code: "VNPAY_SECRET_CORRUPT",
            message: "Decrypted VNPay secret is not valid UTF-8".to_string(),
        })?;
        let gateway_url = endpoint_opt
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| "https://sandbox.vnpayment.vn/paymentv2/vpcpay.html".to_string());
        VnpayHttpClient::new(VnpayClientConfig {
            tmn_code,
            hash_secret,
            payment_gateway_url: gateway_url,
            api_transaction_url: "https://sandbox.vnpayment.vn/merchant_webapi/api/transaction"
                .to_string(),
        })
    }

    pub async fn build_checkout_redirect_url(
        pool: &PgPool,
        store_id: StoreId,
        master_key: &[u8],
        order_id: OrderId,
        return_url: &str,
        client_ip: &str,
        locale: &str,
    ) -> Result<VnpayCheckoutUrlView, DomainError> {
        let client = Self::load_vnpay_client(pool, store_id, master_key).await?;
        let row: Option<(String, String, i64)> = sqlx::query_as(
            "SELECT order_number, trim(currency), total_minor FROM orders WHERE store_id = $1 AND id = $2",
        )
        .bind(store_id.as_uuid())
        .bind(order_id.as_uuid())
        .fetch_optional(pool)
        .await?;
        let (order_number, ccy_str, total_minor) = row.ok_or_else(|| DomainError::NotFound {
            code: "ORDER_NOT_FOUND",
            message: format!("Order {order_id} not found"),
        })?;
        let currency: CurrencyCode = ccy_str.parse()?;
        if currency != CurrencyCode::VND {
            return Err(DomainError::Validation {
                code: "VNPAY_REQUIRES_VND",
                message: format!(
                    "VNPay requires VND order currency (got {})",
                    currency.as_str()
                ),
            });
        }
        let txn_ref: String = order_number
            .chars()
            .filter(char::is_ascii_alphanumeric)
            .collect();
        let vnp_locale = if locale.to_ascii_lowercase().starts_with("en") {
            "en"
        } else {
            "vn"
        };
        let payment_url = client.build_payment_url(&VnpayCreatePaymentInput {
            txn_ref: txn_ref.clone(),
            amount_vnd: total_minor,
            order_info: format!("Thanh toan don hang {order_number}"),
            return_url: return_url.trim().to_string(),
            client_ip: client_ip.trim().to_string(),
            locale: vnp_locale.to_string(),
            order_type: "other".to_string(),
            bank_code: None,
            created_at_utc: Utc::now(),
            expire_minutes: 15,
        })?;
        Ok(VnpayCheckoutUrlView {
            order_id,
            order_number,
            txn_ref,
            amount_vnd: total_minor,
            payment_url,
        })
    }

    pub async fn reconcile_ipn(
        pool: &PgPool,
        store_id: StoreId,
        master_key: &[u8],
        params: &[(String, String)],
    ) -> Result<VnpayIpnAckResponse, DomainError> {
        let client = Self::load_vnpay_client(pool, store_id, master_key).await?;
        let verified = client.verify_ipn_params(params)?;
        if !verified.signature_valid {
            return Ok(VnpayIpnAckResponse {
                rsp_code: "97".to_string(),
                message: "Invalid Checksum".to_string(),
                order_id: None,
            });
        }

        let store_uuid = store_id.as_uuid();
        let mut tx = pool.begin().await?;
        let ord: Option<(Uuid, i64, String)> = sqlx::query_as(
            r#"
            SELECT id, total_minor, payment_status
              FROM orders
             WHERE store_id = $1
               AND regexp_replace(order_number, '[^A-Za-z0-9]', '', 'g') = $2
               FOR UPDATE
            "#,
        )
        .bind(store_uuid)
        .bind(&verified.txn_ref)
        .fetch_optional(&mut *tx)
        .await?;

        let Some((order_uuid, expected_total, payment_status)) = ord else {
            tx.commit().await?;
            return Ok(VnpayIpnAckResponse {
                rsp_code: "01".to_string(),
                message: "Order not found".to_string(),
                order_id: None,
            });
        };

        if expected_total != verified.amount_vnd {
            tx.commit().await?;
            return Ok(VnpayIpnAckResponse {
                rsp_code: "04".to_string(),
                message: "Invalid amount".to_string(),
                order_id: Some(OrderId::from_uuid(order_uuid)),
            });
        }

        if payment_status == "paid" {
            tx.commit().await?;
            return Ok(VnpayIpnAckResponse {
                rsp_code: "02".to_string(),
                message: "Order already confirmed".to_string(),
                order_id: Some(OrderId::from_uuid(order_uuid)),
            });
        }

        if verified.is_paid {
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
        }

        sqlx::query(
            r#"
            INSERT INTO workflow_runs (
                id, store_id, workflow_name, idempotency_key, status,
                input_json, output_json, started_at, finished_at
            ) VALUES ($1, $2, 'vnpay.ipn', $3, 'completed', $4, $5, now(), now())
            "#,
        )
        .bind(Uuid::new_v4())
        .bind(store_uuid)
        .bind(
            verified
                .transaction_no
                .as_deref()
                .unwrap_or(&verified.txn_ref),
        )
        .bind(serde_json::json!({
            "txn_ref": verified.txn_ref,
            "amount_vnd": verified.amount_vnd,
            "response_code": verified.response_code,
        }))
        .bind(serde_json::json!({
            "order_id": order_uuid,
            "is_paid": verified.is_paid,
        }))
        .execute(&mut *tx)
        .await?;

        tx.commit().await?;
        Ok(VnpayIpnAckResponse {
            rsp_code: "00".to_string(),
            message: "Confirm Success".to_string(),
            order_id: Some(OrderId::from_uuid(order_uuid)),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    #[test]
    fn vnpay_signed_url_and_ipn_verification_roundtrip() {
        let client = VnpayHttpClient::new(VnpayClientConfig {
            tmn_code: "FERQORA1".to_string(),
            hash_secret: "secret_key_for_vnpay_test_123456".to_string(),
            payment_gateway_url: "https://sandbox.vnpayment.vn/paymentv2/vpcpay.html".to_string(),
            api_transaction_url: "https://sandbox.vnpayment.vn/merchant_webapi/api/transaction"
                .to_string(),
        })
        .unwrap();

        let url = client
            .build_payment_url(&VnpayCreatePaymentInput {
                txn_ref: "ORDVN1001".to_string(),
                amount_vnd: 350_000,
                order_info: "Thanh toan don hang ORDVN1001".to_string(),
                return_url: "https://shop.ferqora.vn/checkout/vnpay-return".to_string(),
                client_ip: "127.0.0.1".to_string(),
                locale: "vn".to_string(),
                order_type: "other".to_string(),
                bank_code: Some("VNPAYQR".to_string()),
                created_at_utc: Utc::now(),
                expire_minutes: 15,
            })
            .unwrap();
        assert!(url.contains("vnp_Amount=35000000"));
        assert!(url.contains("vnp_SecureHash="));

        // Verify IPN with valid HMAC-SHA512
        let mut ipn_params = vec![
            ("vnp_Amount".to_string(), "35000000".to_string()),
            ("vnp_ResponseCode".to_string(), "00".to_string()),
            ("vnp_TmnCode".to_string(), "FERQORA1".to_string()),
            ("vnp_TransactionNo".to_string(), "14556677".to_string()),
            ("vnp_TransactionStatus".to_string(), "00".to_string()),
            ("vnp_TxnRef".to_string(), "ORDVN1001".to_string()),
        ];
        let encoded: Vec<(String, String)> = ipn_params
            .iter()
            .map(|(k, v)| (k.clone(), percent_encode_form(v)))
            .collect();
        let ref_pairs: Vec<(&str, &str)> = encoded
            .iter()
            .map(|(k, v)| (k.as_str(), v.as_str()))
            .collect();
        let sig =
            compute_vnpay_hmac_sha512("secret_key_for_vnpay_test_123456", &ref_pairs).unwrap();
        ipn_params.push(("vnp_SecureHash".to_string(), sig));

        let verified = client.verify_ipn_params(&ipn_params).unwrap();
        assert!(verified.signature_valid);
        assert!(verified.is_paid);
        assert_eq!(verified.amount_vnd, 350_000);
        assert_eq!(verified.ack_rsp_code, "00");
    }

    #[tokio::test]
    async fn vnpay_querydr_and_paypal_orders_live_http_roundtrip() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();

        let server = tokio::spawn(async move {
            for _ in 0..3 {
                let (mut stream, _) = listener.accept().await.unwrap();
                let mut buf = vec![0_u8; 4096];
                let n = stream.read(&mut buf).await.unwrap();
                let req = String::from_utf8_lossy(&buf[..n]);
                let json_resp = if req.contains("/querydr") {
                    r#"{"vnp_ResponseCode":"00","vnp_TransactionStatus":"00","vnp_Message":"Success"}"#
                } else if req.contains("/v1/oauth2/token") {
                    r#"{"access_token":"pp_live_tok_abc","token_type":"Bearer"}"#
                } else {
                    r#"{"id":"PP-ORD-99","status":"CREATED","links":[{"rel":"approve","href":"https://www.sandbox.paypal.com/checkoutnow?token=PP-ORD-99"}]}"#
                };
                let http_resp = format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                    json_resp.len(),
                    json_resp
                );
                stream.write_all(http_resp.as_bytes()).await.unwrap();
            }
        });

        let vnp = VnpayHttpClient::new(VnpayClientConfig {
            tmn_code: "FERQORA1".to_string(),
            hash_secret: "secret_123".to_string(),
            payment_gateway_url: format!("http://{addr}/pay"),
            api_transaction_url: format!("http://{addr}/querydr"),
        })
        .unwrap();
        let dr = vnp
            .query_transaction(&VnpayQueryDrInput {
                txn_ref: "ORD1".to_string(),
                order_info: "Check ORD1".to_string(),
                transaction_date_gmt7: "20261221230000".to_string(),
                client_ip: "127.0.0.1".to_string(),
            })
            .await
            .unwrap();
        assert_eq!(dr.response_code, "00");

        let pp = PayPalHttpClient::new(PayPalClientConfig {
            api_base_url: format!("http://{addr}"),
            client_id: "cid".to_string(),
            client_secret: "csec".to_string(),
        })
        .unwrap();
        let tok = pp.fetch_access_token().await.unwrap();
        assert_eq!(tok, "pp_live_tok_abc");
        let ord = pp
            .create_order(
                &tok,
                "ORD-1",
                CurrencyCode::USD,
                "49.99",
                "https://shop.test/ok",
                "https://shop.test/cancel",
            )
            .await
            .unwrap();
        assert_eq!(ord.id, "PP-ORD-99");
        assert!(ord.approve_url.unwrap().contains("PP-ORD-99"));

        server.await.unwrap();
    }

    #[tokio::test]
    async fn momo_v2_and_zalopay_v2_live_http_and_hmac_roundtrip() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();

        let server = tokio::spawn(async move {
            for _ in 0..2 {
                let (mut stream, _) = listener.accept().await.unwrap();
                let mut buf = vec![0_u8; 4096];
                let n = stream.read(&mut buf).await.unwrap();
                let req = String::from_utf8_lossy(&buf[..n]);
                let json_resp = if req.contains("/v2/gateway/api/create") {
                    r#"{"partnerCode":"MOMOTEST","orderId":"ORD-MOMO-1","requestId":"REQ-1","amount":150000,"resultCode":0,"message":"Successful.","payUrl":"https://test-payment.momo.vn/v2/gateway/pay?t=abc"}"#
                } else {
                    r#"{"return_code":1,"return_message":"Giao dịch thành công","order_url":"https://sbgateway.zalopay.vn/openinapp?order=xyz","zp_trans_token":"zp_tok_123"}"#
                };
                let http_resp = format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                    json_resp.len(),
                    json_resp
                );
                stream.write_all(http_resp.as_bytes()).await.unwrap();
            }
        });

        let momo = MomoHttpClient::new(MomoClientConfig {
            partner_code: "MOMOTEST".to_string(),
            access_key: "momo_access_1".to_string(),
            secret_key: "momo_secret_1".to_string(),
            api_base_url: format!("http://{addr}"),
        })
        .unwrap();
        let m_res = momo
            .create_payment(&MomoCreatePaymentInput {
                order_id: "ORD-MOMO-1".to_string(),
                request_id: "REQ-1".to_string(),
                amount_vnd: 150_000,
                order_info: "Thanh toan don ORD-MOMO-1".to_string(),
                redirect_url: "https://shop.vn/return".to_string(),
                ipn_url: "https://api.shop.vn/momo/ipn".to_string(),
                extra_data: String::new(),
            })
            .await
            .unwrap();
        assert_eq!(m_res.result_code, 0);
        assert!(m_res.pay_url.contains("momo.vn"));

        let zp = ZaloPayHttpClient::new(ZaloPayClientConfig {
            app_id: 2553,
            key1: "zp_key1_secret".to_string(),
            key2: "zp_key2_secret".to_string(),
            api_base_url: format!("http://{addr}"),
        })
        .unwrap();
        let z_res = zp
            .create_order(&ZaloPayCreateOrderInput {
                app_trans_id: "261222_ORD1".to_string(),
                app_user: "khach@shop.vn".to_string(),
                amount_vnd: 150_000,
                app_time_ms: 1_766_300_000_000,
                description: "Thanh toan ORD1".to_string(),
                embed_data_json: "{}".to_string(),
                item_json: "[]".to_string(),
                callback_url: "https://api.shop.vn/zalopay/cb".to_string(),
            })
            .await
            .unwrap();
        assert_eq!(z_res.return_code, 1);
        assert!(z_res.order_url.contains("zalopay.vn"));

        let cb_data = r#"{"app_trans_id":"261222_ORD1","amount":150000}"#;
        let cb_mac = zp.compute_callback_mac(cb_data).unwrap();
        assert!(zp.verify_callback_mac(cb_data, &cb_mac).unwrap());
        assert!(!zp.verify_callback_mac(cb_data, "deadbeef").unwrap());

        server.await.unwrap();
    }
}
