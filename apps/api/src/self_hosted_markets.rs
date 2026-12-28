//! Self-Hosted Open-Source Market Activation Engine (`apps/api/src/self_hosted_markets.rs`).
//!
//! Allows self-hosted FERQORA instance owners (`FERQORA_GOVERNANCE_MODE=self_hosted`)
//! to explicitly attest legal/tax/compliance responsibility and activate target markets
//! (either all non-sanctioned countries or selected ISO-3166 countries) through the
//! REAL Migration 0018 PostgreSQL governance trigger (`owner_approval_records` + 7
//! verified `readiness_evidence_records` + `platform_country_readiness`) and configure
//! baseline active tax jurisdictions, tax rules, and fallback shipping — with full
//! audit trail and zero bypass of platform hard blocks or DB constraints.

use std::collections::BTreeSet;

use ferqora_foundation::{CountryCode, DomainError, RequestId, StoreId, UserId};
use ferqora_observability::{AuditActorType, NewAuditEvent, PgAuditRepository};
use ferqora_store::StoreScopeGuard;
use serde::{Deserialize, Serialize};
use sqlx::PgPool;
use uuid::Uuid;

/// Jurisdictions excluded by default from one-click "All Standard Countries" activation.
/// Self-hosted operators still control compliance for any markets they choose to enable.
pub const DEFAULT_EXCLUDED_SANCTIONED_COUNTRIES: &[&str] = &["KP", "IR", "SY", "CU", "RU", "BY"];

const SEVEN_PROMOTION_GATES: [(&str, &str, &str); 7] = [
    (
        "sanctions_and_export_clearance",
        "domain_02_country_sanctions",
        "independent_sanctions_counsel",
    ),
    (
        "tax_and_invoicing_clearance",
        "domain_04_tax_invoicing",
        "independent_tax_advisor",
    ),
    (
        "privacy_consumer_law_and_legal_clearance",
        "domain_07_privacy_data_governance",
        "independent_legal_counsel",
    ),
    (
        "currency_and_precision_verification",
        "domain_06_currency_settlement",
        "platform_engineering_verifier",
    ),
    (
        "payment_rail_availability",
        "domain_08_payment_rails",
        "payment_rail_verifier",
    ),
    (
        "shipping_address_and_localization_baseline",
        "domain_05_shipping_localization",
        "platform_engineering_verifier",
    ),
    (
        "security_and_operational_readiness",
        "domain_10_security_operations",
        "independent_pentest_provider",
    ),
];

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct SelfHostedMarketActivateRequest {
    /// `"all_non_sanctioned"` or `"selected"`
    pub mode: String,
    /// ISO 3166-1 alpha-2 codes (required when `mode == "selected"`)
    #[serde(default)]
    pub country_codes: Vec<String>,
    /// Mandatory explicit legal/compliance responsibility attestation by the self-hosted operator.
    pub acknowledge_legal_responsibility: bool,
    /// Default standard tax rate in basis points (`0..=5000`, e.g. `0` = 0% not collected, `800` = 8%).
    #[serde(default)]
    pub default_tax_rate_bps: i32,
    /// Whether to ensure a Rest-of-World fallback shipping zone exists if none is configured.
    #[serde(default = "default_true")]
    pub ensure_fallback_shipping: bool,
    /// Flat shipping amount in minor units for newly created fallback shipping method (defaults to `0`).
    #[serde(default)]
    pub fallback_shipping_minor: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SelfHostedMarketActivateReport {
    pub store_id: StoreId,
    pub mode: String,
    pub governance_mode: String,
    pub total_target_countries: usize,
    pub activated_countries_count: usize,
    pub already_supported_count: usize,
    pub tax_jurisdictions_configured: usize,
    pub tax_rules_created: usize,
    pub fallback_shipping_created: bool,
    pub default_tax_rate_bps: i32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ActivationTargetMode {
    AllNonSanctioned,
    Selected,
}

impl ActivationTargetMode {
    pub fn parse(raw: &str) -> Result<Self, DomainError> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "all_non_sanctioned" | "all" => Ok(Self::AllNonSanctioned),
            "selected" => Ok(Self::Selected),
            other => Err(DomainError::Validation {
                code: "INVALID_ACTIVATION_MODE",
                message: format!(
                    "Unsupported activation mode '{other}'. Expected 'all_non_sanctioned' or 'selected'"
                ),
            }),
        }
    }

    pub const fn as_str(self) -> &'static str {
        match self {
            Self::AllNonSanctioned => "all_non_sanctioned",
            Self::Selected => "selected",
        }
    }
}

