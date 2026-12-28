//! Wave 4: Production Post-Order Workflows (`Draft Orders`, `Order Edits`, `Order Exchanges`),
//! `COD Reconciliation & Risk Scoring`, `Bilingual Store UI Preferences`, and `Durable Workflow Runs`.

use chrono::{DateTime, Utc};
use ferqora_foundation::{
    CurrencyCode, DomainError, OrderId, RequestId, StoreId, UserId, VariantId,
};
use ferqora_observability::{AuditActorType, NewAuditEvent, PgAuditRepository};
use ferqora_store::StoreScopeGuard;
use serde::{Deserialize, Serialize};
use sqlx::{PgPool, Postgres, Transaction};
use uuid::Uuid;

// =============================================================================
// 1. DURABLE WORKFLOW RUNS (TRANSACTIONAL OBSERVABILITY)
// =============================================================================

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WorkflowRunStepView {
    pub id: Uuid,
    pub step_order: i32,
    pub step_name: String,
    pub status: String,
    pub detail: serde_json::Value,
    pub executed_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WorkflowRunView {
    pub id: Uuid,
    pub store_id: StoreId,
    pub workflow_name: String,
    pub idempotency_key: Option<String>,
    pub status: String,
    pub input: serde_json::Value,
    pub output: serde_json::Value,
    pub error_message: Option<String>,
    pub started_at: DateTime<Utc>,
    pub finished_at: Option<DateTime<Utc>>,
    pub steps: Vec<WorkflowRunStepView>,
}

pub struct PgWorkflowRunRepository;

impl PgWorkflowRunRepository {
    #[allow(clippy::too_many_arguments)]
    pub async fn record_completed_in_tx(
        tx: &mut Transaction<'_, Postgres>,
        store_uuid: Uuid,
        actor_id: Option<UserId>,
        workflow_name: &str,
        idempotency_key: Option<&str>,
        input: &serde_json::Value,
        output: &serde_json::Value,
        steps: &[(&str, &str, serde_json::Value)],
    ) -> Result<Uuid, DomainError> {
        let run_id = Uuid::new_v4();
        let inserted_id: Option<Uuid> = sqlx::query_scalar(
            r#"
            INSERT INTO workflow_runs (
                id, store_id, workflow_name, idempotency_key, status,
                input_json, output_json, started_by, started_at, finished_at
            ) VALUES ($1, $2, $3, $4, 'completed', $5, $6, $7, now(), now())
            ON CONFLICT (store_id, workflow_name, idempotency_key)
                WHERE idempotency_key IS NOT NULL
            DO NOTHING
            RETURNING id
            "#,
        )
        .bind(run_id)
        .bind(store_uuid)
        .bind(workflow_name)
        .bind(idempotency_key)
        .bind(input)
        .bind(output)
        .bind(actor_id.map(UserId::as_uuid))
        .fetch_optional(&mut **tx)
        .await?;

        let Some(actual_run_id) = inserted_id else {
            if let Some(idem) = idempotency_key {
                if let Some(existing_id) = sqlx::query_scalar::<_, Uuid>(
                    r#"
                    SELECT id
                      FROM workflow_runs
                     WHERE store_id = $1
                       AND workflow_name = $2
                       AND idempotency_key = $3
                    "#,
                )
                .bind(store_uuid)
                .bind(workflow_name)
                .bind(idem)
                .fetch_optional(&mut **tx)
                .await?
                {
                    return Ok(existing_id);
                }
            }
            return Ok(run_id);
        };

        for (idx, (step_name, status, detail)) in steps.iter().enumerate() {
            sqlx::query(
                r#"
                INSERT INTO workflow_run_steps (
                    id, store_id, workflow_run_id, step_order, step_name, status, detail_json
                ) VALUES ($1, $2, $3, $4, $5, $6, $7)
                "#,
            )
            .bind(Uuid::new_v4())
            .bind(store_uuid)
            .bind(actual_run_id)
            .bind(i32::try_from(idx + 1).unwrap_or(1))
            .bind(*step_name)
            .bind(*status)
            .bind(detail)
            .execute(&mut **tx)
            .await?;
        }
        Ok(actual_run_id)
    }

    pub async fn list_runs(
        pool: &PgPool,
        scope: StoreScopeGuard,
        limit: i64,
    ) -> Result<Vec<WorkflowRunView>, DomainError> {
        let store_uuid = scope.store_id().as_uuid();
        let clamped = limit.clamp(1, 100);
        type RunRow = (
            Uuid,
            String,
            Option<String>,
            String,
            serde_json::Value,
            serde_json::Value,
            Option<String>,
            DateTime<Utc>,
            Option<DateTime<Utc>>,
        );
        let rows: Vec<RunRow> = sqlx::query_as(
            r#"
            SELECT id, workflow_name, idempotency_key, status, input_json, output_json,
                   error_message, started_at, finished_at
              FROM workflow_runs
             WHERE store_id = $1
             ORDER BY started_at DESC
             LIMIT $2
            "#,
        )
        .bind(store_uuid)
        .bind(clamped)
        .fetch_all(pool)
        .await?;

        let mut out = Vec::with_capacity(rows.len());
        for (
            id,
            workflow_name,
            idempotency_key,
            status,
            input,
            output,
            error_message,
            started_at,
            finished_at,
        ) in rows
        {
            type StepRow = (Uuid, i32, String, String, serde_json::Value, DateTime<Utc>);
            let step_rows: Vec<StepRow> = sqlx::query_as(
                r#"
                SELECT id, step_order, step_name, status, detail_json, executed_at
                  FROM workflow_run_steps
                 WHERE store_id = $1 AND workflow_run_id = $2
                 ORDER BY step_order ASC
                "#,
            )
            .bind(store_uuid)
            .bind(id)
            .fetch_all(pool)
            .await?;

            let steps = step_rows
                .into_iter()
                .map(
                    |(sid, step_order, step_name, st, detail, executed_at)| WorkflowRunStepView {
                        id: sid,
                        step_order,
                        step_name,
                        status: st,
                        detail,
                        executed_at,
                    },
                )
                .collect();

            out.push(WorkflowRunView {
                id,
                store_id: scope.store_id(),
                workflow_name,
                idempotency_key,
                status,
                input,
                output,
                error_message,
                started_at,
                finished_at,
                steps,
            });
        }
        Ok(out)
    }
}

// =============================================================================
// 2. DRAFT ORDERS (QUICK CHAT / ZALO / FACEBOOK / PHONE ORDER CREATION)
// =============================================================================

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DraftOrderLineView {
    pub id: Uuid,
    pub variant_id: Option<VariantId>,
    pub sku_snapshot: String,
    pub title_snapshot: String,
    pub quantity: i32,
    pub unit_amount_minor: i64,
    pub line_total_minor: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DraftOrderView {
    pub id: Uuid,
    pub store_id: StoreId,
    pub draft_number: String,
    pub sales_channel: String,
    pub customer_email: String,
    pub customer_name: String,
    pub customer_phone: String,
    pub shipping_address: serde_json::Value,
    pub payment_method: String,
    pub currency: CurrencyCode,
    pub subtotal_minor: i64,
    pub discount_minor: i64,
    pub shipping_minor: i64,
    pub tax_minor: i64,
    pub total_minor: i64,
    pub status: String,
    pub converted_order_id: Option<OrderId>,
    pub payment_link_token: String,
    pub notes: String,
    pub lines: Vec<DraftOrderLineView>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct CreateDraftOrderLineInput {
    pub variant_id: Option<VariantId>,
    pub sku: Option<String>,
    pub title: Option<String>,
    pub quantity: i32,
    pub unit_amount_minor: i64,
}

#[derive(Debug, Clone, Deserialize)]
pub struct CreateDraftOrderInput {
    pub sales_channel: Option<String>,
    pub customer_email: String,
    pub customer_name: Option<String>,
    pub customer_phone: Option<String>,
    pub shipping_address: Option<serde_json::Value>,
    pub payment_method: Option<String>,
    pub currency: CurrencyCode,
    pub discount_minor: Option<i64>,
    pub shipping_minor: Option<i64>,
    pub tax_minor: Option<i64>,
    pub notes: Option<String>,
    pub lines: Vec<CreateDraftOrderLineInput>,
}

#[derive(Debug)]
struct DraftOrderDbRow {
    id: Uuid,
    draft_number: String,
    sales_channel: String,
    customer_email: String,
    customer_name: String,
    customer_phone: String,
    shipping_address_json: serde_json::Value,
    payment_method: String,
    currency: String,
    subtotal_minor: i64,
    discount_minor: i64,
    shipping_minor: i64,
    tax_minor: i64,
    total_minor: i64,
    status: String,
    converted_order_id: Option<Uuid>,
    payment_link_token: String,
    notes: String,
    created_at: DateTime<Utc>,
    updated_at: DateTime<Utc>,
}

impl<'r> sqlx::FromRow<'r, sqlx::postgres::PgRow> for DraftOrderDbRow {
    fn from_row(row: &'r sqlx::postgres::PgRow) -> Result<Self, sqlx::Error> {
        use sqlx::Row;
        Ok(Self {
            id: row.try_get("id")?,
            draft_number: row.try_get("draft_number")?,
            sales_channel: row.try_get("sales_channel")?,
            customer_email: row.try_get("customer_email")?,
            customer_name: row.try_get("customer_name")?,
            customer_phone: row.try_get("customer_phone")?,
            shipping_address_json: row.try_get("shipping_address_json")?,
            payment_method: row.try_get("payment_method")?,
            currency: row.try_get("currency")?,
            subtotal_minor: row.try_get("subtotal_minor")?,
            discount_minor: row.try_get("discount_minor")?,
            shipping_minor: row.try_get("shipping_minor")?,
            tax_minor: row.try_get("tax_minor")?,
            total_minor: row.try_get("total_minor")?,
            status: row.try_get("status")?,
            converted_order_id: row.try_get("converted_order_id")?,
            payment_link_token: row.try_get("payment_link_token")?,
            notes: row.try_get("notes")?,
            created_at: row.try_get("created_at")?,
            updated_at: row.try_get("updated_at")?,
        })
    }
}

pub struct PgDraftOrderRepository;

impl PgDraftOrderRepository {
    pub async fn create_draft_order(
        pool: &PgPool,
        scope: StoreScopeGuard,
        actor_id: UserId,
        request_id: RequestId,
        input: &CreateDraftOrderInput,
    ) -> Result<DraftOrderView, DomainError> {
        if input.lines.is_empty() {
            return Err(DomainError::Validation {
                code: "EMPTY_DRAFT_ORDER_LINES",
                message: "Draft order requires at least one line item".to_string(),
            });
        }
        let email = input.customer_email.trim().to_ascii_lowercase();
        if !email.contains('@') || email.len() < 5 {
            return Err(DomainError::Validation {
                code: "INVALID_CUSTOMER_EMAIL",
                message: "Valid customer_email is required".to_string(),
            });
        }
        let channel = input
            .sales_channel
            .as_deref()
            .unwrap_or("chat")
            .trim()
            .to_ascii_lowercase();
        if !matches!(
            channel.as_str(),
            "web"
                | "chat"
                | "zalo"
                | "facebook"
                | "pos"
                | "shopee"
                | "tiktok"
                | "lazada"
                | "phone"
                | "b2b"
        ) {
            return Err(DomainError::Validation {
                code: "INVALID_SALES_CHANNEL",
                message: format!("Unsupported sales_channel '{channel}'"),
            });
        }
        let payment_method = input
            .payment_method
            .as_deref()
            .unwrap_or("cod")
            .trim()
            .to_ascii_lowercase();
        if !matches!(
            payment_method.as_str(),
            "cod" | "vietqr" | "vnpay" | "bank_transfer" | "stripe" | "manual"
        ) {
            return Err(DomainError::Validation {
                code: "INVALID_PAYMENT_METHOD",
                message: format!("Unsupported payment_method '{payment_method}'"),
            });
        }

        let discount_minor = input.discount_minor.unwrap_or(0);
        let shipping_minor = input.shipping_minor.unwrap_or(0);
        let tax_minor = input.tax_minor.unwrap_or(0);
        if discount_minor < 0 || shipping_minor < 0 || tax_minor < 0 {
            return Err(DomainError::Validation {
                code: "NEGATIVE_MONETARY_FIELD",
                message: "discount_minor, shipping_minor, and tax_minor must be >= 0".to_string(),
            });
        }

        let store_uuid = scope.store_id().as_uuid();
        let mut tx = pool.begin().await?;
        let mut subtotal_minor = 0_i64;
        let mut resolved = Vec::with_capacity(input.lines.len());

        for line in &input.lines {
            if line.quantity <= 0 || line.unit_amount_minor < 0 {
                return Err(DomainError::Validation {
                    code: "INVALID_DRAFT_LINE",
                    message: "Line quantity must be > 0 and unit_amount_minor >= 0".to_string(),
                });
            }
            let (sku, title) = if let Some(vid) = line.variant_id {
                let row: Option<(String, String)> = sqlx::query_as(
                    "SELECT sku, title FROM product_variants WHERE store_id = $1 AND id = $2",
                )
                .bind(store_uuid)
                .bind(vid.as_uuid())
                .fetch_optional(&mut *tx)
                .await?;
                row.ok_or_else(|| DomainError::NotFound {
                    code: "VARIANT_NOT_FOUND",
                    message: format!("Variant {vid} not found"),
                })?
            } else {
                let s = line
                    .sku
                    .as_deref()
                    .map(str::trim)
                    .filter(|v| !v.is_empty())
                    .unwrap_or("CUSTOM-ITEM")
                    .to_string();
                let t = line
                    .title
                    .as_deref()
                    .map(str::trim)
                    .filter(|v| !v.is_empty())
                    .ok_or_else(|| DomainError::Validation {
                        code: "MISSING_LINE_TITLE",
                        message: "Custom draft line without variant_id requires title".to_string(),
                    })?
                    .to_string();
                (s, t)
            };
            let line_total = i64::from(line.quantity)
                .checked_mul(line.unit_amount_minor)
                .ok_or(DomainError::ArithmeticOverflow)?;
            subtotal_minor = subtotal_minor
                .checked_add(line_total)
                .ok_or(DomainError::ArithmeticOverflow)?;
            resolved.push((
                Uuid::new_v4(),
                line.variant_id,
                sku,
                title,
                line.quantity,
                line.unit_amount_minor,
                line_total,
            ));
        }

        let after_disc = subtotal_minor.saturating_sub(discount_minor);
        let total_minor = after_disc
            .checked_add(shipping_minor)
            .and_then(|v| v.checked_add(tax_minor))
            .ok_or(DomainError::ArithmeticOverflow)?;

        let draft_id = Uuid::new_v4();
        let draft_number = format!(
            "DRF-{}",
            draft_id.simple().to_string()[..10].to_ascii_uppercase()
        );
        let payment_link_token = format!("pay_{}", Uuid::new_v4().simple());
        let shipping_addr = input
            .shipping_address
            .clone()
            .unwrap_or_else(|| serde_json::json!({}));
        let customer_name = input
            .customer_name
            .as_deref()
            .unwrap_or("")
            .trim()
            .to_string();
        let customer_phone = input
            .customer_phone
            .as_deref()
            .unwrap_or("")
            .trim()
            .to_string();
        let notes = input.notes.as_deref().unwrap_or("").trim().to_string();

        let (created_at, updated_at): (DateTime<Utc>, DateTime<Utc>) = sqlx::query_as(
            r#"
            INSERT INTO draft_orders (
                id, store_id, draft_number, sales_channel, customer_email, customer_name,
                customer_phone, shipping_address_json, payment_method, currency,
                subtotal_minor, discount_minor, shipping_minor, tax_minor, total_minor,
                status, payment_link_token, notes, created_by
            ) VALUES (
                $1, $2, $3, $4, $5, $6,
                $7, $8, $9, $10,
                $11, $12, $13, $14, $15,
                'open', $16, $17, $18
            )
            RETURNING created_at, updated_at
            "#,
        )
        .bind(draft_id)
        .bind(store_uuid)
        .bind(&draft_number)
        .bind(&channel)
        .bind(&email)
        .bind(&customer_name)
        .bind(&customer_phone)
        .bind(&shipping_addr)
        .bind(&payment_method)
        .bind(input.currency.as_str())
        .bind(subtotal_minor)
        .bind(discount_minor)
        .bind(shipping_minor)
        .bind(tax_minor)
        .bind(total_minor)
        .bind(&payment_link_token)
        .bind(&notes)
        .bind(actor_id.as_uuid())
        .fetch_one(&mut *tx)
        .await?;

        let mut lines_out = Vec::with_capacity(resolved.len());
        for (lid, vid, sku, title, qty, unit_m, line_tot) in resolved {
            sqlx::query(
                r#"
                INSERT INTO draft_order_lines (
                    id, store_id, draft_order_id, variant_id, sku_snapshot,
                    title_snapshot, quantity, unit_amount_minor, line_total_minor
                ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
                "#,
            )
            .bind(lid)
            .bind(store_uuid)
            .bind(draft_id)
            .bind(vid.map(VariantId::as_uuid))
            .bind(&sku)
            .bind(&title)
            .bind(qty)
            .bind(unit_m)
            .bind(line_tot)
            .execute(&mut *tx)
            .await?;

            lines_out.push(DraftOrderLineView {
                id: lid,
                variant_id: vid,
                sku_snapshot: sku,
                title_snapshot: title,
                quantity: qty,
                unit_amount_minor: unit_m,
                line_total_minor: line_tot,
            });
        }

        PgAuditRepository::record_in_tx(
            &mut tx,
            &NewAuditEvent {
                store_id: Some(scope.store_id()),
                actor_type: AuditActorType::Staff,
                actor_id: actor_id.as_uuid().to_string(),
                action: "draft_order.created".to_string(),
                target_type: "draft_order".to_string(),
                target_id: draft_id.to_string(),
                request_id,
                ip_hash: None,
                metadata: serde_json::json!({
                    "draft_number": draft_number,
                    "sales_channel": channel,
                    "payment_method": payment_method,
                    "total_minor": total_minor,
                    "currency": input.currency.as_str(),
                }),
            },
        )
        .await?;
        tx.commit().await?;

        Ok(DraftOrderView {
            id: draft_id,
            store_id: scope.store_id(),
            draft_number,
            sales_channel: channel,
            customer_email: email,
            customer_name,
            customer_phone,
            shipping_address: shipping_addr,
            payment_method,
            currency: input.currency,
            subtotal_minor,
            discount_minor,
            shipping_minor,
            tax_minor,
            total_minor,
            status: "open".to_string(),
            converted_order_id: None,
            payment_link_token,
            notes,
            lines: lines_out,
            created_at,
            updated_at,
        })
    }

    pub async fn list_draft_orders(
        pool: &PgPool,
        scope: StoreScopeGuard,
        limit: i64,
    ) -> Result<Vec<DraftOrderView>, DomainError> {
        let store_uuid = scope.store_id().as_uuid();
        let rows: Vec<DraftOrderDbRow> = sqlx::query_as(
            r#"
            SELECT id, draft_number, sales_channel, customer_email, customer_name, customer_phone,
                   shipping_address_json, payment_method, trim(currency) AS currency,
                   subtotal_minor, discount_minor, shipping_minor, tax_minor, total_minor,
                   status, converted_order_id, payment_link_token, notes, created_at, updated_at
              FROM draft_orders
             WHERE store_id = $1
             ORDER BY created_at DESC
             LIMIT $2
            "#,
        )
        .bind(store_uuid)
        .bind(limit.clamp(1, 100))
        .fetch_all(pool)
        .await?;

        let mut out = Vec::with_capacity(rows.len());
        for r in rows {
            let currency: CurrencyCode = r.currency.parse()?;
            let lines = Self::load_lines(pool, store_uuid, r.id).await?;
            out.push(DraftOrderView {
                id: r.id,
                store_id: scope.store_id(),
                draft_number: r.draft_number,
                sales_channel: r.sales_channel,
                customer_email: r.customer_email,
                customer_name: r.customer_name,
                customer_phone: r.customer_phone,
                shipping_address: r.shipping_address_json,
                payment_method: r.payment_method,
                currency,
                subtotal_minor: r.subtotal_minor,
                discount_minor: r.discount_minor,
                shipping_minor: r.shipping_minor,
                tax_minor: r.tax_minor,
                total_minor: r.total_minor,
                status: r.status,
                converted_order_id: r.converted_order_id.map(OrderId::from_uuid),
                payment_link_token: r.payment_link_token,
                notes: r.notes,
                lines,
                created_at: r.created_at,
                updated_at: r.updated_at,
            });
        }
        Ok(out)
    }

    async fn load_lines(
        pool: &PgPool,
        store_uuid: Uuid,
        draft_id: Uuid,
    ) -> Result<Vec<DraftOrderLineView>, DomainError> {
        type LRow = (Uuid, Option<Uuid>, String, String, i32, i64, i64);
        let rows: Vec<LRow> = sqlx::query_as(
            r#"
            SELECT id, variant_id, sku_snapshot, title_snapshot, quantity, unit_amount_minor, line_total_minor
              FROM draft_order_lines
             WHERE store_id = $1 AND draft_order_id = $2
             ORDER BY created_at ASC
            "#,
        )
        .bind(store_uuid)
        .bind(draft_id)
        .fetch_all(pool)
        .await?;
        Ok(rows
            .into_iter()
            .map(
                |(id, vid, sku, title, qty, unit_m, tot_m)| DraftOrderLineView {
                    id,
                    variant_id: vid.map(VariantId::from_uuid),
                    sku_snapshot: sku,
                    title_snapshot: title,
                    quantity: qty,
                    unit_amount_minor: unit_m,
                    line_total_minor: tot_m,
                },
            )
            .collect())
    }

    /// Atomically converts an open Draft Order into a real `orders` + `order_lines` + `payment_intents`
    /// (plus `cod_reconciliations` when `payment_method == "cod"`) and records a durable workflow run.
    pub async fn convert_to_order(
        pool: &PgPool,
        scope: StoreScopeGuard,
        actor_id: UserId,
        request_id: RequestId,
        draft_id: Uuid,
    ) -> Result<DraftOrderView, DomainError> {
        let store_uuid = scope.store_id().as_uuid();
        let mut tx = pool.begin().await?;

        let row: Option<DraftOrderDbRow> = sqlx::query_as(
            r#"
            SELECT id, draft_number, sales_channel, customer_email, customer_name, customer_phone,
                   shipping_address_json, payment_method, trim(currency) AS currency,
                   subtotal_minor, discount_minor, shipping_minor, tax_minor, total_minor,
                   status, converted_order_id, payment_link_token, notes, created_at, updated_at
              FROM draft_orders
             WHERE store_id = $1 AND id = $2
               FOR UPDATE
            "#,
        )
        .bind(store_uuid)
        .bind(draft_id)
        .fetch_optional(&mut *tx)
        .await?;

        let d = row.ok_or_else(|| DomainError::NotFound {
            code: "DRAFT_ORDER_NOT_FOUND",
            message: format!("Draft order {draft_id} not found"),
        })?;
        if d.status != "open" && d.status != "invoice_sent" {
            return Err(DomainError::Conflict {
                code: "DRAFT_ORDER_NOT_CONVERTIBLE",
                message: format!("Draft order in status '{}' cannot be converted", d.status),
            });
        }
        let currency: CurrencyCode = d.currency.parse()?;

        type LRow = (Uuid, Option<Uuid>, String, String, i32, i64, i64);
        let dlines: Vec<LRow> = sqlx::query_as(
            "SELECT id, variant_id, sku_snapshot, title_snapshot, quantity, unit_amount_minor, line_total_minor FROM draft_order_lines WHERE store_id = $1 AND draft_order_id = $2 ORDER BY created_at ASC",
        )
        .bind(store_uuid)
        .bind(draft_id)
        .fetch_all(&mut *tx)
        .await?;

        let order_uuid = Uuid::new_v4();
        let order_number = format!(
            "ORD-{}",
            order_uuid.simple().to_string()[..10].to_ascii_uppercase()
        );
        let channel_id: Option<(Uuid,)> = sqlx::query_as(
            "SELECT id FROM sales_channels WHERE store_id = $1 ORDER BY created_at ASC LIMIT 1",
        )
        .bind(store_uuid)
        .fetch_optional(&mut *tx)
        .await?;
        let sales_channel_id = channel_id
            .map(|r| r.0)
            .ok_or_else(|| DomainError::Conflict {
                code: "SALES_CHANNEL_REQUIRED",
                message:
                    "Store must have at least one sales channel before converting draft orders"
                        .to_string(),
            })?;

        sqlx::query(
            r#"
            INSERT INTO orders (
                id, store_id, channel_id, order_number, customer_email, tax_inclusive,
                order_status, payment_status, fulfillment_status, return_status,
                currency, subtotal_minor, discount_minor, shipping_minor, tax_minor, total_minor,
                placed_at
            ) VALUES (
                $1, $2, $3, $4, $5, false,
                'placed', 'pending', 'unfulfilled', 'none',
                $6, $7, $8, $9, $10, $11,
                now()
            )
            "#,
        )
        .bind(order_uuid)
        .bind(store_uuid)
        .bind(sales_channel_id)
        .bind(&order_number)
        .bind(&d.customer_email)
        .bind(currency.as_str())
        .bind(d.subtotal_minor)
        .bind(d.discount_minor)
        .bind(d.shipping_minor)
        .bind(d.tax_minor)
        .bind(d.total_minor)
        .execute(&mut *tx)
        .await?;

        let mut lines_view = Vec::with_capacity(dlines.len());
        for (lid, vid, sku, title, qty, unit_m, tot_m) in dlines {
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
            .bind(&sku)
            .bind(&title)
            .bind(qty)
            .bind(unit_m)
            .bind(tot_m)
            .execute(&mut *tx)
            .await?;

            lines_view.push(DraftOrderLineView {
                id: lid,
                variant_id: vid.map(VariantId::from_uuid),
                sku_snapshot: sku,
                title_snapshot: title,
                quantity: qty,
                unit_amount_minor: unit_m,
                line_total_minor: tot_m,
            });
        }

        let provider_name = match d.payment_method.as_str() {
            "vnpay" => "vnpay_v1",
            "stripe" => "stripe_v1",
            _ => "manual_v1",
        };
        let pi_id = Uuid::new_v4();
        sqlx::query(
            r#"
            INSERT INTO payment_intents (
                id, store_id, order_id, provider, provider_account_ref,
                currency, amount_minor, status
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'created')
            "#,
        )
        .bind(pi_id)
        .bind(store_uuid)
        .bind(order_uuid)
        .bind(provider_name)
        .bind(format!("draft_{}", d.payment_method))
        .bind(currency.as_str())
        .bind(d.total_minor)
        .execute(&mut *tx)
        .await?;

        let mut steps = vec![
            (
                "validate_draft_order",
                "completed",
                serde_json::json!({ "draft_id": draft_id, "draft_number": d.draft_number }),
            ),
            (
                "create_order_snapshot",
                "completed",
                serde_json::json!({ "order_id": order_uuid, "order_number": order_number }),
            ),
            (
                "create_payment_intent",
                "completed",
                serde_json::json!({ "payment_intent_id": pi_id, "provider": provider_name }),
            ),
        ];

        if d.payment_method == "cod" {
            sqlx::query(
                r#"
                INSERT INTO cod_reconciliations (
                    id, store_id, order_id, carrier_code, currency,
                    expected_cod_minor, shipping_fee_minor, net_payout_minor, status
                ) VALUES ($1, $2, $3, 'manual', $4, $5, $6, $7, 'pending_collection')
                ON CONFLICT (store_id, order_id) DO NOTHING
                "#,
            )
            .bind(Uuid::new_v4())
            .bind(store_uuid)
            .bind(order_uuid)
            .bind(currency.as_str())
            .bind(d.total_minor)
            .bind(d.shipping_minor)
            .bind(d.total_minor.saturating_sub(d.shipping_minor))
            .execute(&mut *tx)
            .await?;

            steps.push((
                "init_cod_reconciliation",
                "completed",
                serde_json::json!({ "expected_cod_minor": d.total_minor }),
            ));
        }

        let updated_at: DateTime<Utc> = sqlx::query_scalar(
            "UPDATE draft_orders SET status = 'completed', converted_order_id = $1, updated_at = now() WHERE store_id = $2 AND id = $3 RETURNING updated_at",
        )
        .bind(order_uuid)
        .bind(store_uuid)
        .bind(draft_id)
        .fetch_one(&mut *tx)
        .await?;

        steps.push((
            "mark_draft_completed",
            "completed",
            serde_json::json!({ "status": "completed" }),
        ));

        let _wf_id = PgWorkflowRunRepository::record_completed_in_tx(
            &mut tx,
            store_uuid,
            Some(actor_id),
            "draft_order.convert",
            Some(&draft_id.to_string()),
            &serde_json::json!({ "draft_id": draft_id, "payment_method": d.payment_method }),
            &serde_json::json!({ "order_id": order_uuid, "order_number": order_number }),
            &steps,
        )
        .await?;

        PgAuditRepository::record_in_tx(
            &mut tx,
            &NewAuditEvent {
                store_id: Some(scope.store_id()),
                actor_type: AuditActorType::Staff,
                actor_id: actor_id.as_uuid().to_string(),
                action: "draft_order.converted".to_string(),
                target_type: "draft_order".to_string(),
                target_id: draft_id.to_string(),
                request_id,
                ip_hash: None,
                metadata: serde_json::json!({
                    "order_id": order_uuid,
                    "order_number": order_number,
                    "total_minor": d.total_minor,
                }),
            },
        )
        .await?;
        tx.commit().await?;

        Ok(DraftOrderView {
            id: draft_id,
            store_id: scope.store_id(),
            draft_number: d.draft_number,
            sales_channel: d.sales_channel,
            customer_email: d.customer_email,
            customer_name: d.customer_name,
            customer_phone: d.customer_phone,
            shipping_address: d.shipping_address_json,
            payment_method: d.payment_method,
            currency,
            subtotal_minor: d.subtotal_minor,
            discount_minor: d.discount_minor,
            shipping_minor: d.shipping_minor,
            tax_minor: d.tax_minor,
            total_minor: d.total_minor,
            status: "completed".to_string(),
            converted_order_id: Some(OrderId::from_uuid(order_uuid)),
            payment_link_token: d.payment_link_token,
            notes: d.notes,
            lines: lines_view,
            created_at: d.created_at,
            updated_at,
        })
    }
}

// =============================================================================
// 3. ORDER EDITS & ORDER EXCHANGES (POST-ORDER WORKFLOWS)
// =============================================================================

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OrderEditView {
    pub id: Uuid,
    pub store_id: StoreId,
    pub order_id: OrderId,
    pub edit_type: String,
    pub reason: String,
    pub currency: CurrencyCode,
    pub previous_total_minor: i64,
    pub new_total_minor: i64,
    pub delta_minor: i64,
    pub changes: serde_json::Value,
    pub status: String,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct ApplyOrderEditInput {
    pub edit_type: String,
    pub reason: String,
    pub delta_minor: i64,
    pub add_sku: Option<String>,
    pub add_name: Option<String>,
    pub add_variant_id: Option<VariantId>,
    pub add_quantity: Option<i32>,
    pub add_unit_amount_minor: Option<i64>,
}

pub struct PgOrderEditRepository;

impl PgOrderEditRepository {
    pub async fn apply_edit(
        pool: &PgPool,
        scope: StoreScopeGuard,
        actor_id: UserId,
        request_id: RequestId,
        order_id: OrderId,
        input: &ApplyOrderEditInput,
    ) -> Result<OrderEditView, DomainError> {
        let edit_type = input.edit_type.trim().to_ascii_lowercase();
        if !matches!(
            edit_type.as_str(),
            "add_line"
                | "update_quantity"
                | "remove_line"
                | "update_shipping"
                | "discount_adjustment"
        ) {
            return Err(DomainError::Validation {
                code: "INVALID_ORDER_EDIT_TYPE",
                message: format!("Unsupported edit_type '{edit_type}'"),
            });
        }

        let store_uuid = scope.store_id().as_uuid();
        let mut tx = pool.begin().await?;

        type OrdRow = (String, String, String, i64, i64, i64, i64);
        let row: Option<OrdRow> = sqlx::query_as(
            r#"
            SELECT order_status, fulfillment_status, trim(currency),
                   subtotal_minor, discount_minor, shipping_minor, total_minor
              FROM orders
             WHERE store_id = $1 AND id = $2
               FOR UPDATE
            "#,
        )
        .bind(store_uuid)
        .bind(order_id.as_uuid())
        .fetch_optional(&mut *tx)
        .await?;

        let (ord_status, ful_status, ccy_str, sub_m, disc_m, ship_m, prev_total) =
            row.ok_or_else(|| DomainError::NotFound {
                code: "ORDER_NOT_FOUND",
                message: format!("Order {order_id} not found"),
            })?;
        if ord_status == "cancelled" || ful_status == "fulfilled" {
            return Err(DomainError::Conflict {
                code: "ORDER_NOT_EDITABLE",
                message: format!(
                    "Order with status '{ord_status}' and fulfillment '{ful_status}' cannot be edited"
                ),
            });
        }
        let currency: CurrencyCode = ccy_str.parse()?;

        let mut computed_delta = input.delta_minor;
        let mut changes = serde_json::json!({
            "edit_type": edit_type,
            "reason": input.reason.trim(),
        });

        if edit_type == "add_line" {
            let qty = input.add_quantity.unwrap_or(1);
            let unit_m = input.add_unit_amount_minor.unwrap_or(0);
            if qty <= 0 || unit_m < 0 {
                return Err(DomainError::Validation {
                    code: "INVALID_ADD_LINE_PARAMS",
                    message: "add_quantity must be > 0 and add_unit_amount_minor >= 0".to_string(),
                });
            }
            let line_total = i64::from(qty)
                .checked_mul(unit_m)
                .ok_or(DomainError::ArithmeticOverflow)?;
            computed_delta = line_total;
            let sku = input
                .add_sku
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or("ADDED-ITEM")
                .to_string();
            let name = input
                .add_name
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or("Added Order Line")
                .to_string();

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
            .bind(order_id.as_uuid())
            .bind(input.add_variant_id.map(VariantId::as_uuid))
            .bind(&sku)
            .bind(&name)
            .bind(qty)
            .bind(unit_m)
            .bind(line_total)
            .execute(&mut *tx)
            .await?;

            changes["added_line"] = serde_json::json!({
                "sku": sku,
                "name": name,
                "quantity": qty,
                "unit_amount_minor": unit_m,
                "line_total_minor": line_total,
            });
        }

        let new_total = prev_total
            .checked_add(computed_delta)
            .ok_or(DomainError::ArithmeticOverflow)?;
        if new_total < 0 {
            return Err(DomainError::Validation {
                code: "NEGATIVE_ORDER_TOTAL",
                message: "Order edit cannot reduce total below 0".to_string(),
            });
        }

        // Record immutable financial ledger adjustment when delta != 0
        if computed_delta != 0 {
            sqlx::query(
                r#"
                INSERT INTO order_adjustments (
                    id, store_id, order_id, reason, amount_delta_minor, tax_delta_minor, created_by
                ) VALUES ($1, $2, $3, $4, $5, 0, $6)
                "#,
            )
            .bind(Uuid::new_v4())
            .bind(store_uuid)
            .bind(order_id.as_uuid())
            .bind(if input.reason.trim().is_empty() {
                format!("Order edit ({edit_type})")
            } else {
                input.reason.trim().to_string()
            })
            .bind(computed_delta)
            .bind(actor_id.as_uuid())
            .execute(&mut *tx)
            .await?;
        }

        let (next_sub, next_disc, next_ship) = match edit_type.as_str() {
            "add_line" | "update_quantity" | "remove_line" => {
                (sub_m + computed_delta, disc_m, ship_m)
            }
            "update_shipping" => (sub_m, disc_m, ship_m + computed_delta),
            "discount_adjustment" => (sub_m, disc_m - computed_delta, ship_m),
            _ => (sub_m, disc_m, ship_m),
        };
        if next_sub < 0 || next_disc < 0 || next_ship < 0 {
            return Err(DomainError::Validation {
                code: "INVALID_ORDER_EDIT_DELTA",
                message:
                    "Order edit would produce a negative subtotal, discount, or shipping total"
                        .to_string(),
            });
        }

        sqlx::query(
            r#"
            UPDATE orders
               SET subtotal_minor = $1,
                   discount_minor = $2,
                   shipping_minor = $3,
                   total_minor = $4,
                   updated_at = now()
             WHERE store_id = $5 AND id = $6
            "#,
        )
        .bind(next_sub)
        .bind(next_disc)
        .bind(next_ship)
        .bind(new_total)
        .bind(store_uuid)
        .bind(order_id.as_uuid())
        .execute(&mut *tx)
        .await?;

        let edit_id = Uuid::new_v4();
        let created_at: DateTime<Utc> = sqlx::query_scalar(
            r#"
            INSERT INTO order_edits (
                id, store_id, order_id, edit_type, reason, currency,
                previous_total_minor, new_total_minor, delta_minor, changes_json,
                status, applied_by
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'applied', $11)
            RETURNING created_at
            "#,
        )
        .bind(edit_id)
        .bind(store_uuid)
        .bind(order_id.as_uuid())
        .bind(&edit_type)
        .bind(input.reason.trim())
        .bind(currency.as_str())
        .bind(prev_total)
        .bind(new_total)
        .bind(computed_delta)
        .bind(&changes)
        .bind(actor_id.as_uuid())
        .fetch_one(&mut *tx)
        .await?;

        let _ = PgWorkflowRunRepository::record_completed_in_tx(
            &mut tx,
            store_uuid,
            Some(actor_id),
            "order.edit",
            Some(&edit_id.to_string()),
            &changes,
            &serde_json::json!({
                "order_id": order_id,
                "previous_total_minor": prev_total,
                "new_total_minor": new_total,
                "delta_minor": computed_delta,
            }),
            &[
                (
                    "lock_order",
                    "completed",
                    serde_json::json!({ "order_id": order_id }),
                ),
                (
                    "record_adjustment",
                    "completed",
                    serde_json::json!({ "delta_minor": computed_delta }),
                ),
                (
                    "update_order_totals",
                    "completed",
                    serde_json::json!({ "new_total_minor": new_total }),
                ),
            ],
        )
        .await?;

        PgAuditRepository::record_in_tx(
            &mut tx,
            &NewAuditEvent {
                store_id: Some(scope.store_id()),
                actor_type: AuditActorType::Staff,
                actor_id: actor_id.as_uuid().to_string(),
                action: "order.edited".to_string(),
                target_type: "order".to_string(),
                target_id: order_id.to_string(),
                request_id,
                ip_hash: None,
                metadata: serde_json::json!({
                    "edit_id": edit_id,
                    "edit_type": edit_type,
                    "delta_minor": computed_delta,
                    "new_total_minor": new_total,
                }),
            },
        )
        .await?;
        tx.commit().await?;

        Ok(OrderEditView {
            id: edit_id,
            store_id: scope.store_id(),
            order_id,
            edit_type,
            reason: input.reason.trim().to_string(),
            currency,
            previous_total_minor: prev_total,
            new_total_minor: new_total,
            delta_minor: computed_delta,
            changes,
            status: "applied".to_string(),
            created_at,
        })
    }

    pub async fn list_edits_for_order(
        pool: &PgPool,
        scope: StoreScopeGuard,
        order_id: OrderId,
    ) -> Result<Vec<OrderEditView>, DomainError> {
        let store_uuid = scope.store_id().as_uuid();
        type Row = (
            Uuid,
            String,
            String,
            String,
            i64,
            i64,
            i64,
            serde_json::Value,
            String,
            DateTime<Utc>,
        );
        let rows: Vec<Row> = sqlx::query_as(
            r#"
            SELECT id, edit_type, reason, trim(currency), previous_total_minor,
                   new_total_minor, delta_minor, changes_json, status, created_at
              FROM order_edits
             WHERE store_id = $1 AND order_id = $2
             ORDER BY created_at DESC
            "#,
        )
        .bind(store_uuid)
        .bind(order_id.as_uuid())
        .fetch_all(pool)
        .await?;

        let mut out = Vec::with_capacity(rows.len());
        for r in rows {
            out.push(OrderEditView {
                id: r.0,
                store_id: scope.store_id(),
                order_id,
                edit_type: r.1,
                reason: r.2,
                currency: r.3.parse()?,
                previous_total_minor: r.4,
                new_total_minor: r.5,
                delta_minor: r.6,
                changes: r.7,
                status: r.8,
                created_at: r.9,
            });
        }
        Ok(out)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ExchangeItemSpec {
    pub sku: String,
    pub title: String,
    pub quantity: i32,
    pub unit_amount_minor: i64,
}

#[derive(Debug, Clone, Deserialize)]
pub struct CreateOrderExchangeInput {
    pub reason: String,
    pub return_items: Vec<ExchangeItemSpec>,
    pub outbound_items: Vec<ExchangeItemSpec>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OrderExchangeView {
    pub id: Uuid,
    pub store_id: StoreId,
    pub order_id: OrderId,
    pub exchange_number: String,
    pub reason: String,
    pub currency: CurrencyCode,
    pub return_items: Vec<ExchangeItemSpec>,
    pub outbound_items: Vec<ExchangeItemSpec>,
    pub return_total_minor: i64,
    pub outbound_total_minor: i64,
    pub difference_minor: i64,
    pub settlement_direction: String,
    pub status: String,
    pub created_at: DateTime<Utc>,
}

pub struct PgOrderExchangeRepository;

impl PgOrderExchangeRepository {
    pub async fn create_exchange(
        pool: &PgPool,
        scope: StoreScopeGuard,
        actor_id: UserId,
        request_id: RequestId,
        order_id: OrderId,
        input: &CreateOrderExchangeInput,
    ) -> Result<OrderExchangeView, DomainError> {
        if input.return_items.is_empty() || input.outbound_items.is_empty() {
            return Err(DomainError::Validation {
                code: "EMPTY_EXCHANGE_ITEMS",
                message: "Order exchange requires at least one return item and one outbound item"
                    .to_string(),
            });
        }

        let mut return_total = 0_i64;
        for item in &input.return_items {
            if item.quantity <= 0 || item.unit_amount_minor < 0 {
                return Err(DomainError::Validation {
                    code: "INVALID_EXCHANGE_ITEM",
                    message: "Exchange item quantity must be > 0 and price >= 0".to_string(),
                });
            }
            return_total = return_total
                .checked_add(
                    i64::from(item.quantity)
                        .checked_mul(item.unit_amount_minor)
                        .ok_or(DomainError::ArithmeticOverflow)?,
                )
                .ok_or(DomainError::ArithmeticOverflow)?;
        }

        let mut outbound_total = 0_i64;
        for item in &input.outbound_items {
            if item.quantity <= 0 || item.unit_amount_minor < 0 {
                return Err(DomainError::Validation {
                    code: "INVALID_EXCHANGE_ITEM",
                    message: "Exchange item quantity must be > 0 and price >= 0".to_string(),
                });
            }
            outbound_total = outbound_total
                .checked_add(
                    i64::from(item.quantity)
                        .checked_mul(item.unit_amount_minor)
                        .ok_or(DomainError::ArithmeticOverflow)?,
                )
                .ok_or(DomainError::ArithmeticOverflow)?;
        }

        let diff = outbound_total
            .checked_sub(return_total)
            .ok_or(DomainError::ArithmeticOverflow)?;
        let direction = if diff > 0 {
            "collect_additional"
        } else if diff < 0 {
            "refund_customer"
        } else {
            "even"
        };

        let store_uuid = scope.store_id().as_uuid();
        let mut tx = pool.begin().await?;
        let ord_ccy: Option<(String,)> =
            sqlx::query_as("SELECT trim(currency) FROM orders WHERE store_id = $1 AND id = $2")
                .bind(store_uuid)
                .bind(order_id.as_uuid())
                .fetch_optional(&mut *tx)
                .await?;
        let (ccy_str,) = ord_ccy.ok_or_else(|| DomainError::NotFound {
            code: "ORDER_NOT_FOUND",
            message: format!("Order {order_id} not found"),
        })?;
        let currency: CurrencyCode = ccy_str.parse()?;

        let ex_id = Uuid::new_v4();
        let ex_num = format!(
            "EXC-{}",
            ex_id.simple().to_string()[..10].to_ascii_uppercase()
        );
        let ret_json = serde_json::to_value(&input.return_items).unwrap_or_default();
        let out_json = serde_json::to_value(&input.outbound_items).unwrap_or_default();

        let created_at: DateTime<Utc> = sqlx::query_scalar(
            r#"
            INSERT INTO order_exchanges (
                id, store_id, order_id, exchange_number, reason, currency,
                return_items_json, outbound_items_json, return_total_minor, outbound_total_minor,
                difference_minor, settlement_direction, status, created_by
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 'approved', $13)
            RETURNING created_at
            "#,
        )
        .bind(ex_id)
        .bind(store_uuid)
        .bind(order_id.as_uuid())
        .bind(&ex_num)
        .bind(input.reason.trim())
        .bind(currency.as_str())
        .bind(&ret_json)
        .bind(&out_json)
        .bind(return_total)
        .bind(outbound_total)
        .bind(diff)
        .bind(direction)
        .bind(actor_id.as_uuid())
        .fetch_one(&mut *tx)
        .await?;

        let _ = PgWorkflowRunRepository::record_completed_in_tx(
            &mut tx,
            store_uuid,
            Some(actor_id),
            "order.exchange",
            Some(&ex_id.to_string()),
            &serde_json::json!({ "order_id": order_id, "reason": input.reason }),
            &serde_json::json!({
                "exchange_id": ex_id,
                "exchange_number": ex_num,
                "difference_minor": diff,
                "settlement_direction": direction,
            }),
            &[
                ("validate_exchange_items", "completed", serde_json::json!({ "return_total": return_total, "outbound_total": outbound_total })),
                ("create_exchange_record", "completed", serde_json::json!({ "exchange_number": ex_num })),
            ],
        )
        .await?;

        PgAuditRepository::record_in_tx(
            &mut tx,
            &NewAuditEvent {
                store_id: Some(scope.store_id()),
                actor_type: AuditActorType::Staff,
                actor_id: actor_id.as_uuid().to_string(),
                action: "order.exchange.created".to_string(),
                target_type: "order_exchange".to_string(),
                target_id: ex_id.to_string(),
                request_id,
                ip_hash: None,
                metadata: serde_json::json!({
                    "order_id": order_id,
                    "exchange_number": ex_num,
                    "difference_minor": diff,
                    "settlement_direction": direction,
                }),
            },
        )
        .await?;
        tx.commit().await?;

        Ok(OrderExchangeView {
            id: ex_id,
            store_id: scope.store_id(),
            order_id,
            exchange_number: ex_num,
            reason: input.reason.trim().to_string(),
            currency,
            return_items: input.return_items.clone(),
            outbound_items: input.outbound_items.clone(),
            return_total_minor: return_total,
            outbound_total_minor: outbound_total,
            difference_minor: diff,
            settlement_direction: direction.to_string(),
            status: "approved".to_string(),
            created_at,
        })
    }

    pub async fn list_exchanges_for_order(
        pool: &PgPool,
        scope: StoreScopeGuard,
        order_id: OrderId,
    ) -> Result<Vec<OrderExchangeView>, DomainError> {
        let store_uuid = scope.store_id().as_uuid();
        type Row = (
            Uuid,
            String,
            String,
            String,
            serde_json::Value,
            serde_json::Value,
            i64,
            i64,
            i64,
            String,
            String,
            DateTime<Utc>,
        );
        let rows: Vec<Row> = sqlx::query_as(
            r#"
            SELECT id, exchange_number, reason, trim(currency),
                   return_items_json, outbound_items_json, return_total_minor, outbound_total_minor,
                   difference_minor, settlement_direction, status, created_at
              FROM order_exchanges
             WHERE store_id = $1 AND order_id = $2
             ORDER BY created_at DESC
            "#,
        )
        .bind(store_uuid)
        .bind(order_id.as_uuid())
        .fetch_all(pool)
        .await?;

        let mut out = Vec::with_capacity(rows.len());
        for r in rows {
            out.push(OrderExchangeView {
                id: r.0,
                store_id: scope.store_id(),
                order_id,
                exchange_number: r.1,
                reason: r.2,
                currency: r.3.parse()?,
                return_items: serde_json::from_value(r.4).unwrap_or_default(),
                outbound_items: serde_json::from_value(r.5).unwrap_or_default(),
                return_total_minor: r.6,
                outbound_total_minor: r.7,
                difference_minor: r.8,
                settlement_direction: r.9,
                status: r.10,
                created_at: r.11,
            });
        }
        Ok(out)
    }
}

// =============================================================================
// 4. COD RECONCILIATION & CUSTOMER COD RISK SCORING (VN / SEA)
// =============================================================================

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CodReconciliationView {
    pub id: Uuid,
    pub store_id: StoreId,
    pub order_id: OrderId,
    pub order_number: String,
    pub customer_email: String,
    pub carrier_code: String,
    pub tracking_code: String,
    pub currency: CurrencyCode,
    pub expected_cod_minor: i64,
    pub collected_cod_minor: i64,
    pub shipping_fee_minor: i64,
    pub net_payout_minor: i64,
    pub status: String,
    pub payout_reference: Option<String>,
    pub reconciled_at: Option<DateTime<Utc>>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct ReconcileCodInput {
    pub carrier_code: Option<String>,
    pub tracking_code: Option<String>,
    pub collected_cod_minor: i64,
    pub shipping_fee_minor: i64,
    pub status: String,
    pub payout_reference: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CustomerCodRiskView {
    pub customer_email: String,
    pub total_orders: i64,
    pub cancelled_or_returned_orders: i64,
    pub threshold: i32,
    pub risk_level: String,
    pub recommend_prepay_vietqr: bool,
}

pub struct PgCodReconciliationRepository;

impl PgCodReconciliationRepository {
    pub async fn list_reconciliations(
        pool: &PgPool,
        scope: StoreScopeGuard,
        limit: i64,
    ) -> Result<Vec<CodReconciliationView>, DomainError> {
        let store_uuid = scope.store_id().as_uuid();
        type Row = (
            Uuid,
            Uuid,
            String,
            String,
            String,
            String,
            String,
            i64,
            i64,
            i64,
            i64,
            String,
            Option<String>,
            Option<DateTime<Utc>>,
            DateTime<Utc>,
        );
        let rows: Vec<Row> = sqlx::query_as(
            r#"
            SELECT c.id, c.order_id, o.order_number, o.customer_email, c.carrier_code,
                   c.tracking_code, trim(c.currency), c.expected_cod_minor, c.collected_cod_minor,
                   c.shipping_fee_minor, c.net_payout_minor, c.status, c.payout_reference,
                   c.reconciled_at, c.updated_at
              FROM cod_reconciliations c
              JOIN orders o ON o.store_id = c.store_id AND o.id = c.order_id
             WHERE c.store_id = $1
             ORDER BY c.updated_at DESC
             LIMIT $2
            "#,
        )
        .bind(store_uuid)
        .bind(limit.clamp(1, 200))
        .fetch_all(pool)
        .await?;

        let mut out = Vec::with_capacity(rows.len());
        for r in rows {
            out.push(CodReconciliationView {
                id: r.0,
                store_id: scope.store_id(),
                order_id: OrderId::from_uuid(r.1),
                order_number: r.2,
                customer_email: r.3,
                carrier_code: r.4,
                tracking_code: r.5,
                currency: r.6.parse()?,
                expected_cod_minor: r.7,
                collected_cod_minor: r.8,
                shipping_fee_minor: r.9,
                net_payout_minor: r.10,
                status: r.11,
                payout_reference: r.12,
                reconciled_at: r.13,
                updated_at: r.14,
            });
        }
        Ok(out)
    }

    pub async fn reconcile_order_cod(
        pool: &PgPool,
        scope: StoreScopeGuard,
        actor_id: UserId,
        request_id: RequestId,
        order_id: OrderId,
        input: &ReconcileCodInput,
    ) -> Result<CodReconciliationView, DomainError> {
        let status = input.status.trim().to_ascii_lowercase();
        if !matches!(
            status.as_str(),
            "pending_collection"
                | "collected_by_carrier"
                | "reconciled"
                | "disputed"
                | "returned_to_sender"
        ) {
            return Err(DomainError::Validation {
                code: "INVALID_COD_STATUS",
                message: format!("Unsupported COD status '{status}'"),
            });
        }
        if input.collected_cod_minor < 0 || input.shipping_fee_minor < 0 {
            return Err(DomainError::Validation {
                code: "INVALID_COD_AMOUNTS",
                message: "collected_cod_minor and shipping_fee_minor must be >= 0".to_string(),
            });
        }

        let store_uuid = scope.store_id().as_uuid();
        let mut tx = pool.begin().await?;
        let ord: Option<(String, String, String, i64)> = sqlx::query_as(
            "SELECT order_number, customer_email, trim(currency), total_minor FROM orders WHERE store_id = $1 AND id = $2 FOR UPDATE",
        )
        .bind(store_uuid)
        .bind(order_id.as_uuid())
        .fetch_optional(&mut *tx)
        .await?;
        let (order_number, customer_email, ccy_str, expected_cod) =
            ord.ok_or_else(|| DomainError::NotFound {
                code: "ORDER_NOT_FOUND",
                message: format!("Order {order_id} not found"),
            })?;
        let currency: CurrencyCode = ccy_str.parse()?;
        let carrier_code = input
            .carrier_code
            .as_deref()
            .unwrap_or("manual")
            .trim()
            .to_ascii_lowercase();
        let tracking_code = input
            .tracking_code
            .as_deref()
            .unwrap_or("")
            .trim()
            .to_string();
        let net_payout = input.collected_cod_minor - input.shipping_fee_minor;
        let is_reconciled = status == "reconciled";

        let (rec_id, rec_at, updated_at): (Uuid, Option<DateTime<Utc>>, DateTime<Utc>) =
            sqlx::query_as(
                r#"
                INSERT INTO cod_reconciliations (
                    id, store_id, order_id, carrier_code, tracking_code, currency,
                    expected_cod_minor, collected_cod_minor, shipping_fee_minor, net_payout_minor,
                    status, payout_reference, reconciled_at, updated_at
                ) VALUES (
                    $1, $2, $3, $4, $5, $6,
                    $7, $8, $9, $10,
                    $11, $12, CASE WHEN $13 THEN now() ELSE NULL END, now()
                )
                ON CONFLICT (store_id, order_id) DO UPDATE SET
                    carrier_code = EXCLUDED.carrier_code,
                    tracking_code = CASE WHEN EXCLUDED.tracking_code <> '' THEN EXCLUDED.tracking_code ELSE cod_reconciliations.tracking_code END,
                    collected_cod_minor = EXCLUDED.collected_cod_minor,
                    shipping_fee_minor = EXCLUDED.shipping_fee_minor,
                    net_payout_minor = EXCLUDED.net_payout_minor,
                    status = EXCLUDED.status,
                    payout_reference = COALESCE(EXCLUDED.payout_reference, cod_reconciliations.payout_reference),
                    reconciled_at = CASE WHEN $13 THEN COALESCE(cod_reconciliations.reconciled_at, now()) ELSE cod_reconciliations.reconciled_at END,
                    updated_at = now()
                RETURNING id, reconciled_at, updated_at
                "#,
            )
            .bind(Uuid::new_v4())
            .bind(store_uuid)
            .bind(order_id.as_uuid())
            .bind(&carrier_code)
            .bind(&tracking_code)
            .bind(currency.as_str())
            .bind(expected_cod)
            .bind(input.collected_cod_minor)
            .bind(input.shipping_fee_minor)
            .bind(net_payout)
            .bind(&status)
            .bind(input.payout_reference.as_deref())
            .bind(is_reconciled)
            .fetch_one(&mut *tx)
            .await?;

        if is_reconciled && input.collected_cod_minor >= expected_cod {
            sqlx::query(
                "UPDATE orders SET payment_status = 'paid', updated_at = now() WHERE store_id = $1 AND id = $2 AND payment_status = 'pending'",
            )
            .bind(store_uuid)
            .bind(order_id.as_uuid())
            .execute(&mut *tx)
            .await?;
        }

        PgAuditRepository::record_in_tx(
            &mut tx,
            &NewAuditEvent {
                store_id: Some(scope.store_id()),
                actor_type: AuditActorType::Staff,
                actor_id: actor_id.as_uuid().to_string(),
                action: "cod.reconciliation.updated".to_string(),
                target_type: "order".to_string(),
                target_id: order_id.to_string(),
                request_id,
                ip_hash: None,
                metadata: serde_json::json!({
                    "status": status,
                    "collected_cod_minor": input.collected_cod_minor,
                    "net_payout_minor": net_payout,
                }),
            },
        )
        .await?;
        tx.commit().await?;

        Ok(CodReconciliationView {
            id: rec_id,
            store_id: scope.store_id(),
            order_id,
            order_number,
            customer_email,
            carrier_code,
            tracking_code,
            currency,
            expected_cod_minor: expected_cod,
            collected_cod_minor: input.collected_cod_minor,
            shipping_fee_minor: input.shipping_fee_minor,
            net_payout_minor: net_payout,
            status,
            payout_reference: input.payout_reference.clone(),
            reconciled_at: rec_at,
            updated_at,
        })
    }

    pub async fn evaluate_customer_cod_risk(
        pool: &PgPool,
        scope: StoreScopeGuard,
        customer_email: &str,
    ) -> Result<CustomerCodRiskView, DomainError> {
        let store_uuid = scope.store_id().as_uuid();
        let email = customer_email.trim().to_ascii_lowercase();
        let prefs = PgStoreUiPreferencesRepository::get_preferences(pool, scope).await?;

        let (total_orders, risky_orders): (i64, i64) = sqlx::query_as(
            r#"
            SELECT COUNT(*)::bigint AS total_cnt,
                   COUNT(*) FILTER (
                       WHERE order_status = 'cancelled'
                          OR return_status IN ('partially_returned', 'returned')
                   )::bigint AS risky_cnt
              FROM orders
             WHERE store_id = $1 AND lower(customer_email) = $2
            "#,
        )
        .bind(store_uuid)
        .bind(&email)
        .fetch_one(pool)
        .await?;

        let threshold = i64::from(prefs.cod_risk_return_threshold);
        let risk_level = if risky_orders >= threshold {
            "high"
        } else if risky_orders > 0 {
            "medium"
        } else {
            "low"
        };

        Ok(CustomerCodRiskView {
            customer_email: email,
            total_orders,
            cancelled_or_returned_orders: risky_orders,
            threshold: prefs.cod_risk_return_threshold,
            risk_level: risk_level.to_string(),
            recommend_prepay_vietqr: risky_orders >= threshold,
        })
    }
}

// =============================================================================
// 5. BILINGUAL STORE UI PREFERENCES (EN/VI + SIMPLE MODE + SEA COUNTRY PACKS)
// =============================================================================

const ALLOWED_SEA_PACKS: &[&str] = &["VN", "TH", "ID", "SG", "MY", "PH"];

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StoreUiPreferencesView {
    pub store_id: StoreId,
    pub admin_locale: String,
    pub storefront_default_locale: String,
    pub simple_mode: bool,
    pub active_country_packs: Vec<String>,
    pub cod_risk_return_threshold: i32,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct UpsertStoreUiPreferencesInput {
    pub admin_locale: String,
    pub storefront_default_locale: String,
    pub simple_mode: bool,
    pub active_country_packs: Vec<String>,
    pub cod_risk_return_threshold: Option<i32>,
}

pub struct PgStoreUiPreferencesRepository;

impl PgStoreUiPreferencesRepository {
    pub async fn get_preferences(
        pool: &PgPool,
        scope: StoreScopeGuard,
    ) -> Result<StoreUiPreferencesView, DomainError> {
        let store_uuid = scope.store_id().as_uuid();
        type Row = (String, String, bool, Vec<String>, i32, DateTime<Utc>);
        let row: Option<Row> = sqlx::query_as(
            r#"
            SELECT admin_locale, storefront_default_locale, simple_mode,
                   active_country_packs, cod_risk_return_threshold, updated_at
              FROM store_ui_preferences
             WHERE store_id = $1
            "#,
        )
        .bind(store_uuid)
        .fetch_optional(pool)
        .await?;

        match row {
            Some((al, sl, sm, packs, thr, ua)) => Ok(StoreUiPreferencesView {
                store_id: scope.store_id(),
                admin_locale: al,
                storefront_default_locale: sl,
                simple_mode: sm,
                active_country_packs: packs,
                cod_risk_return_threshold: thr,
                updated_at: ua,
            }),
            None => Ok(StoreUiPreferencesView {
                store_id: scope.store_id(),
                admin_locale: "vi-VN".to_string(),
                storefront_default_locale: "vi-VN".to_string(),
                simple_mode: true,
                active_country_packs: vec!["VN".to_string()],
                cod_risk_return_threshold: 2,
                updated_at: Utc::now(),
            }),
        }
    }

    pub async fn upsert_preferences(
        pool: &PgPool,
        scope: StoreScopeGuard,
        actor_id: UserId,
        request_id: RequestId,
        input: &UpsertStoreUiPreferencesInput,
    ) -> Result<StoreUiPreferencesView, DomainError> {
        let al = input.admin_locale.trim();
        let sl = input.storefront_default_locale.trim();
        if !matches!(al, "en-US" | "vi-VN") || !matches!(sl, "en-US" | "vi-VN") {
            return Err(DomainError::Validation {
                code: "INVALID_UI_LOCALE",
                message: "Default bilingual locales must be 'en-US' or 'vi-VN'".to_string(),
            });
        }
        let mut packs: Vec<String> = input
            .active_country_packs
            .iter()
            .map(|p| p.trim().to_ascii_uppercase())
            .filter(|p| ALLOWED_SEA_PACKS.contains(&p.as_str()))
            .collect();
        packs.sort();
        packs.dedup();
        if packs.is_empty() {
            packs.push("VN".to_string());
        }
        let thr = input.cod_risk_return_threshold.unwrap_or(2).clamp(1, 20);
        let store_uuid = scope.store_id().as_uuid();

        let mut tx = pool.begin().await?;
        let updated_at: DateTime<Utc> = sqlx::query_scalar(
            r#"
            INSERT INTO store_ui_preferences (
                store_id, admin_locale, storefront_default_locale, simple_mode,
                active_country_packs, cod_risk_return_threshold, updated_by, updated_at
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, now())
            ON CONFLICT (store_id) DO UPDATE SET
                admin_locale = EXCLUDED.admin_locale,
                storefront_default_locale = EXCLUDED.storefront_default_locale,
                simple_mode = EXCLUDED.simple_mode,
                active_country_packs = EXCLUDED.active_country_packs,
                cod_risk_return_threshold = EXCLUDED.cod_risk_return_threshold,
                updated_by = EXCLUDED.updated_by,
                updated_at = now()
            RETURNING updated_at
            "#,
        )
        .bind(store_uuid)
        .bind(al)
        .bind(sl)
        .bind(input.simple_mode)
        .bind(&packs)
        .bind(thr)
        .bind(actor_id.as_uuid())
        .fetch_one(&mut *tx)
        .await?;

        PgAuditRepository::record_in_tx(
            &mut tx,
            &NewAuditEvent {
                store_id: Some(scope.store_id()),
                actor_type: AuditActorType::Staff,
                actor_id: actor_id.as_uuid().to_string(),
                action: "store.ui_preferences.updated".to_string(),
                target_type: "store".to_string(),
                target_id: store_uuid.to_string(),
                request_id,
                ip_hash: None,
                metadata: serde_json::json!({
                    "admin_locale": al,
                    "storefront_default_locale": sl,
                    "simple_mode": input.simple_mode,
                    "active_country_packs": packs,
                }),
            },
        )
        .await?;
        tx.commit().await?;

        Ok(StoreUiPreferencesView {
            store_id: scope.store_id(),
            admin_locale: al.to_string(),
            storefront_default_locale: sl.to_string(),
            simple_mode: input.simple_mode,
            active_country_packs: packs,
            cod_risk_return_threshold: thr,
            updated_at,
        })
    }
}
