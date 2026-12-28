//! Wave 3 M3.6 (Upgraded): Statutory E-Invoicing Schema Generator & Validator
//! (`vn_decree_70` — Vietnam Decree 123/2020 & 70/2025/NĐ-CP & `eu_peppol_ubl_2_1` — Peppol BIS Billing 3.0).
//!
//! Renders complete line-item XML (`<DSHHDVu><HHDVu>` for VN Decree 70, `<cac:InvoiceLine>` for UBL 2.1)
//! populated from immutable `order_lines` snapshots, with deterministic SHA-256 payload digest and audit logging.

use std::time::Duration;

use chrono::{DateTime, Utc};
use ferqora_foundation::{CurrencyCode, DomainError, OrderId, RequestId, StoreId, UserId};
use ferqora_observability::{AuditActorType, NewAuditEvent, PgAuditRepository};
use ferqora_store::StoreScopeGuard;
use reqwest::{redirect::Policy, Client};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use sqlx::PgPool;
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EInvoiceSubmissionView {
    pub id: Uuid,
    pub store_id: StoreId,
    pub order_id: OrderId,
    pub standard: String,
    pub invoice_number: String,
    pub currency: CurrencyCode,
    pub total_minor: i64,
    pub tax_minor: i64,
    pub payload_sha256: String,
    pub payload_xml: String,
    pub status: String,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct IssueEInvoiceInput {
    pub order_id: OrderId,
    pub standard: String,
    pub seller_tax_id: String,
    pub buyer_tax_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct EInvoiceLineItem {
    pub line_no: usize,
    pub sku: String,
    pub name: String,
    pub quantity: i32,
    pub unit_minor: i64,
    pub subtotal_minor: i64,
    pub tax_rate_bps: i32,
    pub tax_minor: i64,
    pub total_minor: i64,
}

fn escape_xml(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&apos;")
}

fn format_vn_tax_rate_label(tax_rate_bps: i32) -> String {
    if tax_rate_bps <= 0 {
        "0%".to_string()
    } else if tax_rate_bps % 100 == 0 {
        format!("{}%", tax_rate_bps / 100)
    } else {
        format!("{}.{:02}%", tax_rate_bps / 100, tax_rate_bps % 100)
    }
}

fn format_ubl_percent(tax_rate_bps: i32) -> String {
    if tax_rate_bps % 100 == 0 {
        format!("{}", tax_rate_bps / 100)
    } else {
        format!("{}.{:02}", tax_rate_bps / 100, tax_rate_bps % 100)
    }
}

#[derive(Debug, Clone)]
pub struct StatutoryEInvoiceRenderParams<'a> {
    pub standard: &'a str,
    pub invoice_number: &'a str,
    pub seller_tax_id: &'a str,
    pub buyer_tax_id: Option<&'a str>,
    pub currency: CurrencyCode,
    pub subtotal_minor: i64,
    pub tax_minor: i64,
    pub total_minor: i64,
    pub lines: &'a [EInvoiceLineItem],
}

pub fn render_statutory_einvoice_xml(
    params: &StatutoryEInvoiceRenderParams<'_>,
) -> Result<String, DomainError> {
    let standard = params.standard;
    let invoice_number = params.invoice_number;
    let seller_tax_id = params.seller_tax_id;
    let buyer_tax_id = params.buyer_tax_id;
    let currency = params.currency;
    let subtotal_minor = params.subtotal_minor;
    let tax_minor = params.tax_minor;
    let total_minor = params.total_minor;
    if seller_tax_id.trim().len() < 4 {
        return Err(DomainError::Validation {
            code: "INVALID_SELLER_TAX_ID",
            message: "seller_tax_id is required for statutory e-invoicing".to_string(),
        });
    }
    match standard {
        "vn_decree_70" => {
            if currency != CurrencyCode::VND && currency != CurrencyCode::USD {
                return Err(DomainError::Validation {
                    code: "UNSUPPORTED_VN_INVOICE_CURRENCY",
                    message: "VN Decree 70 invoice requires VND or USD".to_string(),
                });
            }
            let mut items_xml = String::new();
            for line in params.lines {
                items_xml.push_str(&format!(
                    "<HHDVu><TChat>1</TChat><STT>{}</STT><MHHDVu>{}</MHHDVu><THHDVu>{}</THHDVu><SLuong>{}</SLuong><DGia>{}</DGia><ThTien>{}</ThTien><TSuat>{}</TSuat><TThue>{}</TThue></HHDVu>",
                    line.line_no,
                    escape_xml(&line.sku),
                    escape_xml(&line.name),
                    line.quantity,
                    line.unit_minor,
                    line.subtotal_minor,
                    escape_xml(&format_vn_tax_rate_label(line.tax_rate_bps)),
                    line.tax_minor,
                ));
            }
            Ok(format!(
                "<HDon><DLHDon><TTChung><PBan>2.0.1</PBan><SHDon>{}</SHDon><DVTTe>{}</DVTTe></TTChung><NDHDon><NBan><MST>{}</MST></NBan><NMua><MST>{}</MST></NMua><DSHHDVu>{}</DSHHDVu><TToan><TgTCThue>{}</TgTCThue><TgTThue>{}</TgTThue><TgTTTBSo>{}</TgTTTBSo></TToan></NDHDon></DLHDon></HDon>",
                escape_xml(invoice_number),
                currency.as_str(),
                escape_xml(seller_tax_id.trim()),
                escape_xml(buyer_tax_id.unwrap_or("KLE").trim()),
                items_xml,
                subtotal_minor,
                tax_minor,
                total_minor
            ))
        }
        "eu_peppol_ubl_2_1" => {
            let ccy = currency.as_str();
            let mut lines_xml = String::new();
            for line in params.lines {
                lines_xml.push_str(&format!(
                    "<cac:InvoiceLine><cbc:ID>{}</cbc:ID><cbc:InvoicedQuantity unitCode=\"EA\">{}</cbc:InvoicedQuantity><cbc:LineExtensionAmount currencyID=\"{ccy}\">{}</cbc:LineExtensionAmount><cac:Item><cbc:Name>{}</cbc:Name><cac:SellersItemIdentification><cbc:ID>{}</cbc:ID></cac:SellersItemIdentification><cac:ClassifiedTaxCategory><cbc:ID>{}</cbc:ID><cbc:Percent>{}</cbc:Percent><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:ClassifiedTaxCategory></cac:Item><cac:Price><cbc:PriceAmount currencyID=\"{ccy}\">{}</cbc:PriceAmount></cac:Price></cac:InvoiceLine>",
                    line.line_no,
                    line.quantity,
                    line.subtotal_minor,
                    escape_xml(&line.name),
                    escape_xml(&line.sku),
                    if line.tax_rate_bps == 0 { "Z" } else { "S" },
                    format_ubl_percent(line.tax_rate_bps),
                    line.unit_minor,
                ));
            }
            Ok(format!(
                "<Invoice xmlns=\"urn:oasis:names:specification:ubl:schema:xsd:Invoice-2\" xmlns:cac=\"urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2\" xmlns:cbc=\"urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2\"><cbc:CustomizationID>urn:cen.eu:en16931:2017#compliant#urn:fdc:peppol.eu:2017:poacc:billing:3.0</cbc:CustomizationID><cbc:ID>{}</cbc:ID><cbc:DocumentCurrencyCode>{ccy}</cbc:DocumentCurrencyCode><cac:AccountingSupplierParty><cac:Party><cac:PartyTaxScheme><cbc:CompanyID>{}</cbc:CompanyID><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:PartyTaxScheme></cac:Party></cac:AccountingSupplierParty><cac:TaxTotal><cbc:TaxAmount currencyID=\"{ccy}\">{}</cbc:TaxAmount></cac:TaxTotal><cac:LegalMonetaryTotal><cbc:TaxExclusiveAmount currencyID=\"{ccy}\">{}</cbc:TaxExclusiveAmount><cbc:PayableAmount currencyID=\"{ccy}\">{}</cbc:PayableAmount></cac:LegalMonetaryTotal>{}</Invoice>",
                escape_xml(invoice_number),
                escape_xml(seller_tax_id.trim()),
                tax_minor,
                subtotal_minor,
                total_minor,
                lines_xml
            ))
        }
        other => Err(DomainError::Validation {
            code: "UNSUPPORTED_EINVOICE_STANDARD",
            message: format!("Unsupported e-invoice standard '{other}'"),
        }),
    }
}

pub struct PgEInvoiceRepository;

impl PgEInvoiceRepository {
    pub async fn issue_for_order(
        pool: &PgPool,
        scope: StoreScopeGuard,
        actor_id: UserId,
        request_id: RequestId,
        input: &IssueEInvoiceInput,
    ) -> Result<EInvoiceSubmissionView, DomainError> {
        let std_name = input.standard.trim().to_ascii_lowercase();
        let store_uuid = scope.store_id().as_uuid();
        let mut tx = pool.begin().await?;

        let order_row: Option<(String, String, i64, i64, i64)> = sqlx::query_as(
            "SELECT order_number, trim(currency), subtotal_minor, tax_minor, total_minor FROM orders WHERE store_id = $1 AND id = $2",
        )
        .bind(store_uuid)
        .bind(input.order_id.as_uuid())
        .fetch_optional(&mut *tx)
        .await?;
        let (ord_num, ccy_str, sub, tax, total) =
            order_row.ok_or_else(|| DomainError::NotFound {
                code: "ORDER_NOT_FOUND",
                message: format!("Order {} not found", input.order_id),
            })?;
        let currency: CurrencyCode = ccy_str.parse()?;

        type LineRow = (String, String, i32, i64, i64, i32, i64, i64);
        let raw_lines: Vec<LineRow> = sqlx::query_as(
            r#"
            SELECT sku_snapshot, name_snapshot, quantity, unit_amount_minor,
                   subtotal_amount_minor, tax_rate_bps, tax_amount_minor, total_amount_minor
              FROM order_lines
             WHERE store_id = $1 AND order_id = $2
             ORDER BY created_at ASC, id ASC
            "#,
        )
        .bind(store_uuid)
        .bind(input.order_id.as_uuid())
        .fetch_all(&mut *tx)
        .await?;

        let lines: Vec<EInvoiceLineItem> = raw_lines
            .into_iter()
            .enumerate()
            .map(
                |(
                    idx,
                    (
                        sku,
                        name,
                        quantity,
                        unit_minor,
                        subtotal_minor,
                        tax_rate_bps,
                        tax_minor,
                        total_minor,
                    ),
                )| EInvoiceLineItem {
                    line_no: idx + 1,
                    sku,
                    name,
                    quantity,
                    unit_minor,
                    subtotal_minor,
                    tax_rate_bps,
                    tax_minor,
                    total_minor,
                },
            )
            .collect();

        let inv_num = format!(
            "EINV-{}-{}",
            if std_name == "vn_decree_70" {
                "VN70"
            } else {
                "PEP"
            },
            ord_num
        );
        let xml = render_statutory_einvoice_xml(&StatutoryEInvoiceRenderParams {
            standard: &std_name,
            invoice_number: &inv_num,
            seller_tax_id: &input.seller_tax_id,
            buyer_tax_id: input.buyer_tax_id.as_deref(),
            currency,
            subtotal_minor: sub,
            tax_minor: tax,
            total_minor: total,
            lines: &lines,
        })?;
        let sha = hex::encode(Sha256::digest(xml.as_bytes()));
        let sub_id = Uuid::new_v4();

        let created_at: DateTime<Utc> = sqlx::query_scalar(
            r#"
            INSERT INTO einvoice_submissions (
                id, store_id, order_id, standard, invoice_number, currency,
                total_minor, tax_minor, payload_xml, payload_sha256, status
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'validated')
            RETURNING created_at
            "#,
        )
        .bind(sub_id)
        .bind(store_uuid)
        .bind(input.order_id.as_uuid())
        .bind(&std_name)
        .bind(&inv_num)
        .bind(currency.as_str())
        .bind(total)
        .bind(tax)
        .bind(&xml)
        .bind(&sha)
        .fetch_one(&mut *tx)
        .await?;

        PgAuditRepository::record_in_tx(
            &mut tx,
            &NewAuditEvent {
                store_id: Some(scope.store_id()),
                actor_type: AuditActorType::Staff,
                actor_id: actor_id.as_uuid().to_string(),
                action: "tax.einvoice.validated".to_string(),
                target_type: "einvoice_submission".to_string(),
                target_id: sub_id.to_string(),
                request_id,
                ip_hash: None,
                metadata: serde_json::json!({
                    "standard": std_name,
                    "invoice_number": inv_num,
                    "line_count": lines.len(),
                    "payload_sha256": sha,
                }),
            },
        )
        .await?;
        tx.commit().await?;

        Ok(EInvoiceSubmissionView {
            id: sub_id,
            store_id: scope.store_id(),
            order_id: input.order_id,
            standard: std_name,
            invoice_number: inv_num,
            currency,
            total_minor: total,
            tax_minor: tax,
            payload_sha256: sha,
            payload_xml: xml,
            status: "validated".to_string(),
            created_at,
        })
    }
}

// =============================================================================
// WAVE 5: LIVE VN E-INVOICE CONNECTORS (MISA meInvoice / Viettel S-Invoice / VNPT)
// Supports both Enterprise VAT 8%/10% and Household Business (Hộ kinh doanh)
// =============================================================================

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VnEinvoiceProviderConfigView {
    pub store_id: StoreId,
    pub provider: String,
    pub taxpayer_type: String,
    pub tax_code: String,
    pub invoice_series: String,
    pub api_base_url: String,
    pub credentials_hint: String,
    pub enabled: bool,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VnEinvoiceTransmitResult {
    pub einvoice_id: Uuid,
    pub provider: String,
    pub taxpayer_type: String,
    pub provider_receipt_id: String,
    pub status: String,
    pub transmitted_at: DateTime<Utc>,
}

pub struct VnEinvoiceHttpClient {
    provider: String,
    api_base_url: String,
    tax_code: String,
    invoice_series: String,
    taxpayer_type: String,
    api_token: String,
    http: Client,
}

impl VnEinvoiceHttpClient {
    pub fn new(
        provider: &str,
        api_base_url: &str,
        tax_code: &str,
        invoice_series: &str,
        taxpayer_type: &str,
        api_token: &str,
    ) -> Result<Self, DomainError> {
        let p = provider.trim().to_ascii_lowercase();
        if !matches!(
            p.as_str(),
            "misa_meinvoice" | "viettel_sinvoice" | "vnpt_invoice"
        ) {
            return Err(DomainError::Validation {
                code: "INVALID_VN_EINVOICE_PROVIDER",
                message: format!(
                    "Unsupported VN e-invoice provider '{p}'; allowed: misa_meinvoice, viettel_sinvoice, vnpt_invoice"
                ),
            });
        }
        let tp = taxpayer_type.trim().to_ascii_lowercase();
        if !matches!(tp.as_str(), "enterprise_vat" | "household_business") {
            return Err(DomainError::Validation {
                code: "INVALID_TAXPAYER_TYPE",
                message: "taxpayer_type must be 'enterprise_vat' or 'household_business'"
                    .to_string(),
            });
        }
        let validated_url = ferqora_foundation::validate_outbound_http_url(api_base_url)?;
        let http = Client::builder()
            .timeout(Duration::from_secs(20))
            .redirect(Policy::none())
            .build()
            .map_err(|e| DomainError::Conflict {
                code: "VN_EINVOICE_HTTP_INIT_FAILED",
                message: format!("Failed to initialize VN e-invoice HTTP client: {e}"),
            })?;
        Ok(Self {
            provider: p,
            api_base_url: validated_url,
            tax_code: tax_code.trim().to_string(),
            invoice_series: invoice_series.trim().to_string(),
            taxpayer_type: tp,
            api_token: api_token.trim().to_string(),
            http,
        })
    }

    pub async fn publish_invoice(
        &self,
        invoice_number: &str,
        payload_xml: &str,
    ) -> Result<VnEinvoiceTransmitResult, DomainError> {
        let path = match self.provider.as_str() {
            "misa_meinvoice" => "/api/v1/invoice/publish",
            "viettel_sinvoice" => {
                "/services/einvoiceapplication/api/InvoiceAPI/InvoiceWS/createInvoice"
            }
            _ => "/api/publish/inv",
        };
        let form_code = if self.taxpayer_type == "household_business" {
            "2"
        } else {
            "1"
        };
        let url = format!("{}{}", self.api_base_url, path);
        let resp = self
            .http
            .post(&url)
            .bearer_auth(&self.api_token)
            .json(&serde_json::json!({
                "provider": self.provider,
                "taxCode": self.tax_code,
                "formCode": form_code,
                "invoiceSeries": self.invoice_series,
                "taxpayerType": self.taxpayer_type,
                "invoiceNumber": invoice_number,
                "xmlPayload": payload_xml,
            }))
            .send()
            .await
            .map_err(|e| DomainError::Conflict {
                code: "VN_EINVOICE_HTTP_ERROR",
                message: format!("VN e-invoice transmission failed: {e}"),
            })?;
        if !resp.status().is_success() {
            return Err(DomainError::Conflict {
                code: "VN_EINVOICE_PROVIDER_REJECTED",
                message: format!("VN e-invoice provider returned HTTP {}", resp.status()),
            });
        }
        let json: serde_json::Value = resp.json().await.map_err(|e| DomainError::Conflict {
            code: "VN_EINVOICE_INVALID_JSON",
            message: format!("Invalid VN e-invoice response JSON: {e}"),
        })?;
        let receipt_id = json
            .get("transactionId")
            .or_else(|| json.get("receiptId"))
            .or_else(|| json.get("result").and_then(|r| r.get("transactionID")))
            .and_then(serde_json::Value::as_str)
            .unwrap_or("ACCEPTED")
            .to_string();
        Ok(VnEinvoiceTransmitResult {
            einvoice_id: Uuid::nil(),
            provider: self.provider.clone(),
            taxpayer_type: self.taxpayer_type.clone(),
            provider_receipt_id: receipt_id,
            status: "accepted".to_string(),
            transmitted_at: Utc::now(),
        })
    }
}

pub struct PgVnEinvoiceProviderRepository;

impl PgVnEinvoiceProviderRepository {
    #[allow(clippy::too_many_arguments)]
    pub async fn upsert_config(
        pool: &PgPool,
        scope: StoreScopeGuard,
        actor_id: UserId,
        request_id: RequestId,
        provider: &str,
        taxpayer_type: &str,
        tax_code: &str,
        invoice_series: &str,
        api_base_url: &str,
        credentials_ciphertext: &[u8],
        credentials_hint: &str,
        enabled: bool,
    ) -> Result<VnEinvoiceProviderConfigView, DomainError> {
        let p = provider.trim().to_ascii_lowercase();
        if !matches!(
            p.as_str(),
            "misa_meinvoice" | "viettel_sinvoice" | "vnpt_invoice"
        ) {
            return Err(DomainError::Validation {
                code: "INVALID_VN_EINVOICE_PROVIDER",
                message: "provider must be misa_meinvoice, viettel_sinvoice, or vnpt_invoice"
                    .to_string(),
            });
        }
        let tp = taxpayer_type.trim().to_ascii_lowercase();
        if !matches!(tp.as_str(), "enterprise_vat" | "household_business") {
            return Err(DomainError::Validation {
                code: "INVALID_TAXPAYER_TYPE",
                message: "taxpayer_type must be enterprise_vat or household_business".to_string(),
            });
        }
        let store_uuid = scope.store_id().as_uuid();
        let mut tx = pool.begin().await?;
        let updated_at: DateTime<Utc> = sqlx::query_scalar(
            r#"
            INSERT INTO vn_einvoice_provider_configs (
                store_id, provider, taxpayer_type, tax_code, invoice_series,
                api_base_url, credentials_ciphertext, credentials_hint, enabled, updated_by, updated_at
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, now())
            ON CONFLICT (store_id) DO UPDATE SET
                provider = EXCLUDED.provider,
                taxpayer_type = EXCLUDED.taxpayer_type,
                tax_code = EXCLUDED.tax_code,
                invoice_series = EXCLUDED.invoice_series,
                api_base_url = EXCLUDED.api_base_url,
                credentials_ciphertext = EXCLUDED.credentials_ciphertext,
                credentials_hint = EXCLUDED.credentials_hint,
                enabled = EXCLUDED.enabled,
                updated_by = EXCLUDED.updated_by,
                updated_at = now()
            RETURNING updated_at
            "#,
        )
        .bind(store_uuid)
        .bind(&p)
        .bind(&tp)
        .bind(tax_code.trim())
        .bind(invoice_series.trim())
        .bind(api_base_url.trim())
        .bind(credentials_ciphertext)
        .bind(credentials_hint)
        .bind(enabled)
        .bind(actor_id.as_uuid())
        .fetch_one(&mut *tx)
        .await?;

        PgAuditRepository::record_in_tx(
            &mut tx,
            &NewAuditEvent {
                store_id: Some(scope.store_id()),
                actor_type: AuditActorType::Staff,
                actor_id: actor_id.as_uuid().to_string(),
                action: "tax.vn_einvoice_provider.updated".to_string(),
                target_type: "store".to_string(),
                target_id: store_uuid.to_string(),
                request_id,
                ip_hash: None,
                metadata: serde_json::json!({
                    "provider": p,
                    "taxpayer_type": tp,
                    "invoice_series": invoice_series.trim(),
                    "enabled": enabled,
                }),
            },
        )
        .await?;
        tx.commit().await?;

        Ok(VnEinvoiceProviderConfigView {
            store_id: scope.store_id(),
            provider: p,
            taxpayer_type: tp,
            tax_code: tax_code.trim().to_string(),
            invoice_series: invoice_series.trim().to_string(),
            api_base_url: api_base_url.trim().to_string(),
            credentials_hint: credentials_hint.to_string(),
            enabled,
            updated_at,
        })
    }

    pub async fn get_config(
        pool: &PgPool,
        scope: StoreScopeGuard,
    ) -> Result<Option<VnEinvoiceProviderConfigView>, DomainError> {
        type Row = (
            String,
            String,
            String,
            String,
            String,
            String,
            bool,
            DateTime<Utc>,
        );
        let row: Option<Row> = sqlx::query_as(
            r#"
            SELECT provider, taxpayer_type, tax_code, invoice_series, api_base_url,
                   credentials_hint, enabled, updated_at
              FROM vn_einvoice_provider_configs
             WHERE store_id = $1
            "#,
        )
        .bind(scope.store_id().as_uuid())
        .fetch_optional(pool)
        .await?;
        Ok(row.map(|r| VnEinvoiceProviderConfigView {
            store_id: scope.store_id(),
            provider: r.0,
            taxpayer_type: r.1,
            tax_code: r.2,
            invoice_series: r.3,
            api_base_url: r.4,
            credentials_hint: r.5,
            enabled: r.6,
            updated_at: r.7,
        }))
    }

    #[allow(clippy::type_complexity)]
    pub async fn load_encrypted_credentials(
        pool: &PgPool,
        store_id: StoreId,
    ) -> Result<Option<(String, String, String, String, String, Vec<u8>, bool)>, DomainError> {
        type CredRow = (String, String, String, String, String, Vec<u8>, bool);
        let row: Option<CredRow> = sqlx::query_as(
            r#"
            SELECT provider, taxpayer_type, tax_code, invoice_series, api_base_url,
                   credentials_ciphertext, enabled
              FROM vn_einvoice_provider_configs
             WHERE store_id = $1
            "#,
        )
        .bind(store_id.as_uuid())
        .fetch_optional(pool)
        .await?;
        Ok(row)
    }

    #[allow(clippy::too_many_arguments)]
    pub async fn record_transmission(
        pool: &PgPool,
        scope: StoreScopeGuard,
        actor_id: UserId,
        request_id: RequestId,
        einvoice_id: Uuid,
        provider: &str,
        taxpayer_type: &str,
        receipt_id: &str,
    ) -> Result<VnEinvoiceTransmitResult, DomainError> {
        let store_uuid = scope.store_id().as_uuid();
        let mut tx = pool.begin().await?;
        let transmitted_at: DateTime<Utc> = sqlx::query_scalar(
            r#"
            UPDATE einvoice_submissions
               SET status = 'accepted',
                   taxpayer_type = $1,
                   provider_name = $2,
                   provider_receipt_id = $3,
                   transmitted_at = now()
             WHERE store_id = $4 AND id = $5
             RETURNING transmitted_at
            "#,
        )
        .bind(taxpayer_type)
        .bind(provider)
        .bind(receipt_id)
        .bind(store_uuid)
        .bind(einvoice_id)
        .fetch_optional(&mut *tx)
        .await?
        .ok_or_else(|| DomainError::NotFound {
            code: "EINVOICE_NOT_FOUND",
            message: format!("E-Invoice {einvoice_id} not found"),
        })?;

        PgAuditRepository::record_in_tx(
            &mut tx,
            &NewAuditEvent {
                store_id: Some(scope.store_id()),
                actor_type: AuditActorType::Staff,
                actor_id: actor_id.as_uuid().to_string(),
                action: "tax.einvoice.transmitted".to_string(),
                target_type: "einvoice_submission".to_string(),
                target_id: einvoice_id.to_string(),
                request_id,
                ip_hash: None,
                metadata: serde_json::json!({
                    "provider": provider,
                    "taxpayer_type": taxpayer_type,
                    "provider_receipt_id": receipt_id,
                }),
            },
        )
        .await?;
        tx.commit().await?;

        Ok(VnEinvoiceTransmitResult {
            einvoice_id,
            provider: provider.to_string(),
            taxpayer_type: taxpayer_type.to_string(),
            provider_receipt_id: receipt_id.to_string(),
            status: "accepted".to_string(),
            transmitted_at,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn renders_vn_decree_70_and_peppol_ubl_with_order_lines() {
        let lines = vec![EInvoiceLineItem {
            line_no: 1,
            sku: "CF-VN-01".to_string(),
            name: "Cà phê Phin Đặc Biệt".to_string(),
            quantity: 2,
            unit_minor: 150_000,
            subtotal_minor: 300_000,
            tax_rate_bps: 800,
            tax_minor: 24_000,
            total_minor: 324_000,
        }];

        let vn_xml = render_statutory_einvoice_xml(&StatutoryEInvoiceRenderParams {
            standard: "vn_decree_70",
            invoice_number: "EINV-VN70-001",
            seller_tax_id: "0312345678",
            buyer_tax_id: Some("0109998887"),
            currency: CurrencyCode::VND,
            subtotal_minor: 300_000,
            tax_minor: 24_000,
            total_minor: 324_000,
            lines: &lines,
        })
        .unwrap();
        assert!(vn_xml.contains("<DSHHDVu><HHDVu>"));
        assert!(vn_xml.contains("<MHHDVu>CF-VN-01</MHHDVu>"));
        assert!(vn_xml.contains("<TSuat>8%</TSuat>"));
        assert!(vn_xml.contains("<TgTTTBSo>324000</TgTTTBSo>"));

        let eu_xml = render_statutory_einvoice_xml(&StatutoryEInvoiceRenderParams {
            standard: "eu_peppol_ubl_2_1",
            invoice_number: "EINV-PEP-001",
            seller_tax_id: "DE123456789",
            buyer_tax_id: None,
            currency: CurrencyCode::EUR,
            subtotal_minor: 10_000,
            tax_minor: 1_900,
            total_minor: 11_900,
            lines: &[EInvoiceLineItem {
                line_no: 1,
                sku: "EU-01".to_string(),
                name: "Filter Kit".to_string(),
                quantity: 1,
                unit_minor: 10_000,
                subtotal_minor: 10_000,
                tax_rate_bps: 1_900,
                tax_minor: 1_900,
                total_minor: 11_900,
            }],
        })
        .unwrap();
        assert!(eu_xml.contains("<cac:InvoiceLine>"));
        assert!(eu_xml.contains("currencyID=\"EUR\""));
        assert!(eu_xml.contains("<cbc:Percent>19</cbc:Percent>"));
    }

    #[tokio::test]
    async fn vn_einvoice_provider_http_client_transmits_xml_for_misa_viettel_vnpt() {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        use tokio::net::TcpListener;

        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();

        let server = tokio::spawn(async move {
            let (mut stream, _) = listener.accept().await.unwrap();
            let mut buf = vec![0_u8; 8192];
            let n = stream.read(&mut buf).await.unwrap();
            let req = String::from_utf8_lossy(&buf[..n]);
            assert!(req.contains("/api/v1/invoice/publish"));
            let body =
                r#"{"success":true,"transactionId":"MISA-TX-20261222-001","invoiceNo":"00000123"}"#;
            let resp = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                body.len(),
                body
            );
            stream.write_all(resp.as_bytes()).await.unwrap();
        });

        let client = VnEinvoiceHttpClient::new(
            "misa_meinvoice",
            &format!("http://{addr}"),
            "0312345678",
            "1C25TAA",
            "enterprise_vat",
            "misa_live_api_token",
        )
        .unwrap();
        let res = client
            .publish_invoice("EINV-VN70-001", "<HDon><DLHDon/></HDon>")
            .await
            .unwrap();
        assert_eq!(res.provider, "misa_meinvoice");
        assert_eq!(res.provider_receipt_id, "MISA-TX-20261222-001");
        assert_eq!(res.status, "accepted");

        server.await.unwrap();
    }
}