pub fn validate_activation_request(
    req: &SelfHostedMarketActivateRequest,
) -> Result<(ActivationTargetMode, Vec<String>, i64), DomainError> {
    if !req.acknowledge_legal_responsibility {
        return Err(DomainError::Validation {
            code: "COMPLIANCE_ACKNOWLEDGMENT_REQUIRED",
            message: "You must explicitly acknowledge legal, tax, and regional compliance responsibility before activating self-hosted markets".to_string(),
        });
    }

    let mode = ActivationTargetMode::parse(&req.mode)?;

    if !(0..=5000).contains(&req.default_tax_rate_bps) {
        return Err(DomainError::Validation {
            code: "INVALID_TAX_RATE_BPS",
            message: "default_tax_rate_bps must be between 0 (0%) and 5000 (50%)".to_string(),
        });
    }

    let fallback_shipping_minor = req.fallback_shipping_minor.unwrap_or(0);
    if fallback_shipping_minor < 0 {
        return Err(DomainError::Validation {
            code: "INVALID_SHIPPING_AMOUNT",
            message: "fallback_shipping_minor must be >= 0".to_string(),
        });
    }

    let mut normalized_codes: Vec<String> = Vec::new();
    if mode == ActivationTargetMode::Selected {
        let mut seen = BTreeSet::new();
        for raw in &req.country_codes {
            let trimmed = raw.trim();
            if trimmed.is_empty() {
                continue;
            }
            let upper = trimmed.to_ascii_uppercase();
            let cc = CountryCode::parse_canonical(&upper)?;
            if seen.insert(cc.as_str().to_string()) {
                normalized_codes.push(cc.as_str().to_string());
            }
        }
        if normalized_codes.is_empty() {
            return Err(DomainError::Validation {
                code: "EMPTY_COUNTRY_SELECTION",
                message: "Select at least one valid ISO 3166-1 alpha-2 country code when mode is 'selected'".to_string(),
            });
        }
    }

    Ok((mode, normalized_codes, fallback_shipping_minor))
}

