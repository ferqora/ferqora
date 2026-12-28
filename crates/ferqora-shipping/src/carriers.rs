//! Wave 4: Live Vietnam & SEA Shipping Carrier Adapters (`GHN`, `GHTK`),
//! Vietnam Administrative Units & SEA Country Packs Registry.

use std::time::Duration;

use chrono::{DateTime, Utc};
use ferqora_foundation::{DomainError, OrderId, RequestId, StoreId, UserId};
use ferqora_observability::{AuditActorType, NewAuditEvent, PgAuditRepository};
use ferqora_store::StoreScopeGuard;
use reqwest::{redirect::Policy, Client};
use serde::{Deserialize, Serialize};
use sqlx::PgPool;
use uuid::Uuid;

// =============================================================================
// 1. SEA COUNTRY PACKS REGISTRY (VN-FIRST -> TH, ID, SG, MY, PH)
// =============================================================================

#[derive(Debug, Clone, Serialize)]
pub struct SeaCountryPackSpec {
    pub country_code: &'static str,
    pub name_en: &'static str,
    pub name_vi: &'static str,
    pub default_currency: &'static str,
    pub default_locale: &'static str,
    pub standard_tax_label: &'static str,
    pub standard_tax_bps: i32,
    pub payment_methods: &'static [&'static str],
    pub shipping_carriers: &'static [&'static str],
    pub messaging_channels: &'static [&'static str],
    pub cod_prevalent: bool,
}

pub const SEA_COUNTRY_PACKS: &[SeaCountryPackSpec] = &[
    SeaCountryPackSpec {
        country_code: "VN",
        name_en: "Vietnam",
        name_vi: "Việt Nam",
        default_currency: "VND",
        default_locale: "vi-VN",
        standard_tax_label: "VAT 8% / 10% (Nghị định 70/2025)",
        standard_tax_bps: 800,
        payment_methods: &["cod", "vietqr", "vnpay_v1", "momo", "zalopay"],
        shipping_carriers: &["ghn", "ghtk", "viettel_post", "jt_express", "ahamove"],
        messaging_channels: &["zalo_zns", "email"],
        cod_prevalent: true,
    },
    SeaCountryPackSpec {
        country_code: "TH",
        name_en: "Thailand",
        name_vi: "Thái Lan",
        default_currency: "THB",
        default_locale: "en-US",
        standard_tax_label: "VAT 7%",
        standard_tax_bps: 700,
        payment_methods: &["promptpay", "cod", "omise", "stripe_v1"],
        shipping_carriers: &["flash_express", "jt_express", "lalamove"],
        messaging_channels: &["line_oa", "email"],
        cod_prevalent: true,
    },
    SeaCountryPackSpec {
        country_code: "ID",
        name_en: "Indonesia",
        name_vi: "Indonesia",
        default_currency: "IDR",
        default_locale: "en-US",
        standard_tax_label: "PPN 11%",
        standard_tax_bps: 1100,
        payment_methods: &["qris", "xendit_va", "gopay", "cod"],
        shipping_carriers: &["jne", "jt_express", "ninja_van"],
        messaging_channels: &["whatsapp", "email"],
        cod_prevalent: true,
    },
    SeaCountryPackSpec {
        country_code: "SG",
        name_en: "Singapore",
        name_vi: "Singapore",
        default_currency: "SGD",
        default_locale: "en-US",
        standard_tax_label: "GST 9%",
        standard_tax_bps: 900,
        payment_methods: &["paynow", "stripe_v1", "grabpay"],
        shipping_carriers: &["ninja_van", "lalamove"],
        messaging_channels: &["whatsapp", "email"],
        cod_prevalent: false,
    },
    SeaCountryPackSpec {
        country_code: "MY",
        name_en: "Malaysia",
        name_vi: "Malaysia",
        default_currency: "MYR",
        default_locale: "en-US",
        standard_tax_label: "SST 8%",
        standard_tax_bps: 800,
        payment_methods: &["duitnow", "fpx", "stripe_v1", "cod"],
        shipping_carriers: &["ninja_van", "jt_express", "lalamove"],
        messaging_channels: &["whatsapp", "email"],
        cod_prevalent: false,
    },
    SeaCountryPackSpec {
        country_code: "PH",
        name_en: "Philippines",
        name_vi: "Philippines",
        default_currency: "PHP",
        default_locale: "en-US",
        standard_tax_label: "VAT 12%",
        standard_tax_bps: 1200,
        payment_methods: &["gcash", "maya", "cod", "xendit"],
        shipping_carriers: &["jt_express", "ninja_van", "lalamove"],
        messaging_channels: &["messenger", "email"],
        cod_prevalent: true,
    },
];

// =============================================================================
// 2. VIETNAM PROVINCES / CITIES REGISTRY
// =============================================================================

#[derive(Debug, Clone, Serialize)]
pub struct VnProvinceSpec {
    pub code: &'static str,
    pub name_vi: &'static str,
    pub name_en: &'static str,
    pub ghn_province_id: i32,
    pub region: &'static str,
}

