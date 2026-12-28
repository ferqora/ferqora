//! Wave 3 M3.5: High-Volume Legacy CSV & ERP Order/Catalog Migration Engine (`ferqora-migrator`).
//!
//! Zero-float integer minor-unit financial reconciliation + idempotent chunked `UNNEST` batches.

use std::str::FromStr;

use ferqora_foundation::{CurrencyCode, DomainError, RequestId, UserId};
use ferqora_observability::{AuditActorType, NewAuditEvent, PgAuditRepository};
use ferqora_store::StoreScopeGuard;
use serde::{Deserialize, Serialize};
use sqlx::PgPool;
use uuid::Uuid;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SourcePlatform {
    StandardCsv,
    LegacyErp,
}

impl SourcePlatform {
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::StandardCsv => "standard_csv",
            Self::LegacyErp => "legacy_erp",
        }
    }
}

impl FromStr for SourcePlatform {
    type Err = DomainError;

    fn from_str(s: &str) -> Result<Self, Self::Err> {
        match s.trim().to_ascii_lowercase().as_str() {
            "standard_csv" => Ok(Self::StandardCsv),
            "legacy_erp" => Ok(Self::LegacyErp),
            other => Err(DomainError::Validation {
                code: "UNSUPPORTED_MIGRATION_PLATFORM",
                message: format!("Expected standard_csv or legacy_erp, got '{other}'"),
            }),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MigrationImportReport {
    pub platform: SourcePlatform,
    pub rows_parsed: usize,
    pub rows_inserted: u64,
    pub rows_skipped_idempotent: usize,
    pub source_total_minor: i64,
    pub reconciled_db_total_minor: i64,
    pub financial_parity_verified: bool,
}

#[derive(Debug, Clone)]
pub struct ParsedLegacyOrder {
    pub order_number: String,
    pub customer_email: String,
    pub currency: CurrencyCode,
    pub subtotal_minor: i64,
    pub tax_minor: i64,
    pub shipping_minor: i64,
    pub discount_minor: i64,
    pub total_minor: i64,
}

pub fn parse_legacy_orders_csv(
    platform: SourcePlatform,
    csv_payload: &str,
) -> Result<(Vec<ParsedLegacyOrder>, i64), DomainError> {
    let prefix = match platform {
        SourcePlatform::StandardCsv => "CSV",
        SourcePlatform::LegacyErp => "ERP",
    };
    let mut parsed = Vec::new();
    let mut expected_sum = 0_i64;

    for (idx, raw) in csv_payload.lines().enumerate() {
        let line = raw.trim().trim_start_matches('\u{feff}');
        if line.is_empty() {
            continue;
        }
        if idx == 0 && (line.starts_with("external_id,") || line.starts_with("order_id,")) {
            continue;
        }
        let cols: Vec<&str> = line.split(',').map(str::trim).collect();
        if cols.len() < 7 {
            return Err(DomainError::Validation {
                code: "INVALID_MIGRATION_CSV_ROW",
                message: format!(
                    "Row {} expected 7 columns: external_id,customer_email,currency,subtotal_minor,tax_minor,shipping_minor,discount_minor",
                    idx + 1
                ),
            });
        }
        let ext_id = cols[0];
        let email = cols[1].to_ascii_lowercase();
        let currency = CurrencyCode::from_str(cols[2])?;
        let subtotal: i64 = cols[3].parse().map_err(|_| DomainError::Validation {
            code: "INVALID_MIGRATION_SUBTOTAL",
            message: format!("Row {} invalid subtotal_minor", idx + 1),
        })?;
        let tax: i64 = cols[4].parse().map_err(|_| DomainError::Validation {
            code: "INVALID_MIGRATION_TAX",
            message: format!("Row {} invalid tax_minor", idx + 1),
        })?;
        let shipping: i64 = cols[5].parse().map_err(|_| DomainError::Validation {
            code: "INVALID_MIGRATION_SHIPPING",
            message: format!("Row {} invalid shipping_minor", idx + 1),
        })?;
        let discount: i64 = cols[6].parse().map_err(|_| DomainError::Validation {
            code: "INVALID_MIGRATION_DISCOUNT",
            message: format!("Row {} invalid discount_minor", idx + 1),
        })?;

        let total = subtotal
            .checked_add(tax)
            .and_then(|v| v.checked_add(shipping))
            .and_then(|v| v.checked_sub(discount))
            .ok_or(DomainError::ArithmeticOverflow)?;
        if subtotal < 0 || tax < 0 || shipping < 0 || discount < 0 || total < 0 {
            return Err(DomainError::Validation {
                code: "NEGATIVE_MIGRATION_AMOUNT",
                message: format!("Row {} contains negative monetary amount", idx + 1),
            });
        }

        expected_sum = expected_sum
            .checked_add(total)
            .ok_or(DomainError::ArithmeticOverflow)?;
        parsed.push(ParsedLegacyOrder {
            order_number: format!("{prefix}-{ext_id}"),
            customer_email: email,
            currency,
            subtotal_minor: subtotal,
            tax_minor: tax,
            shipping_minor: shipping,
            discount_minor: discount,
            total_minor: total,
        });
    }

    Ok((parsed, expected_sum))
}

pub async fn import_legacy_orders_idempotent(
    pool: &PgPool,
    scope: StoreScopeGuard,
    actor_id: Option<UserId>,
    request_id: RequestId,
    platform: SourcePlatform,
    csv_payload: &str,
) -> Result<MigrationImportReport, DomainError> {
    let (orders, source_total_minor) = parse_legacy_orders_csv(platform, csv_payload)?;
    let store_uuid = scope.store_id().as_uuid();

    let channel_id: Uuid = sqlx::query_scalar(
        "SELECT id FROM sales_channels WHERE store_id = $1 ORDER BY created_at ASC LIMIT 1",
    )
    .bind(store_uuid)
    .fetch_one(pool)
    .await?;

    let mut tx = pool.begin().await?;
    let mut total_inserted = 0_u64;
    const CHUNK: usize = 2000;
    for chunk in orders.chunks(CHUNK) {
        let ids: Vec<Uuid> = (0..chunk.len()).map(|_| Uuid::new_v4()).collect();
        let emails: Vec<String> = chunk.iter().map(|o| o.customer_email.clone()).collect();
        let nums: Vec<String> = chunk.iter().map(|o| o.order_number.clone()).collect();
        let ccys: Vec<String> = chunk
            .iter()
            .map(|o| o.currency.as_str().to_string())
            .collect();
        let subs: Vec<i64> = chunk.iter().map(|o| o.subtotal_minor).collect();
        let discs: Vec<i64> = chunk.iter().map(|o| o.discount_minor).collect();
        let ships: Vec<i64> = chunk.iter().map(|o| o.shipping_minor).collect();
        let taxes: Vec<i64> = chunk.iter().map(|o| o.tax_minor).collect();
        let totals: Vec<i64> = chunk.iter().map(|o| o.total_minor).collect();

        let res = sqlx::query(
            r#"
            INSERT INTO orders (
                id, store_id, channel_id, customer_email, order_number, currency, tax_inclusive,
                subtotal_minor, discount_minor, shipping_minor, tax_minor, total_minor,
                order_status, payment_status, fulfillment_status, return_status
            )
            SELECT
                u.id, $1, $2, u.email, u.ord_num, u.ccy, false,
                u.sub, u.disc, u.ship, u.tax, u.tot,
                'completed', 'paid', 'fulfilled', 'none'
              FROM UNNEST(
                $3::uuid[], $4::text[], $5::text[], $6::text[],
                $7::bigint[], $8::bigint[], $9::bigint[], $10::bigint[], $11::bigint[]
              ) AS u(id, email, ord_num, ccy, sub, disc, ship, tax, tot)
            ON CONFLICT (store_id, order_number) DO NOTHING
            "#,
        )
        .bind(store_uuid)
        .bind(channel_id)
        .bind(&ids)
        .bind(&emails)
        .bind(&nums)
        .bind(&ccys)
        .bind(&subs)
        .bind(&discs)
        .bind(&ships)
        .bind(&taxes)
        .bind(&totals)
        .execute(&mut *tx)
        .await?;
        total_inserted += res.rows_affected();
    }

    let batch_order_numbers: Vec<String> = orders.iter().map(|o| o.order_number.clone()).collect();
    let (reconciled_db_total_minor,): (i64,) = if batch_order_numbers.is_empty() {
        (0,)
    } else {
        sqlx::query_as(
            "SELECT COALESCE(SUM(total_minor), 0)::bigint FROM orders WHERE store_id = $1 AND order_number = ANY($2)",
        )
        .bind(store_uuid)
        .bind(&batch_order_numbers)
        .fetch_one(&mut *tx)
        .await?
    };
    tx.commit().await?;

    let skipped = orders
        .len()
        .saturating_sub(usize::try_from(total_inserted).unwrap_or(0));
    let parity = reconciled_db_total_minor == source_total_minor;

    let mut tx = pool.begin().await?;
    PgAuditRepository::record_in_tx(
        &mut tx,
        &NewAuditEvent {
            store_id: Some(scope.store_id()),
            actor_type: AuditActorType::System,
            actor_id: actor_id.map_or_else(|| "cli".to_string(), |u| u.as_uuid().to_string()),
            action: "migrator.legacy_orders.imported".to_string(),
            target_type: "store".to_string(),
            target_id: store_uuid.to_string(),
            request_id,
            ip_hash: None,
            metadata: serde_json::json!({
                "platform": platform.as_str(),
                "rows_parsed": orders.len(),
                "rows_inserted": total_inserted,
                "financial_parity_verified": parity,
            }),
        },
    )
    .await?;
    tx.commit().await?;

    Ok(MigrationImportReport {
        platform,
        rows_parsed: orders.len(),
        rows_inserted: total_inserted,
        rows_skipped_idempotent: skipped,
        source_total_minor,
        reconciled_db_total_minor,
        financial_parity_verified: parity,
    })
}