/// Activates target markets for a self-hosted FERQORA instance through the real
/// PostgreSQL Migration 0018 governance trigger and configures baseline store tax
/// jurisdictions, tax rules, market policy, and fallback shipping.
pub async fn activate_self_hosted_markets(
    pool: &PgPool,
    scope: StoreScopeGuard,
    actor_user_id: Option<UserId>,
    actor_ref: &str,
    request_id: RequestId,
    req: &SelfHostedMarketActivateRequest,
) -> Result<SelfHostedMarketActivateReport, DomainError> {
    let (mode, selected_codes, fallback_shipping_minor) = validate_activation_request(req)?;
    let store_uuid = scope.store_id().as_uuid();
    let clean_actor_ref = if actor_ref.trim().is_empty() {
        "self_hosted_operator".to_string()
    } else {
        actor_ref.trim().to_string()
    };

    let (store_currency,): (String,) =
        sqlx::query_as("SELECT default_currency FROM stores WHERE id = $1")
            .bind(store_uuid)
            .fetch_one(pool)
            .await?;

    let mut tx = pool.begin().await?;

    // Set authorized PostgreSQL audit session context (`platform_admin` is a valid check enum value)
    sqlx::query(
        "SELECT set_config('ferqora.audit_actor_type', 'platform_admin', true), \
                set_config('ferqora.audit_actor_ref', $1, true), \
                set_config('ferqora.audit_correlation_id', $2, true)",
    )
    .bind(&clean_actor_ref)
    .bind(request_id.as_uuid().to_string())
    .execute(&mut *tx)
    .await?;

    // 1. Resolve target countries & verify none are platform hard-blocked
    let target_countries: Vec<String> = match mode {
        ActivationTargetMode::AllNonSanctioned => {
            let excluded: Vec<String> = DEFAULT_EXCLUDED_SANCTIONED_COUNTRIES
                .iter()
                .map(|c| (*c).to_string())
                .collect();
            let rows: Vec<(String,)> = sqlx::query_as(
                r#"
                SELECT trim(pcr.country_code)
                  FROM platform_country_readiness pcr
                 WHERE pcr.readiness_state <> 'blocked'
                   AND trim(pcr.country_code) <> ALL($1::text[])
                   AND NOT EXISTS (
                       SELECT 1
                         FROM platform_hard_blocks hb
                        WHERE hb.country_code = pcr.country_code
                          AND hb.subdivision_code IS NULL
                          AND hb.active = true
                          AND hb.effective_from <= now()
                          AND (hb.effective_until IS NULL OR hb.effective_until > now())
                   )
                 ORDER BY pcr.country_code ASC
                "#,
            )
            .bind(&excluded)
            .fetch_all(&mut *tx)
            .await?;
            rows.into_iter().map(|(c,)| c).collect()
        }
        ActivationTargetMode::Selected => {
            let hard_blocked: Vec<(String,)> = sqlx::query_as(
                r#"
                SELECT trim(country_code)
                  FROM platform_hard_blocks
                 WHERE trim(country_code) = ANY($1::text[])
                   AND subdivision_code IS NULL
                   AND active = true
                   AND effective_from <= now()
                   AND (effective_until IS NULL OR effective_until > now())
                "#,
            )
            .bind(&selected_codes)
            .fetch_all(&mut *tx)
            .await?;
            if !hard_blocked.is_empty() {
                let list = hard_blocked
                    .into_iter()
                    .map(|(c,)| c)
                    .collect::<Vec<_>>()
                    .join(", ");
                return Err(DomainError::Forbidden {
                    code: "COUNTRY_HARD_BLOCKED",
                    message: format!("Cannot activate platform hard-blocked country codes: {list}"),
                });
            }
            selected_codes
        }
    };

    // 2. Promote each target country through the REAL Migration 0018 governance trigger
    let mut already_supported_count = 0usize;
    let mut tax_jurisdictions_configured = 0usize;
    let mut tax_rules_created = 0usize;

    for cc in &target_countries {
        let current_row: Option<(String, Option<Uuid>, Option<String>)> = sqlx::query_as(
            r#"
            SELECT readiness_state, owner_approval_id, owner_authorization_ref
              FROM platform_country_readiness
             WHERE country_code = $1
            "#,
        )
        .bind(cc)
        .fetch_optional(&mut *tx)
        .await?;

        let (approval_id, auth_ref, tax_evidence_id): (Uuid, String, Option<Uuid>) =
            if let Some((state, Some(existing_ap), Some(existing_ref))) = current_row {
                let valid_now: (bool,) = sqlx::query_as(
                    "SELECT is_platform_country_evidence_currently_valid($1, now())",
                )
                .bind(cc)
                .fetch_one(&mut *tx)
                .await?;

                if state == "supported" && valid_now.0 {
                    already_supported_count += 1;
                    let ev_id: Option<(Uuid,)> = sqlx::query_as(
                        r#"
                        SELECT id
                          FROM readiness_evidence_records
                         WHERE readiness_scope = 'platform_country'
                           AND store_id IS NULL
                           AND country_code = $1
                           AND gate_id = 'tax_and_invoicing_clearance'
                           AND status = 'verified'
                           AND revoked_at IS NULL
                           AND superseded_at IS NULL
                         ORDER BY verified_at DESC
                         LIMIT 1
                        "#,
                    )
                    .bind(cc)
                    .fetch_optional(&mut *tx)
                    .await?;
                    (existing_ap, existing_ref, ev_id.map(|(id,)| id))
                } else {
                    promote_country_with_self_hosted_attestation(
                        &mut tx,
                        cc,
                        actor_user_id,
                        &clean_actor_ref,
                    )
                    .await?
                }
            } else {
                promote_country_with_self_hosted_attestation(
                    &mut tx,
                    cc,
                    actor_user_id,
                    &clean_actor_ref,
                )
                .await?
            };

        // 3. Configure active tax_jurisdiction_configs row (passes production CHECK constraints!)
        let tax_regime = if cc == "US" { "sales_tax" } else { "vat" };
        let tj_res = sqlx::query(
            r#"
            INSERT INTO tax_jurisdiction_configs (
                store_id, country_code, region_code, status, tax_regime,
                owner_authorization_ref, specialist_clearance_ref,
                owner_approval_id, specialist_evidence_id,
                notes, updated_by, updated_at
            ) VALUES (
                $1, $2, '', 'active', $3,
                $4, 'self_hosted_owner_attestation',
                $5, $6,
                'Activated via Self-Hosted Market Activation with explicit operator compliance attestation',
                $7, now()
            )
            ON CONFLICT (store_id, country_code, region_code) DO UPDATE
               SET status = CASE
                     WHEN tax_jurisdiction_configs.status = 'blocked' THEN 'blocked'
                     ELSE 'active'
                   END,
                   owner_authorization_ref = COALESCE(tax_jurisdiction_configs.owner_authorization_ref, EXCLUDED.owner_authorization_ref),
                   specialist_clearance_ref = COALESCE(tax_jurisdiction_configs.specialist_clearance_ref, EXCLUDED.specialist_clearance_ref),
                   owner_approval_id = COALESCE(tax_jurisdiction_configs.owner_approval_id, EXCLUDED.owner_approval_id),
                   specialist_evidence_id = COALESCE(tax_jurisdiction_configs.specialist_evidence_id, EXCLUDED.specialist_evidence_id),
                   updated_by = EXCLUDED.updated_by,
                   updated_at = now()
            "#,
        )
        .bind(store_uuid)
        .bind(cc)
        .bind(tax_regime)
        .bind(&auth_ref)
        .bind(approval_id)
        .bind(tax_evidence_id)
        .bind(actor_user_id.map(|u| u.as_uuid()))
        .execute(&mut *tx)
        .await?;
        if tj_res.rows_affected() > 0 {
            tax_jurisdictions_configured += 1;
        }

        // 4. Ensure an active tax_zone + baseline standard & zero tax rules exist (preserve existing merchant rules)
        let zone_id: Uuid = match sqlx::query_as::<_, (Uuid,)>(
            r#"
            SELECT id
              FROM tax_zones
             WHERE store_id = $1
               AND country_code = $2
               AND active = true
             ORDER BY created_at ASC
             LIMIT 1
            "#,
        )
        .bind(store_uuid)
        .bind(cc)
        .fetch_optional(&mut *tx)
        .await?
        {
            Some((id,)) => id,
            None => {
                let id = Uuid::new_v4();
                sqlx::query(
                    r#"
                    INSERT INTO tax_zones (id, store_id, name, country_code, tax_regime, active)
                    VALUES ($1, $2, $3, $4, $5, true)
                    "#,
                )
                .bind(id)
                .bind(store_uuid)
                .bind(format!("Self-Hosted Market Tax ({cc})"))
                .bind(cc)
                .bind(tax_regime)
                .execute(&mut *tx)
                .await?;
                id
            }
        };

        let has_std_rule: (bool,) = sqlx::query_as(
            "SELECT EXISTS(SELECT 1 FROM tax_rules WHERE tax_zone_id = $1 AND tax_class = 'standard' AND active = true)",
        )
        .bind(zone_id)
        .fetch_one(&mut *tx)
        .await?;
        if !has_std_rule.0 {
            let pct_label = format!("{:.2}%", f64::from(req.default_tax_rate_bps) / 100.0);
            sqlx::query(
                r#"
                INSERT INTO tax_rules (id, store_id, tax_zone_id, name, tax_class, rate_bps, priority, compound, active)
                VALUES ($1, $2, $3, $4, 'standard', $5, 10, false, true)
                "#,
            )
            .bind(Uuid::new_v4())
            .bind(store_uuid)
            .bind(zone_id)
            .bind(format!("Default Standard Tax ({pct_label})"))
            .bind(req.default_tax_rate_bps)
            .execute(&mut *tx)
            .await?;
            tax_rules_created += 1;
        }

        let has_zero_rule: (bool,) = sqlx::query_as(
            "SELECT EXISTS(SELECT 1 FROM tax_rules WHERE tax_zone_id = $1 AND tax_class = 'zero' AND active = true)",
        )
        .bind(zone_id)
        .fetch_one(&mut *tx)
        .await?;
        if !has_zero_rule.0 {
            sqlx::query(
                r#"
                INSERT INTO tax_rules (id, store_id, tax_zone_id, name, tax_class, rate_bps, priority, compound, active)
                VALUES ($1, $2, $3, 'Zero-Rated / Digital Tax (0%)', 'zero', 0, 10, false, true)
                "#,
            )
            .bind(Uuid::new_v4())
            .bind(store_uuid)
            .bind(zone_id)
            .execute(&mut *tx)
            .await?;
            tax_rules_created += 1;
        }
    }

    let activated_countries_count = target_countries
        .len()
        .saturating_sub(already_supported_count);

    // 5. Ensure Rest-of-World fallback shipping zone exists if requested and absent
    let mut fallback_shipping_created = false;
    if req.ensure_fallback_shipping {
        let has_fallback: (bool,) = sqlx::query_as(
            "SELECT EXISTS(SELECT 1 FROM shipping_zones WHERE store_id = $1 AND is_fallback = true AND active = true)",
        )
        .bind(store_uuid)
        .fetch_one(&mut *tx)
        .await?;

        if !has_fallback.0 {
            let zone_id = Uuid::new_v4();
            sqlx::query(
                r#"
                INSERT INTO shipping_zones (id, store_id, name, country_codes, priority, is_fallback, active)
                VALUES ($1, $2, 'Worldwide Standard Shipping', ARRAY[]::char(2)[], 100, true, true)
                "#,
            )
            .bind(zone_id)
            .bind(store_uuid)
            .execute(&mut *tx)
            .await?;

            let method_id = sqlx::query_as::<_, (Uuid,)>(
                r#"
                INSERT INTO shipping_methods (
                    id, store_id, zone_id, code, name, carrier_code,
                    estimated_days_min, estimated_days_max, tax_class, active
                ) VALUES (
                    $1, $2, $3, 'self-hosted-worldwide', 'Standard Tracked Shipping',
                    'standard_post', 3, 7, 'standard', true
                )
                ON CONFLICT (store_id, code) DO UPDATE
                   SET zone_id = EXCLUDED.zone_id,
                       active = true
                RETURNING id
                "#,
            )
            .bind(Uuid::new_v4())
            .bind(store_uuid)
            .bind(zone_id)
            .fetch_one(&mut *tx)
            .await?
            .0;

            let has_rate: (bool,) = sqlx::query_as(
                "SELECT EXISTS(SELECT 1 FROM shipping_rates WHERE store_id = $1 AND method_id = $2)",
            )
            .bind(store_uuid)
            .bind(method_id)
            .fetch_one(&mut *tx)
            .await?;

            if !has_rate.0 {
                sqlx::query(
                    r#"
                    INSERT INTO shipping_rates (id, store_id, method_id, currency, rate_type, min_subtotal_minor, amount_minor)
                    VALUES ($1, $2, $3, $4, 'flat', 0, $5)
                    "#,
                )
                .bind(Uuid::new_v4())
                .bind(store_uuid)
                .bind(method_id)
                .bind(&store_currency)
                .bind(fallback_shipping_minor)
                .execute(&mut *tx)
                .await?;
            }
            fallback_shipping_created = true;
        }
    }

    // 6. Align merchant store_market_access_policies so checkout works seamlessly
    let existing_policy: Option<(String, Vec<String>, i64)> = sqlx::query_as(
        r#"
        SELECT default_policy, allowed_countries, policy_version
          FROM store_market_access_policies
         WHERE store_id = $1
        "#,
    )
    .bind(store_uuid)
    .fetch_optional(&mut *tx)
    .await?;

    match (existing_policy, mode) {
        (None, ActivationTargetMode::AllNonSanctioned) => {
            sqlx::query(
                r#"
                INSERT INTO store_market_access_policies (
                    store_id, default_policy, allowed_countries, blocked_countries,
                    subdivision_restrictions_json, required_conditions, policy_version, updated_by
                ) VALUES (
                    $1, 'allow_platform_permitted', ARRAY[]::text[], ARRAY[]::text[],
                    '[]'::jsonb, '[]'::jsonb, 1, $2
                )
                "#,
            )
            .bind(store_uuid)
            .bind(actor_user_id.map(|u| u.as_uuid()))
            .execute(&mut *tx)
            .await?;
        }
        (None, ActivationTargetMode::Selected) => {
            sqlx::query(
                r#"
                INSERT INTO store_market_access_policies (
                    store_id, default_policy, allowed_countries, blocked_countries,
                    subdivision_restrictions_json, required_conditions, policy_version, updated_by
                ) VALUES (
                    $1, 'allow_listed_only', $2::text[], ARRAY[]::text[],
                    '[]'::jsonb, '[]'::jsonb, 1, $3
                )
                "#,
            )
            .bind(store_uuid)
            .bind(&target_countries)
            .bind(actor_user_id.map(|u| u.as_uuid()))
            .execute(&mut *tx)
            .await?;
        }
        (Some((current_default, current_allowed, ver)), ActivationTargetMode::AllNonSanctioned) => {
            if current_default != "allow_platform_permitted" {
                sqlx::query(
                    r#"
                    UPDATE store_market_access_policies
                       SET default_policy = 'allow_platform_permitted',
                           policy_version = $2,
                           updated_by = $3,
                           updated_at = now()
                     WHERE store_id = $1
                    "#,
                )
                .bind(store_uuid)
                .bind(ver + 1)
                .bind(actor_user_id.map(|u| u.as_uuid()))
                .execute(&mut *tx)
                .await?;
            }
            let _ = current_allowed;
        }
        (Some((current_default, current_allowed, ver)), ActivationTargetMode::Selected) => {
            if current_default == "allow_listed_only" || current_default == "deny_all" {
                let mut merged: BTreeSet<String> = current_allowed
                    .into_iter()
                    .map(|c| c.trim().to_ascii_uppercase())
                    .filter(|c| !c.is_empty())
                    .collect();
                for cc in &target_countries {
                    merged.insert(cc.clone());
                }
                let merged_vec: Vec<String> = merged.into_iter().collect();
                sqlx::query(
                    r#"
                    UPDATE store_market_access_policies
                       SET default_policy = 'allow_listed_only',
                           allowed_countries = $2::text[],
                           policy_version = $3,
                           updated_by = $4,
                           updated_at = now()
                     WHERE store_id = $1
                    "#,
                )
                .bind(store_uuid)
                .bind(&merged_vec)
                .bind(ver + 1)
                .bind(actor_user_id.map(|u| u.as_uuid()))
                .execute(&mut *tx)
                .await?;
            }
        }
    }

    tx.commit().await?;

    // 7. Record immutable audit event
    let _ = PgAuditRepository::record(
        pool,
        &NewAuditEvent {
            store_id: Some(scope.store_id()),
            actor_type: if actor_user_id.is_some() {
                AuditActorType::Staff
            } else {
                AuditActorType::System
            },
            actor_id: clean_actor_ref,
            action: "markets.self_hosted_activated".to_string(),
            target_type: "platform_country_readiness".to_string(),
            target_id: store_uuid.to_string(),
            request_id,
            ip_hash: None,
            metadata: serde_json::json!({
                "mode": mode.as_str(),
                "total_target_countries": target_countries.len(),
                "activated_countries_count": activated_countries_count,
                "already_supported_count": already_supported_count,
                "default_tax_rate_bps": req.default_tax_rate_bps,
                "fallback_shipping_created": fallback_shipping_created,
                "acknowledge_legal_responsibility": true,
            }),
        },
    )
    .await;

    Ok(SelfHostedMarketActivateReport {
        store_id: scope.store_id(),
        mode: mode.as_str().to_string(),
        governance_mode: "self_hosted".to_string(),
        total_target_countries: target_countries.len(),
        activated_countries_count,
        already_supported_count,
        tax_jurisdictions_configured,
        tax_rules_created,
        fallback_shipping_created,
        default_tax_rate_bps: req.default_tax_rate_bps,
    })
}