pub const VN_PROVINCES: &[VnProvinceSpec] = &[
    VnProvinceSpec {
        code: "VN-SG",
        name_vi: "TP. Hồ Chí Minh",
        name_en: "Ho Chi Minh City",
        ghn_province_id: 202,
        region: "south",
    },
    VnProvinceSpec {
        code: "VN-HN",
        name_vi: "TP. Hà Nội",
        name_en: "Hanoi",
        ghn_province_id: 201,
        region: "north",
    },
    VnProvinceSpec {
        code: "VN-DN",
        name_vi: "TP. Đà Nẵng",
        name_en: "Da Nang",
        ghn_province_id: 203,
        region: "central",
    },
    VnProvinceSpec {
        code: "VN-HP",
        name_vi: "TP. Hải Phòng",
        name_en: "Hai Phong",
        ghn_province_id: 224,
        region: "north",
    },
    VnProvinceSpec {
        code: "VN-CT",
        name_vi: "TP. Cần Thơ",
        name_en: "Can Tho",
        ghn_province_id: 220,
        region: "south",
    },
    VnProvinceSpec {
        code: "VN-26",
        name_vi: "TP. Huế",
        name_en: "Hue City",
        ghn_province_id: 223,
        region: "central",
    },
    VnProvinceSpec {
        code: "VN-57",
        name_vi: "Bình Dương",
        name_en: "Binh Duong",
        ghn_province_id: 205,
        region: "south",
    },
    VnProvinceSpec {
        code: "VN-39",
        name_vi: "Đồng Nai",
        name_en: "Dong Nai",
        ghn_province_id: 204,
        region: "south",
    },
    VnProvinceSpec {
        code: "VN-34",
        name_vi: "Khánh Hòa",
        name_en: "Khanh Hoa",
        ghn_province_id: 208,
        region: "central",
    },
    VnProvinceSpec {
        code: "VN-35",
        name_vi: "Lâm Đồng",
        name_en: "Lam Dong",
        ghn_province_id: 209,
        region: "central",
    },
    VnProvinceSpec {
        code: "VN-22",
        name_vi: "Nghệ An",
        name_en: "Nghe An",
        ghn_province_id: 235,
        region: "central",
    },
    VnProvinceSpec {
        code: "VN-21",
        name_vi: "Thanh Hóa",
        name_en: "Thanh Hoa",
        ghn_province_id: 234,
        region: "central",
    },
    VnProvinceSpec {
        code: "VN-13",
        name_vi: "Quảng Ninh",
        name_en: "Quang Ninh",
        ghn_province_id: 230,
        region: "north",
    },
    VnProvinceSpec {
        code: "VN-56",
        name_vi: "Bắc Ninh",
        name_en: "Bac Ninh",
        ghn_province_id: 249,
        region: "north",
    },
    VnProvinceSpec {
        code: "VN-43",
        name_vi: "Bà Rịa - Vũng Tàu",
        name_en: "Ba Ria - Vung Tau",
        ghn_province_id: 206,
        region: "south",
    },
    VnProvinceSpec {
        code: "VN-41",
        name_vi: "Long An",
        name_en: "Long An",
        ghn_province_id: 211,
        region: "south",
    },
    VnProvinceSpec {
        code: "VN-33",
        name_vi: "Đắk Lắk",
        name_en: "Dak Lak",
        ghn_province_id: 210,
        region: "central",
    },
    VnProvinceSpec {
        code: "VN-31",
        name_vi: "Bình Định",
        name_en: "Binh Dinh",
        ghn_province_id: 262,
        region: "central",
    },
    VnProvinceSpec {
        code: "VN-27",
        name_vi: "Quảng Nam",
        name_en: "Quang Nam",
        ghn_province_id: 243,
        region: "central",
    },
    VnProvinceSpec {
        code: "VN-44",
        name_vi: "An Giang",
        name_en: "An Giang",
        ghn_province_id: 217,
        region: "south",
    },
];

// =============================================================================
// 3. LIVE GHN & GHTK HTTP CLIENTS
// =============================================================================

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CarrierFeeQuoteRequest {
    pub from_district_id: i32,
    pub to_district_id: i32,
    pub to_ward_code: String,
    pub weight_grams: i32,
    pub insurance_value_vnd: i64,
    pub from_province: Option<String>,
    pub to_province: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CarrierFeeQuoteResponse {
    pub carrier_code: String,
    pub total_fee_vnd: i64,
    pub service_fee_vnd: i64,
    pub insurance_fee_vnd: i64,
    pub raw: serde_json::Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CarrierCreateShipmentRequest {
    pub order_number: String,
    pub recipient_name: String,
    pub recipient_phone: String,
    pub recipient_address: String,
    pub to_ward_code: String,
    pub to_district_id: i32,
    pub to_province_name: String,
    pub weight_grams: i32,
    pub cod_amount_vnd: i64,
    pub insurance_value_vnd: i64,
    pub note: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CarrierCreateShipmentOutcome {
    pub carrier_code: String,
    pub external_order_code: String,
    pub shipping_fee_vnd: i64,
    pub label_url: Option<String>,
    pub raw: serde_json::Value,
}

#[derive(Debug, Clone)]
pub struct GhnHttpClient {
    base_url: String,
    token: String,
    shop_id: String,
    http: Client,
}

impl GhnHttpClient {
    pub fn new(base_url: &str, token: &str, shop_id: &str) -> Result<Self, DomainError> {
        if token.trim().is_empty() || shop_id.trim().is_empty() {
            return Err(DomainError::Validation {
                code: "INVALID_GHN_CREDENTIALS",
                message: "GHN api token and shop_id are required".to_string(),
            });
        }
        let validated_url = ferqora_foundation::validate_outbound_http_url(base_url)?;
        let http = Client::builder()
            .timeout(Duration::from_secs(15))
            .redirect(Policy::none())
            .build()
            .map_err(|e| DomainError::Conflict {
                code: "GHN_HTTP_CLIENT_ERROR",
                message: format!("Failed to build GHN HTTP client: {e}"),
            })?;
        Ok(Self {
            base_url: validated_url,
            token: token.trim().to_string(),
            shop_id: shop_id.trim().to_string(),
            http,
        })
    }

    pub async fn calculate_fee(
        &self,
        req: &CarrierFeeQuoteRequest,
    ) -> Result<CarrierFeeQuoteResponse, DomainError> {
        let url = format!("{}/shiip/public-api/v2/shipping-order/fee", self.base_url);
        let payload = serde_json::json!({
            "service_type_id": 2,
            "from_district_id": req.from_district_id,
            "to_district_id": req.to_district_id,
            "to_ward_code": req.to_ward_code,
            "weight": req.weight_grams.max(100),
            "insurance_value": req.insurance_value_vnd.max(0),
        });
        let resp = self
            .http
            .post(&url)
            .header("Token", &self.token)
            .header("ShopId", &self.shop_id)
            .json(&payload)
            .send()
            .await
            .map_err(|e| DomainError::Conflict {
                code: "GHN_FEE_REQUEST_FAILED",
                message: format!("GHN calculate fee request failed: {e}"),
            })?;
        if !resp.status().is_success() {
            return Err(DomainError::Conflict {
                code: "GHN_FEE_HTTP_STATUS",
                message: format!("GHN fee API returned HTTP {}", resp.status().as_u16()),
            });
        }
        let body: serde_json::Value = resp.json().await.map_err(|e| DomainError::Conflict {
            code: "GHN_FEE_DECODE_ERROR",
            message: format!("GHN fee response decode error: {e}"),
        })?;
        let data = body.get("data").unwrap_or(&body);
        Ok(CarrierFeeQuoteResponse {
            carrier_code: "ghn".to_string(),
            total_fee_vnd: data
                .get("total")
                .and_then(serde_json::Value::as_i64)
                .unwrap_or(0),
            service_fee_vnd: data
                .get("service_fee")
                .and_then(serde_json::Value::as_i64)
                .unwrap_or(0),
            insurance_fee_vnd: data
                .get("insurance_fee")
                .and_then(serde_json::Value::as_i64)
                .unwrap_or(0),
            raw: body,
        })
    }

    pub async fn create_order(
        &self,
        req: &CarrierCreateShipmentRequest,
    ) -> Result<CarrierCreateShipmentOutcome, DomainError> {
        let url = format!(
            "{}/shiip/public-api/v2/shipping-order/create",
            self.base_url
        );
        let payload = serde_json::json!({
            "payment_type_id": if req.cod_amount_vnd > 0 { 2 } else { 1 },
            "note": req.note,
            "required_note": "CHOXEMHANGKHONGTHU",
            "client_order_code": req.order_number,
            "to_name": req.recipient_name,
            "to_phone": req.recipient_phone,
            "to_address": req.recipient_address,
            "to_ward_code": req.to_ward_code,
            "to_district_id": req.to_district_id,
            "cod_amount": req.cod_amount_vnd,
            "insurance_value": req.insurance_value_vnd,
            "weight": req.weight_grams.max(100),
            "service_type_id": 2,
        });
        let resp = self
            .http
            .post(&url)
            .header("Token", &self.token)
            .header("ShopId", &self.shop_id)
            .json(&payload)
            .send()
            .await
            .map_err(|e| DomainError::Conflict {
                code: "GHN_CREATE_REQUEST_FAILED",
                message: format!("GHN create order failed: {e}"),
            })?;
        if !resp.status().is_success() {
            return Err(DomainError::Conflict {
                code: "GHN_CREATE_HTTP_STATUS",
                message: format!("GHN create order returned HTTP {}", resp.status().as_u16()),
            });
        }
        let body: serde_json::Value = resp.json().await.map_err(|e| DomainError::Conflict {
            code: "GHN_CREATE_DECODE_ERROR",
            message: format!("GHN create decode error: {e}"),
        })?;
        let data = body.get("data").unwrap_or(&body);
        let code = data
            .get("order_code")
            .and_then(serde_json::Value::as_str)
            .ok_or_else(|| DomainError::Conflict {
                code: "GHN_MISSING_ORDER_CODE",
                message: "GHN response missing data.order_code".to_string(),
            })?
            .to_string();
        let fee = data
            .get("total_fee")
            .and_then(serde_json::Value::as_i64)
            .unwrap_or(0);
        Ok(CarrierCreateShipmentOutcome {
            carrier_code: "ghn".to_string(),
            external_order_code: code,
            shipping_fee_vnd: fee,
            label_url: None,
            raw: body,
        })
    }
}

#[derive(Debug, Clone)]
pub struct GhtkHttpClient {
    base_url: String,
    token: String,
    http: Client,
}

impl GhtkHttpClient {
    pub fn new(base_url: &str, token: &str) -> Result<Self, DomainError> {
        if token.trim().is_empty() {
            return Err(DomainError::Validation {
                code: "INVALID_GHTK_CREDENTIALS",
                message: "GHTK api token is required".to_string(),
            });
        }
        let validated_url = ferqora_foundation::validate_outbound_http_url(base_url)?;
        let http = Client::builder()
            .timeout(Duration::from_secs(15))
            .redirect(Policy::none())
            .build()
            .map_err(|e| DomainError::Conflict {
                code: "GHTK_HTTP_CLIENT_ERROR",
                message: format!("Failed to build GHTK HTTP client: {e}"),
            })?;
        Ok(Self {
            base_url: validated_url,
            token: token.trim().to_string(),
            http,
        })
    }

    pub async fn create_order(
        &self,
        req: &CarrierCreateShipmentRequest,
        pick_name: &str,
        pick_address: &str,
        pick_province: &str,
        pick_district: &str,
        pick_tel: &str,
    ) -> Result<CarrierCreateShipmentOutcome, DomainError> {
        let url = format!("{}/services/shipment/order", self.base_url);
        let payload = serde_json::json!({
            "products": [{
                "name": format!("Order {}", req.order_number),
                "weight": f64::from(req.weight_grams.max(100)) / 1000.0,
                "quantity": 1
            }],
            "order": {
                "id": req.order_number,
                "pick_name": pick_name,
                "pick_address": pick_address,
                "pick_province": pick_province,
                "pick_district": pick_district,
                "pick_tel": pick_tel,
                "name": req.recipient_name,
                "address": req.recipient_address,
                "province": req.to_province_name,
                "district": req.to_ward_code,
                "tel": req.recipient_phone,
                "pick_money": req.cod_amount_vnd,
                "value": req.insurance_value_vnd,
                "note": req.note,
            }
        });
        let resp = self
            .http
            .post(&url)
            .header("Token", &self.token)
            .json(&payload)
            .send()
            .await
            .map_err(|e| DomainError::Conflict {
                code: "GHTK_CREATE_REQUEST_FAILED",
                message: format!("GHTK create order failed: {e}"),
            })?;
        if !resp.status().is_success() {
            return Err(DomainError::Conflict {
                code: "GHTK_CREATE_HTTP_STATUS",
                message: format!("GHTK create order returned HTTP {}", resp.status().as_u16()),
            });
        }
        let body: serde_json::Value = resp.json().await.map_err(|e| DomainError::Conflict {
            code: "GHTK_CREATE_DECODE_ERROR",
            message: format!("GHTK create decode error: {e}"),
        })?;
        let ord = body.get("order").unwrap_or(&body);
        let label = ord
            .get("label")
            .and_then(serde_json::Value::as_str)
            .ok_or_else(|| DomainError::Conflict {
                code: "GHTK_MISSING_LABEL",
                message: "GHTK response missing order.label".to_string(),
            })?
            .to_string();
        let fee = ord
            .get("fee")
            .and_then(serde_json::Value::as_i64)
            .unwrap_or(0);
        Ok(CarrierCreateShipmentOutcome {
            carrier_code: "ghtk".to_string(),
            external_order_code: label,
            shipping_fee_vnd: fee,
            label_url: None,
            raw: body,
        })
    }
}

// =============================================================================
// 4. POSTGRESQL CARRIER CONFIG & SHIPMENT REPOSITORY
// =============================================================================

const ALLOWED_CARRIERS: &[&str] = &[
    "ghn",
    "ghtk",
    "viettel_post",
    "jt_express",
    "ahamove",
    "ninja_van",
    "lalamove",
];

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CarrierConfigView {
    pub store_id: StoreId,
    pub carrier_code: String,
    pub enabled: bool,
    pub sandbox: bool,
    pub api_base_url: String,
    pub shop_id: Option<String>,
    pub has_token: bool,
    pub token_hint: Option<String>,
    pub default_pickup: serde_json::Value,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CarrierShipmentView {
    pub id: Uuid,
    pub store_id: StoreId,
    pub order_id: OrderId,
    pub carrier_code: String,
    pub external_order_code: String,
    pub service_name: String,
    pub cod_amount_minor: i64,
    pub shipping_fee_minor: i64,
    pub carrier_status: String,
    pub label_url: Option<String>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

pub struct PgCarrierRepository;

impl PgCarrierRepository {
    pub fn validate_carrier_code(raw: &str) -> Result<String, DomainError> {
        let code = raw.trim().to_ascii_lowercase();
        if !ALLOWED_CARRIERS.contains(&code.as_str()) {
            return Err(DomainError::Validation {
                code: "UNSUPPORTED_CARRIER_CODE",
                message: format!("Unsupported carrier_code '{code}'"),
            });
        }
        Ok(code)
    }

    pub async fn list_configs(
        pool: &PgPool,
        scope: StoreScopeGuard,
    ) -> Result<Vec<CarrierConfigView>, DomainError> {
        let store_uuid = scope.store_id().as_uuid();
        type Row = (
            String,
            bool,
            bool,
            String,
            Option<String>,
            bool,
            Option<String>,
            serde_json::Value,
            DateTime<Utc>,
        );
        let rows: Vec<Row> = sqlx::query_as(
            r#"
            SELECT carrier_code, enabled, sandbox, api_base_url, shop_id,
                   (api_token_ciphertext IS NOT NULL), token_hint, default_pickup_json, updated_at
              FROM shipping_carrier_configs
             WHERE store_id = $1
             ORDER BY carrier_code ASC
            "#,
        )
        .bind(store_uuid)
        .fetch_all(pool)
        .await?;

        Ok(rows
            .into_iter()
            .map(|r| CarrierConfigView {
                store_id: scope.store_id(),
                carrier_code: r.0,
                enabled: r.1,
                sandbox: r.2,
                api_base_url: r.3,
                shop_id: r.4,
                has_token: r.5,
                token_hint: r.6,
                default_pickup: r.7,
                updated_at: r.8,
            })
            .collect())
    }

    #[allow(clippy::too_many_arguments)]
    pub async fn upsert_config(
        pool: &PgPool,
        scope: StoreScopeGuard,
        actor_id: UserId,
        request_id: RequestId,
        carrier_code: &str,
        enabled: bool,
        sandbox: bool,
        api_base_url: &str,
        shop_id: Option<&str>,
        token_ciphertext: Option<&[u8]>,
        token_hint: Option<&str>,
        default_pickup: &serde_json::Value,
    ) -> Result<CarrierConfigView, DomainError> {
        let code = Self::validate_carrier_code(carrier_code)?;
        let url = api_base_url.trim();
        if !url.starts_with("https://") && !url.starts_with("http://") {
            return Err(DomainError::Validation {
                code: "INVALID_CARRIER_API_URL",
                message: "Carrier api_base_url must start with https:// or http://".to_string(),
            });
        }
        let store_uuid = scope.store_id().as_uuid();
        let mut tx = pool.begin().await?;
        let (has_token, ret_hint, updated_at): (bool, Option<String>, DateTime<Utc>) =
            sqlx::query_as(
                r#"
                INSERT INTO shipping_carrier_configs (
                    id, store_id, carrier_code, enabled, sandbox, api_base_url, shop_id,
                    api_token_ciphertext, token_hint, default_pickup_json, updated_by, updated_at
                ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, now())
                ON CONFLICT (store_id, carrier_code) DO UPDATE SET
                    enabled = EXCLUDED.enabled,
                    sandbox = EXCLUDED.sandbox,
                    api_base_url = EXCLUDED.api_base_url,
                    shop_id = EXCLUDED.shop_id,
                    api_token_ciphertext = COALESCE(EXCLUDED.api_token_ciphertext, shipping_carrier_configs.api_token_ciphertext),
                    token_hint = COALESCE(EXCLUDED.token_hint, shipping_carrier_configs.token_hint),
                    default_pickup_json = EXCLUDED.default_pickup_json,
                    updated_by = EXCLUDED.updated_by,
                    updated_at = now()
                RETURNING (api_token_ciphertext IS NOT NULL), token_hint, updated_at
                "#,
            )
            .bind(Uuid::new_v4())
            .bind(store_uuid)
            .bind(&code)
            .bind(enabled)
            .bind(sandbox)
            .bind(url)
            .bind(shop_id)
            .bind(token_ciphertext)
            .bind(token_hint)
            .bind(default_pickup)
            .bind(actor_id.as_uuid())
            .fetch_one(&mut *tx)
            .await?;

        PgAuditRepository::record_in_tx(
            &mut tx,
            &NewAuditEvent {
                store_id: Some(scope.store_id()),
                actor_type: AuditActorType::Staff,
                actor_id: actor_id.as_uuid().to_string(),
                action: "shipping.carrier_config.updated".to_string(),
                target_type: "shipping_carrier_config".to_string(),
                target_id: code.clone(),
                request_id,
                ip_hash: None,
                metadata: serde_json::json!({ "carrier_code": code, "enabled": enabled, "sandbox": sandbox }),
            },
        )
        .await?;
        tx.commit().await?;

        Ok(CarrierConfigView {
            store_id: scope.store_id(),
            carrier_code: code,
            enabled,
            sandbox,
            api_base_url: url.to_string(),
            shop_id: shop_id.map(String::from),
            has_token,
            token_hint: ret_hint,
            default_pickup: default_pickup.clone(),
            updated_at,
        })
    }

    pub async fn get_config_secret(
        pool: &PgPool,
        scope: StoreScopeGuard,
        carrier_code: &str,
    ) -> Result<Option<(String, Option<String>, Option<Vec<u8>>, serde_json::Value)>, DomainError>
    {
        let code = Self::validate_carrier_code(carrier_code)?;
        let row = sqlx::query_as(
            "SELECT api_base_url, shop_id, api_token_ciphertext, default_pickup_json FROM shipping_carrier_configs WHERE store_id = $1 AND carrier_code = $2 AND enabled = true",
        )
        .bind(scope.store_id().as_uuid())
        .bind(&code)
        .fetch_optional(pool)
        .await?;
        Ok(row)
    }

    #[allow(clippy::too_many_arguments)]
    pub async fn record_shipment(
        pool: &PgPool,
        scope: StoreScopeGuard,
        order_id: OrderId,
        carrier_code: &str,
        external_order_code: &str,
        service_name: &str,
        cod_amount_minor: i64,
        shipping_fee_minor: i64,
        label_url: Option<&str>,
        raw_response: &serde_json::Value,
    ) -> Result<CarrierShipmentView, DomainError> {
        let store_uuid = scope.store_id().as_uuid();
        let sid = Uuid::new_v4();
        let (created_at, updated_at): (DateTime<Utc>, DateTime<Utc>) = sqlx::query_as(
            r#"
            INSERT INTO shipping_carrier_shipments (
                id, store_id, order_id, carrier_code, external_order_code, service_name,
                cod_amount_minor, shipping_fee_minor, carrier_status, label_url, raw_response_json
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'ready_to_pick', $9, $10)
            RETURNING created_at, updated_at
            "#,
        )
        .bind(sid)
        .bind(store_uuid)
        .bind(order_id.as_uuid())
        .bind(carrier_code)
        .bind(external_order_code)
        .bind(service_name)
        .bind(cod_amount_minor)
        .bind(shipping_fee_minor)
        .bind(label_url)
        .bind(raw_response)
        .fetch_one(pool)
        .await?;

        Ok(CarrierShipmentView {
            id: sid,
            store_id: scope.store_id(),
            order_id,
            carrier_code: carrier_code.to_string(),
            external_order_code: external_order_code.to_string(),
            service_name: service_name.to_string(),
            cod_amount_minor,
            shipping_fee_minor,
            carrier_status: "ready_to_pick".to_string(),
            label_url: label_url.map(String::from),
            created_at,
            updated_at,
        })
    }

    pub async fn update_shipment_status_from_webhook(
        pool: &PgPool,
        store_id: StoreId,
        carrier_code: &str,
        external_order_code: &str,
        carrier_status: &str,
    ) -> Result<Option<OrderId>, DomainError> {
        let store_uuid = store_id.as_uuid();
        let row: Option<(Uuid,)> = sqlx::query_as(
            r#"
            UPDATE shipping_carrier_shipments
               SET carrier_status = $1, updated_at = now()
             WHERE store_id = $2 AND carrier_code = $3 AND external_order_code = $4
            RETURNING order_id
            "#,
        )
        .bind(carrier_status.trim())
        .bind(store_uuid)
        .bind(carrier_code.trim().to_ascii_lowercase())
        .bind(external_order_code.trim())
        .fetch_optional(pool)
        .await?;

        if let Some((oid,)) = row {
            if carrier_status.eq_ignore_ascii_case("delivered") {
                sqlx::query(
                    "UPDATE orders SET fulfillment_status = 'fulfilled', updated_at = now() WHERE store_id = $1 AND id = $2",
                )
                .bind(store_uuid)
                .bind(oid)
                .execute(pool)
                .await?;
            }
            return Ok(Some(OrderId::from_uuid(oid)));
        }
        Ok(None)
    }
}

// =============================================================================
// 5. LIVE VIETTEL POST HTTP CLIENT & PRINT-READY SHIPPING LABELS (A5 / A6 / K80)
// =============================================================================

pub struct ViettelPostHttpClient {
    base_url: String,
    token: String,
    http: Client,
}

impl ViettelPostHttpClient {
    pub fn new(base_url: &str, token: &str) -> Result<Self, DomainError> {
        let validated_url = ferqora_foundation::validate_outbound_http_url(base_url)?;
        let http = Client::builder()
            .timeout(Duration::from_secs(15))
            .redirect(Policy::none())
            .build()
            .map_err(|e| DomainError::Conflict {
                code: "VTP_HTTP_INIT_FAILED",
                message: format!("Failed to initialize Viettel Post HTTP client: {e}"),
            })?;
        Ok(Self {
            base_url: validated_url,
            token: token.trim().to_string(),
            http,
        })
    }

    pub async fn calculate_fee(
        &self,
        req: &CarrierFeeQuoteRequest,
    ) -> Result<CarrierFeeQuoteResponse, DomainError> {
        let url = format!("{}/v2/order/getPrice", self.base_url);
        let resp = self
            .http
            .post(&url)
            .header("Token", &self.token)
            .json(&serde_json::json!({
                "PRODUCT_WEIGHT": req.weight_grams.max(100),
                "PRODUCT_PRICE": req.insurance_value_vnd.max(0),
                "MONEY_COLLECTION": req.insurance_value_vnd.max(0),
                "ORDER_SERVICE": "VCN",
                "SENDER_PROVINCE": req.from_district_id,
                "RECEIVER_PROVINCE": req.to_district_id,
                "PRODUCT_TYPE": "HH",
                "NATIONAL_TYPE": 1
            }))
            .send()
            .await
            .map_err(|e| DomainError::Conflict {
                code: "VTP_FEE_HTTP_ERROR",
                message: format!("Viettel Post fee quote request failed: {e}"),
            })?;
        let json: serde_json::Value = resp.json().await.map_err(|e| DomainError::Conflict {
            code: "VTP_INVALID_JSON",
            message: format!("Invalid Viettel Post fee response JSON: {e}"),
        })?;
        let data = json.get("data").unwrap_or(&json);
        let total = data
            .get("MONEY_TOTAL")
            .and_then(serde_json::Value::as_i64)
            .unwrap_or(0);
        let service_fee = data
            .get("MONEY_FEE")
            .and_then(serde_json::Value::as_i64)
            .unwrap_or(total);
        let vas = data
            .get("MONEY_VAS")
            .and_then(serde_json::Value::as_i64)
            .unwrap_or(0);
        Ok(CarrierFeeQuoteResponse {
            carrier_code: "viettel_post".to_string(),
            total_fee_vnd: total,
            service_fee_vnd: service_fee,
            insurance_fee_vnd: vas,
            raw: json,
        })
    }

    pub async fn create_order(
        &self,
        req: &CarrierCreateShipmentRequest,
    ) -> Result<CarrierCreateShipmentOutcome, DomainError> {
        let url = format!("{}/v2/order/createOrder", self.base_url);
        let resp = self
            .http
            .post(&url)
            .header("Token", &self.token)
            .json(&serde_json::json!({
                "ORDER_NUMBER": req.order_number,
                "RECEIVER_FULLNAME": req.recipient_name,
                "RECEIVER_PHONE": req.recipient_phone,
                "RECEIVER_ADDRESS": req.recipient_address,
                "PRODUCT_WEIGHT": req.weight_grams.max(100),
                "PRODUCT_PRICE": req.insurance_value_vnd.max(0),
                "MONEY_COLLECTION": req.cod_amount_vnd.max(0),
                "ORDER_PAYMENT": if req.cod_amount_vnd > 0 { 3 } else { 1 },
                "ORDER_SERVICE": "VCN",
                "ORDER_NOTE": req.note
            }))
            .send()
            .await
            .map_err(|e| DomainError::Conflict {
                code: "VTP_CREATE_HTTP_ERROR",
                message: format!("Viettel Post create order failed: {e}"),
            })?;
        let json: serde_json::Value = resp.json().await.map_err(|e| DomainError::Conflict {
            code: "VTP_INVALID_JSON",
            message: format!("Invalid Viettel Post createOrder response: {e}"),
        })?;
        let data = json.get("data").unwrap_or(&json);
        let code = data
            .get("ORDER_NUMBER")
            .and_then(serde_json::Value::as_str)
            .unwrap_or("")
            .to_string();
        let fee = data
            .get("MONEY_TOTAL")
            .and_then(serde_json::Value::as_i64)
            .unwrap_or(0);
        if code.is_empty() {
            return Err(DomainError::Conflict {
                code: "VTP_ORDER_CREATE_REJECTED",
                message: format!("Viettel Post did not return ORDER_NUMBER: {json}"),
            });
        }
        Ok(CarrierCreateShipmentOutcome {
            carrier_code: "viettel_post".to_string(),
            external_order_code: code,
            shipping_fee_vnd: fee,
            label_url: None,
            raw: json,
        })
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct ShippingLabelData {
    pub store_name: String,
    pub carrier_code: String,
    pub tracking_code: String,
    pub order_number: String,
    pub recipient_name: String,
    pub recipient_phone: String,
    pub recipient_address: String,
    pub cod_amount_vnd: i64,
    pub shipping_fee_vnd: i64,
    pub items_summary: Vec<String>,
    pub note: String,
}

fn escape_html(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&#39;")
}

fn format_vnd_dots(amount: i64) -> String {
    let neg = amount < 0;
    let digits = amount.unsigned_abs().to_string();
    let mut out = String::new();
    for (idx, ch) in digits.chars().rev().enumerate() {
        if idx > 0 && idx % 3 == 0 {
            out.push('.');
        }
        out.push(ch);
    }
    let formatted: String = out.chars().rev().collect();
    if neg {
        format!("-{formatted}đ")
    } else {
        format!("{formatted}đ")
    }
}

/// ISO/IEC 15417 Code 128 module-width patterns (values 0..=106, Stop code 106 has 7 elements).
const CODE128_PATTERNS: [&str; 107] = [
    "212222", "222122", "222221", "121223", "121322", "131222", "122213", "122312", "132212",
    "221213", "221312", "231212", "112232", "122132", "122231", "113222", "123122", "123221",
    "223211", "221132", "221231", "213212", "223112", "312131", "311222", "321122", "321221",
    "312212", "322112", "322211", "212123", "212321", "232121", "111323", "131123", "131321",
    "112313", "132113", "132311", "211313", "231113", "231311", "112133", "112331", "132131",
    "113123", "113321", "133121", "313121", "211331", "231131", "213113", "213311", "213131",
    "311123", "311321", "331121", "312113", "312311", "332111", "314111", "221411", "431111",
    "111224", "111422", "121124", "121421", "141122", "141221", "112214", "112412", "122114",
    "122411", "142112", "142211", "241211", "221114", "413111", "241112", "134111", "111242",
    "121142", "121241", "114212", "124112", "124211", "411212", "421112", "421211", "212141",
    "214121", "412121", "111143", "111341", "131141", "114113", "114311", "411113", "411311",
    "113141", "114131", "311141", "411131", "211412", "211214", "211232", "2331112",
];

/// Renders a standards-compliant ISO/IEC 15417 **Code 128B** scannable SVG barcode
/// with Start Code B (104), weighted modulo-103 checksum, Stop Code (106), and 10-module quiet zones.
pub fn render_code128b_barcode_svg(code: &str) -> String {
    let mut values: Vec<usize> = Vec::with_capacity(code.len() + 3);
    const START_B: usize = 104;
    const STOP: usize = 106;
    values.push(START_B);

    let mut checksum: usize = START_B;
    let mut pos: usize = 1;
    for byte in code.bytes() {
        // Code 128B encodes printable ASCII 0x20..=0x7E
        if (0x20..=0x7E).contains(&byte) {
            let val = usize::from(byte - 0x20);
            values.push(val);
            checksum = checksum.wrapping_add(val.wrapping_mul(pos));
            pos += 1;
        }
    }
    values.push(checksum % 103);
    values.push(STOP);

    let quiet_zone = 10_u32;
    let module_w = 2_u32;
    let mut x = quiet_zone * module_w;
    let mut bars = String::new();

    for sym in values {
        let pattern = CODE128_PATTERNS[sym];
        for (idx, digit_byte) in pattern.bytes().enumerate() {
            let w = u32::from(digit_byte - b'0') * module_w;
            if idx % 2 == 0 {
                bars.push_str(&format!(
                    "<rect x=\"{x}\" y=\"2\" width=\"{w}\" height=\"40\" fill=\"#000\"/>"
                ));
            }
            x += w;
        }
    }
    let width = x + quiet_zone * module_w;
    let safe_label = escape_html(code);
    format!(
        "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 {width} 44\" width=\"100%\" height=\"44\" role=\"img\" aria-label=\"Code 128B Barcode {safe_label}\">{bars}</svg>"
    )
}

fn render_deterministic_barcode_svg(code: &str) -> String {
    render_code128b_barcode_svg(code)
}

/// Renders a print-ready HTML shipping label for thermal (`k80`) or sheet (`a5`, `a6`) printers.
pub fn render_shipping_label_html(
    format: &str,
    data: &ShippingLabelData,
) -> Result<String, DomainError> {
    let (page_w, font_px) = match format.trim().to_ascii_lowercase().as_str() {
        "a5" => ("148mm", "13px"),
        "a6" => ("105mm", "11px"),
        "k80" => ("80mm", "10px"),
        other => {
            return Err(DomainError::Validation {
                code: "INVALID_LABEL_FORMAT",
                message: format!("Unsupported label format '{other}'; allowed: a5, a6, k80"),
            });
        }
    };
    let barcode = render_deterministic_barcode_svg(&data.tracking_code);
    let items_html: String = data
        .items_summary
        .iter()
        .map(|i| format!("<li>{}</li>", escape_html(i)))
        .collect();
    Ok(format!(
        r#"<!DOCTYPE html>
<html lang="vi">
<head>
<meta charset="utf-8"/>
<title>Shipping Label {tracking}</title>
<style>
  @page {{ size: {page_w} auto; margin: 4mm; }}
  body {{ font-family: -apple-system, BlinkMacSystemFont, sans-serif; width: {page_w}; margin: 0 auto; font-size: {font_px}; color: #111; }}
  .box {{ border: 1.5px solid #111; padding: 8px; }}
  .hdr {{ display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid #111; padding-bottom: 6px; margin-bottom: 6px; }}
  .carrier {{ font-weight: 800; font-size: 1.2em; text-transform: uppercase; }}
  .cod {{ border: 1.5px dashed #111; padding: 6px; margin: 6px 0; text-align: center; font-weight: 700; font-size: 1.15em; }}
  ul {{ margin: 4px 0; padding-left: 16px; }}
</style>
</head>
<body>
  <div class="box">
    <div class="hdr">
      <div><strong>{store}</strong><br/>Đơn / Order: {order_num}</div>
      <div class="carrier">{carrier}</div>
    </div>
    <div>{barcode}</div>
    <div style="text-align:center;font-family:monospace;font-weight:700;margin-bottom:6px;">{tracking}</div>
    <div style="border-top:1px solid #ccc;padding-top:6px;">
      <strong>Người nhận / Recipient:</strong> {r_name} ({r_phone})<br/>
      <strong>Địa chỉ / Address:</strong> {r_addr}
    </div>
    <div class="cod">
      TIỀN THU HỘ / COD: {cod}<br/>
      <span style="font-size:0.8em;font-weight:400;">Phí VC / Shipping fee: {ship_fee}</span>
    </div>
    <div><strong>Nội dung hàng / Items:</strong><ul>{items}</ul></div>
    <div style="font-size:0.85em;color:#444;border-top:1px solid #ccc;padding-top:4px;">Ghi chú / Note: {note}</div>
  </div>
</body>
</html>"#,
        page_w = page_w,
        font_px = font_px,
        store = escape_html(&data.store_name),
        order_num = escape_html(&data.order_number),
        carrier = escape_html(&data.carrier_code),
        barcode = barcode,
        tracking = escape_html(&data.tracking_code),
        r_name = escape_html(&data.recipient_name),
        r_phone = escape_html(&data.recipient_phone),
        r_addr = escape_html(&data.recipient_address),
        cod = format_vnd_dots(data.cod_amount_vnd),
        ship_fee = format_vnd_dots(data.shipping_fee_vnd),
        items = items_html,
        note = escape_html(&data.note),
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    #[tokio::test]
    async fn ghn_and_ghtk_http_clients_execute_live_roundtrips() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();

        let server = tokio::spawn(async move {
            for _ in 0..3 {
                let (mut stream, _) = listener.accept().await.unwrap();
                let mut buf = vec![0_u8; 4096];
                let n = stream.read(&mut buf).await.unwrap();
                let req = String::from_utf8_lossy(&buf[..n]);
                let json = if req.contains("/shipping-order/fee") {
                    r#"{"code":200,"data":{"total":32000,"service_fee":30000,"insurance_fee":2000}}"#
                } else if req.contains("/shipping-order/create") {
                    r#"{"code":200,"data":{"order_code":"GHN-VN-8899","total_fee":32000}}"#
                } else {
                    r#"{"success":true,"order":{"label":"S123456.BO.1234","fee":28000}}"#
                };
                let resp = format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                    json.len(),
                    json
                );
                stream.write_all(resp.as_bytes()).await.unwrap();
            }
        });

        let ghn = GhnHttpClient::new(&format!("http://{addr}"), "ghn_tok", "12345").unwrap();
        let fee = ghn
            .calculate_fee(&CarrierFeeQuoteRequest {
                from_district_id: 1442,
                to_district_id: 1454,
                to_ward_code: "21211".to_string(),
                weight_grams: 500,
                insurance_value_vnd: 350_000,
                from_province: None,
                to_province: None,
            })
            .await
            .unwrap();
        assert_eq!(fee.total_fee_vnd, 32_000);

        let ship = ghn
            .create_order(&CarrierCreateShipmentRequest {
                order_number: "ORD-VN-01".to_string(),
                recipient_name: "Nguyen Van A".to_string(),
                recipient_phone: "0901234567".to_string(),
                recipient_address: "123 Le Loi, Q1".to_string(),
                to_ward_code: "21211".to_string(),
                to_district_id: 1454,
                to_province_name: "TP. Hồ Chí Minh".to_string(),
                weight_grams: 500,
                cod_amount_vnd: 350_000,
                insurance_value_vnd: 350_000,
                note: "Goi truoc khi giao".to_string(),
            })
            .await
            .unwrap();
        assert_eq!(ship.external_order_code, "GHN-VN-8899");

        let ghtk = GhtkHttpClient::new(&format!("http://{addr}"), "ghtk_tok").unwrap();
        let ghtk_ship = ghtk
            .create_order(
                &CarrierCreateShipmentRequest {
                    order_number: "ORD-VN-02".to_string(),
                    recipient_name: "Tran Thi B".to_string(),
                    recipient_phone: "0912345678".to_string(),
                    recipient_address: "45 Nguyen Hue".to_string(),
                    to_ward_code: "Quan 1".to_string(),
                    to_district_id: 1442,
                    to_province_name: "TP. Hồ Chí Minh".to_string(),
                    weight_grams: 400,
                    cod_amount_vnd: 200_000,
                    insurance_value_vnd: 200_000,
                    note: "".to_string(),
                },
                "Shop Ferqora",
                "10 Hai Ba Trung",
                "TP. Hồ Chí Minh",
                "Quận 1",
                "0988888888",
            )
            .await
            .unwrap();
        assert_eq!(ghtk_ship.external_order_code, "S123456.BO.1234");
        assert_eq!(ghtk_ship.shipping_fee_vnd, 28_000);

        server.await.unwrap();
    }

    #[tokio::test]
    async fn viettel_post_live_http_and_shipping_label_render() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();

        let server = tokio::spawn(async move {
            for _ in 0..2 {
                let (mut stream, _) = listener.accept().await.unwrap();
                let mut buf = vec![0_u8; 4096];
                let n = stream.read(&mut buf).await.unwrap();
                let req = String::from_utf8_lossy(&buf[..n]);
                let json = if req.contains("/getPrice") {
                    r#"{"status":200,"error":false,"data":{"MONEY_TOTAL":29500,"MONEY_FEE":27500,"MONEY_VAS":2000}}"#
                } else {
                    r#"{"status":200,"error":false,"data":{"ORDER_NUMBER":"VTP99887766","MONEY_TOTAL":29500}}"#
                };
                let resp = format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                    json.len(),
                    json
                );
                stream.write_all(resp.as_bytes()).await.unwrap();
            }
        });

        let vtp = ViettelPostHttpClient::new(&format!("http://{addr}"), "vtp_token_live").unwrap();
        let fee = vtp
            .calculate_fee(&CarrierFeeQuoteRequest {
                from_district_id: 1,
                to_district_id: 2,
                to_ward_code: "W01".to_string(),
                weight_grams: 600,
                insurance_value_vnd: 450_000,
                from_province: Some("HCM".to_string()),
                to_province: Some("HN".to_string()),
            })
            .await
            .unwrap();
        assert_eq!(fee.total_fee_vnd, 29_500);

        let created = vtp
            .create_order(&CarrierCreateShipmentRequest {
                order_number: "ORD-VTP-01".to_string(),
                recipient_name: "Le Van C".to_string(),
                recipient_phone: "0909123456".to_string(),
                recipient_address: "88 Tran Hung Dao".to_string(),
                to_ward_code: "W01".to_string(),
                to_district_id: 2,
                to_province_name: "Hà Nội".to_string(),
                weight_grams: 600,
                cod_amount_vnd: 450_000,
                insurance_value_vnd: 450_000,
                note: "Cho xem hang".to_string(),
            })
            .await
            .unwrap();
        assert_eq!(created.external_order_code, "VTP99887766");
        assert_eq!(created.shipping_fee_vnd, 29_500);

        let k80 = render_shipping_label_html(
            "k80",
            &ShippingLabelData {
                store_name: "FERQORA Flagship".to_string(),
                carrier_code: "viettel_post".to_string(),
                tracking_code: "VTP99887766".to_string(),
                order_number: "ORD-VTP-01".to_string(),
                recipient_name: "Le Van C".to_string(),
                recipient_phone: "0909123456".to_string(),
                recipient_address: "88 Tran Hung Dao, Hà Nội".to_string(),
                cod_amount_vnd: 450_000,
                shipping_fee_vnd: 29_500,
                items_summary: vec!["2x Cà phê Rang Xay (CF-01)".to_string()],
                note: "Cho xem hang".to_string(),
            },
        )
        .unwrap();
        assert!(k80.contains("80mm"));
        assert!(k80.contains("VTP99887766"));
        assert!(k80.contains("<svg"));
        assert!(k80.contains("450.000"));
        assert!(k80.contains("Code 128B Barcode VTP99887766"));

        server.await.unwrap();
    }

    #[test]
    fn code128b_barcode_svg_encodes_valid_iso15417_modules() {
        let svg = render_code128b_barcode_svg("FQ-2026-0001");
        // Expected total width: quiet(10) + StartB(11) + 12*11 + checksum(11) + Stop(13) + quiet(10) = 187 modules * 2px = 374px
        assert!(svg.contains("viewBox=\"0 0 374 44\""));
        assert!(svg.contains("Code 128B Barcode FQ-2026-0001"));
        // Start B (104 = "211214") begins at x=20 with 4px bar, 2px space, 2px bar
        assert!(svg.contains("<rect x=\"20\" y=\"2\" width=\"4\" height=\"40\" fill=\"#000\"/>"));
        assert!(svg.contains("<rect x=\"26\" y=\"2\" width=\"2\" height=\"40\" fill=\"#000\"/>"));
    }
}