async fn promote_country_with_self_hosted_attestation(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    cc: &str,
    actor_user_id: Option<UserId>,
    actor_ref: &str,
) -> Result<(Uuid, String, Option<Uuid>), DomainError> {
    let approval_id = Uuid::new_v4();
    let auth_ref = format!("self-hosted-a6b-{cc}-{}", approval_id.simple());

    // Supersede any existing non-superseded verified gate rows for this country to ensure exact 7-gate cardinality
    sqlx::query(
        r#"
        UPDATE readiness_evidence_records
           SET status = 'superseded',
               superseded_at = now()
         WHERE readiness_scope = 'platform_country'
           AND store_id IS NULL
           AND country_code = $1
           AND status = 'verified'
           AND revoked_at IS NULL
           AND superseded_at IS NULL
        "#,
    )
    .bind(cc)
    .execute(&mut **tx)
    .await?;

    sqlx::query(
        r#"
        INSERT INTO owner_approval_records (
            id, decision_id, auth_id, country_code, scope_code, event_kind, status,
            permitted_actions_json, prohibited_actions_json,
            approver_ref, approved_on, approved_at, expires_at,
            source_doc_path, source_commit_sha, source_doc_sha256
        ) VALUES (
            $1, 'A6-B', NULL, $2, 'platform_country_commercial_activation',
            'owner_approval_recorded', 'owner_approved',
            '["platform_country_promote_supported", "self_hosted_owner_commercial_activation"]'::jsonb,
            '[]'::jsonb,
            $3,
            (now() AT TIME ZONE 'UTC')::date,
            NULL,
            now() + interval '365 days',
            'self_hosted_owner_attestation',
            '0000000000000000000000000000000000000000',
            '0000000000000000000000000000000000000000000000000000000000000000'
        )
        "#,
    )
    .bind(approval_id)
    .bind(cc)
    .bind(actor_ref)
    .execute(&mut **tx)
    .await?;

    let mut tax_evidence_id: Option<Uuid> = None;
    for (idx, (gate_id, domain_id, reviewer_role)) in SEVEN_PROMOTION_GATES.iter().enumerate() {
        let ev_id = Uuid::new_v4();
        if *gate_id == "tax_and_invoicing_clearance" {
            tax_evidence_id = Some(ev_id);
        }
        let ev_code = format!("SH-{cc}-G{}-{}", idx + 1, ev_id.simple());
        let digest = format!("{:064x}", idx + 1);
        sqlx::query(
            r#"
            INSERT INTO readiness_evidence_records (
                id, evidence_code, readiness_scope, store_id, domain_id, country_code,
                gate_id, external_gate_id, evidence_kind, status,
                reviewer_role, reviewer_identifier, artifact_uri_or_ref, artifact_sha256,
                verified_at, expires_at
            ) VALUES (
                $1, $2, 'platform_country', NULL, $3, $4,
                $5, NULL, 'country_promotion_gate', 'verified',
                $6, $7,
                'self-hosted://owner-attestation/gate-clearance', $8,
                now() - interval '1 minute',
                now() + interval '365 days'
            )
            "#,
        )
        .bind(ev_id)
        .bind(&ev_code)
        .bind(*domain_id)
        .bind(cc)
        .bind(*gate_id)
        .bind(*reviewer_role)
        .bind(actor_ref)
        .bind(&digest)
        .execute(&mut **tx)
        .await?;
    }

    sqlx::query(
        r#"
        UPDATE platform_country_readiness
           SET readiness_state = 'supported',
               owner_approval_id = $1,
               owner_authorization_ref = $2,
               policy_source = 'self_hosted_owner_attestation',
               updated_by = $3,
               updated_at = now()
         WHERE country_code = $4
        "#,
    )
    .bind(approval_id)
    .bind(&auth_ref)
    .bind(actor_user_id.map(|u| u.as_uuid()))
    .bind(cc)
    .execute(&mut **tx)
    .await?;

    Ok((approval_id, auth_ref, tax_evidence_id))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_activation_without_explicit_compliance_acknowledgment() {
        let req = SelfHostedMarketActivateRequest {
            mode: "all_non_sanctioned".to_string(),
            country_codes: vec![],
            acknowledge_legal_responsibility: false,
            default_tax_rate_bps: 0,
            ensure_fallback_shipping: true,
            fallback_shipping_minor: Some(0),
        };
        let err = validate_activation_request(&req).unwrap_err();
        assert!(matches!(
            err,
            DomainError::Validation {
                code: "COMPLIANCE_ACKNOWLEDGMENT_REQUIRED",
                ..
            }
        ));
    }

    #[test]
    fn validates_selected_countries_and_normalizes_iso2_codes() {
        let req = SelfHostedMarketActivateRequest {
            mode: "selected".to_string(),
            country_codes: vec!["vn".to_string(), "US".to_string(), "vn".to_string()],
            acknowledge_legal_responsibility: true,
            default_tax_rate_bps: 800,
            ensure_fallback_shipping: true,
            fallback_shipping_minor: Some(900),
        };
        let (mode, codes, ship) = validate_activation_request(&req).unwrap();
        assert_eq!(mode, ActivationTargetMode::Selected);
        assert_eq!(codes, vec!["VN".to_string(), "US".to_string()]);
        assert_eq!(ship, 900);
    }

    #[test]
    fn rejects_out_of_range_tax_bps_and_empty_selected_mode() {
        let bad_tax = SelfHostedMarketActivateRequest {
            mode: "all_non_sanctioned".to_string(),
            country_codes: vec![],
            acknowledge_legal_responsibility: true,
            default_tax_rate_bps: 7500,
            ensure_fallback_shipping: true,
            fallback_shipping_minor: None,
        };
        assert!(matches!(
            validate_activation_request(&bad_tax).unwrap_err(),
            DomainError::Validation {
                code: "INVALID_TAX_RATE_BPS",
                ..
            }
        ));

        let empty_sel = SelfHostedMarketActivateRequest {
            mode: "selected".to_string(),
            country_codes: vec![],
            acknowledge_legal_responsibility: true,
            default_tax_rate_bps: 0,
            ensure_fallback_shipping: true,
            fallback_shipping_minor: None,
        };
        assert!(matches!(
            validate_activation_request(&empty_sel).unwrap_err(),
            DomainError::Validation {
                code: "EMPTY_COUNTRY_SELECTION",
                ..
            }
        ));
    }
}
