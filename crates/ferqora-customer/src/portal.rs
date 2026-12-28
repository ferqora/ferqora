//! Production Storefront Customer Authentication, Account Portal, Saved Addresses,
//! Wishlists, Notes, and Customer Groups (`portal.rs`).
//!
//! Security invariants:
//! - Strictly multi-tenant (`store_id` scoped on every query)
//! - Constant-time password verification via `ferqora_identity::verify_password_constant_time`
//! - Brute-force lockout (`5` failed attempts -> `15m` lock)
//! - Session & password-reset tokens stored strictly as SHA-256 hex hashes (never plaintext)

use chrono::{DateTime, Duration, Utc};
use ferqora_foundation::{
    CustomerId, DomainError, ProductId, RequestId, StoreId, UserId, VariantId,
};
use ferqora_identity::{hash_password, sha256_token_hex, verify_password_constant_time};
use ferqora_observability::{AuditActorType, NewAuditEvent, PgAuditRepository};
use ferqora_store::StoreScopeGuard;
use serde::{Deserialize, Serialize};
use sqlx::PgPool;
use uuid::Uuid;

const CUSTOMER_SESSION_TTL_DAYS: i64 = 14;
const PASSWORD_RESET_TTL_MINUTES: i64 = 30;
const MAX_FAILED_LOGIN_ATTEMPTS: i32 = 5;
const LOCKOUT_MINUTES: i64 = 15;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CustomerProfileView {
    pub id: CustomerId,
    pub store_id: StoreId,
    pub email: String,
    pub first_name: Option<String>,
    pub last_name: Option<String>,
    pub phone: Option<String>,
    pub locale: String,
    pub status: String,
    pub email_verified_at: Option<DateTime<Utc>>,
    pub last_login_at: Option<DateTime<Utc>>,
    pub tags: Vec<String>,
    pub metadata: serde_json::Value,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CustomerAuthResponse {
    pub access_token: String,
    pub expires_at: DateTime<Utc>,
    pub customer: CustomerProfileView,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CustomerAddressView {
    pub id: Uuid,
    pub customer_id: CustomerId,
    pub label: Option<String>,
    pub recipient_name: String,
    pub company: Option<String>,
    pub line1: String,
    pub line2: Option<String>,
    pub city: String,
    pub region_code: Option<String>,
    pub postal_code: String,
    pub country_code: String,
    pub phone: Option<String>,
    pub is_default_shipping: bool,
    pub is_default_billing: bool,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct RegisterCustomerInput {
    pub email: String,
    pub password: String,
    #[serde(default)]
    pub first_name: Option<String>,
    #[serde(default)]
    pub last_name: Option<String>,
    #[serde(default)]
    pub phone: Option<String>,
    #[serde(default)]
    pub locale: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct LoginCustomerInput {
    pub email: String,
    pub password: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct UpdateCustomerProfileInput {
    #[serde(default)]
    pub first_name: Option<String>,
    #[serde(default)]
    pub last_name: Option<String>,
    #[serde(default)]
    pub phone: Option<String>,
    #[serde(default)]
    pub locale: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct UpsertCustomerAddressInput {
    #[serde(default)]
    pub label: Option<String>,
    pub recipient_name: String,
    #[serde(default)]
    pub company: Option<String>,
    pub line1: String,
    #[serde(default)]
    pub line2: Option<String>,
    pub city: String,
    #[serde(default)]
    pub region_code: Option<String>,
    #[serde(default)]
    pub postal_code: Option<String>,
    pub country_code: String,
    #[serde(default)]
    pub phone: Option<String>,
    #[serde(default)]
    pub is_default_shipping: bool,
    #[serde(default)]
    pub is_default_billing: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CustomerNoteView {
    pub id: Uuid,
    pub customer_id: CustomerId,
    pub author_user_id: Option<UserId>,
    pub body: String,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CustomerGroupView {
    pub id: Uuid,
    pub store_id: StoreId,
    pub code: String,
    pub name: String,
    pub member_count: i64,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CustomerWishlistItemView {
    pub id: Uuid,
    pub product_id: ProductId,
    pub variant_id: Option<VariantId>,
    pub product_handle: String,
    pub product_title: String,
    pub image_url: Option<String>,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct AdminCreateCustomerInput {
    pub email: String,
    #[serde(default)]
    pub first_name: Option<String>,
    #[serde(default)]
    pub last_name: Option<String>,
    #[serde(default)]
    pub phone: Option<String>,
    #[serde(default)]
    pub locale: Option<String>,
    #[serde(default)]
    pub password: Option<String>,
    #[serde(default)]
    pub tags: Vec<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct AdminUpdateCustomerInput {
    #[serde(default)]
    pub first_name: Option<String>,
    #[serde(default)]
    pub last_name: Option<String>,
    #[serde(default)]
    pub phone: Option<String>,
    #[serde(default)]
    pub locale: Option<String>,
    #[serde(default)]
    pub status: Option<String>,
    #[serde(default)]
    pub tags: Option<Vec<String>>,
}

type ProfileRow = (
    Uuid,
    String,
    Option<String>,
    Option<String>,
    Option<String>,
    String,
    String,
    Option<DateTime<Utc>>,
    Option<DateTime<Utc>>,
    Vec<String>,
    serde_json::Value,
    DateTime<Utc>,
    DateTime<Utc>,
);

fn map_profile_row(store_id: StoreId, r: ProfileRow) -> CustomerProfileView {
    CustomerProfileView {
        id: CustomerId::from_uuid(r.0),
        store_id,
        email: r.1,
        first_name: r.2,
        last_name: r.3,
        phone: r.4,
        locale: r.5,
        status: r.6,
        email_verified_at: r.7,
        last_login_at: r.8,
        tags: r.9,
        metadata: r.10,
        created_at: r.11,
        updated_at: r.12,
    }
}

fn normalize_email(raw: &str) -> Result<String, DomainError> {
    let email = raw.trim().to_ascii_lowercase();
    if email.len() < 5 || email.len() > 254 || !email.contains('@') || !email.contains('.') {
        return Err(DomainError::Validation {
            code: "INVALID_CUSTOMER_EMAIL",
            message: "A valid email address is required".to_string(),
        });
    }
    Ok(email)
}

fn validate_password_strength(raw: &str) -> Result<(), DomainError> {
    if raw.len() < 8 || raw.len() > 128 {
        return Err(DomainError::Validation {
            code: "WEAK_PASSWORD",
            message: "Password must be between 8 and 128 characters".to_string(),
        });
    }
    Ok(())
}

fn generate_customer_token(prefix: &str) -> String {
    format!(
        "{prefix}_{}{}",
        Uuid::new_v4().simple(),
        Uuid::new_v4().simple()
    )
}

pub struct PgCustomerPortalRepository;

impl PgCustomerPortalRepository {
    pub async fn get_profile(
        pool: &PgPool,
        store_id: StoreId,
        customer_id: CustomerId,
    ) -> Result<CustomerProfileView, DomainError> {
        let row: Option<ProfileRow> = sqlx::query_as(
            r#"
            SELECT id, email, first_name, last_name, phone, locale, status,
                   email_verified_at, last_login_at, tags, metadata_json, created_at, updated_at
              FROM customers
             WHERE store_id = $1 AND id = $2
            "#,
        )
        .bind(store_id.as_uuid())
        .bind(customer_id.as_uuid())
        .fetch_optional(pool)
        .await?;
        row.map(|r| map_profile_row(store_id, r))
            .ok_or_else(|| DomainError::NotFound {
                code: "CUSTOMER_NOT_FOUND",
                message: "Customer account not found".to_string(),
            })
    }

    pub async fn register(
        pool: &PgPool,
        scope: StoreScopeGuard,
        request_id: RequestId,
        input: &RegisterCustomerInput,
        ip_hash: Option<&str>,
        user_agent: Option<&str>,
    ) -> Result<CustomerAuthResponse, DomainError> {
        let email = normalize_email(&input.email)?;
        validate_password_strength(&input.password)?;
        let password_hash = hash_password(&input.password)?;
        let locale = input
            .locale
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("en-US")
            .to_string();
        let store_uuid = scope.store_id().as_uuid();

        let mut tx = pool.begin().await?;
        let existing: Option<(Uuid, Option<String>, String)> = sqlx::query_as(
            "SELECT id, password_hash, status FROM customers WHERE store_id = $1 AND email = $2 FOR UPDATE",
        )
        .bind(store_uuid)
        .bind(&email)
        .fetch_optional(&mut *tx)
        .await?;

        let customer_uuid = match existing {
            Some((_id, Some(_), _)) => {
                return Err(DomainError::Conflict {
                    code: "CUSTOMER_EMAIL_EXISTS",
                    message: "An account with this email already exists. Please sign in instead."
                        .to_string(),
                });
            }
            Some((_id, None, status)) if status != "active" => {
                return Err(DomainError::Conflict {
                    code: "CUSTOMER_ACCOUNT_UNAVAILABLE",
                    message: "This customer account cannot be registered.".to_string(),
                });
            }
            Some((id, None, _)) => {
                // Upgrade existing guest customer record to full registered account
                sqlx::query(
                    r#"
                    UPDATE customers
                       SET password_hash = $1,
                           first_name = COALESCE($2, first_name),
                           last_name = COALESCE($3, last_name),
                           phone = COALESCE($4, phone),
                           locale = $5,
                           last_login_at = now(),
                           updated_at = now()
                     WHERE store_id = $6 AND id = $7
                    "#,
                )
                .bind(&password_hash)
                .bind(
                    input
                        .first_name
                        .as_deref()
                        .map(str::trim)
                        .filter(|s| !s.is_empty()),
                )
                .bind(
                    input
                        .last_name
                        .as_deref()
                        .map(str::trim)
                        .filter(|s| !s.is_empty()),
                )
                .bind(
                    input
                        .phone
                        .as_deref()
                        .map(str::trim)
                        .filter(|s| !s.is_empty()),
                )
                .bind(&locale)
                .bind(store_uuid)
                .bind(id)
                .execute(&mut *tx)
                .await?;
                id
            }
            None => {
                let id = Uuid::new_v4();
                sqlx::query(
                    r#"
                    INSERT INTO customers (
                        id, store_id, email, password_hash, first_name, last_name, phone, locale, status, last_login_at
                    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'active', now())
                    "#,
                )
                .bind(id)
                .bind(store_uuid)
                .bind(&email)
                .bind(&password_hash)
                .bind(input.first_name.as_deref().map(str::trim).filter(|s| !s.is_empty()))
                .bind(input.last_name.as_deref().map(str::trim).filter(|s| !s.is_empty()))
                .bind(input.phone.as_deref().map(str::trim).filter(|s| !s.is_empty()))
                .bind(&locale)
                .execute(&mut *tx)
                .await?;
                id
            }
        };

        // Link any prior guest orders with matching email to this customer
        sqlx::query(
            "UPDATE orders SET customer_id = $1 WHERE store_id = $2 AND customer_id IS NULL AND lower(customer_email) = $3",
        )
        .bind(customer_uuid)
        .bind(store_uuid)
        .bind(&email)
        .execute(&mut *tx)
        .await?;

        let raw_token = generate_customer_token("fcust");
        let token_hash = sha256_token_hex(&raw_token);
        let expires_at = Utc::now() + Duration::days(CUSTOMER_SESSION_TTL_DAYS);

        sqlx::query(
            r#"
            INSERT INTO customer_sessions (
                id, store_id, customer_id, token_sha256, ip_hash, user_agent, expires_at
            ) VALUES ($1, $2, $3, $4, $5, $6, $7)
            "#,
        )
        .bind(Uuid::new_v4())
        .bind(store_uuid)
        .bind(customer_uuid)
        .bind(&token_hash)
        .bind(ip_hash)
        .bind(user_agent)
        .bind(expires_at)
        .execute(&mut *tx)
        .await?;

        let row: ProfileRow = sqlx::query_as(
            r#"
            SELECT id, email, first_name, last_name, phone, locale, status,
                   email_verified_at, last_login_at, tags, metadata_json, created_at, updated_at
              FROM customers
             WHERE store_id = $1 AND id = $2
            "#,
        )
        .bind(store_uuid)
        .bind(customer_uuid)
        .fetch_one(&mut *tx)
        .await?;

        PgAuditRepository::record_in_tx(
            &mut tx,
            &NewAuditEvent {
                store_id: Some(scope.store_id()),
                actor_type: AuditActorType::Customer,
                actor_id: customer_uuid.to_string(),
                action: "customer.registered".to_string(),
                target_type: "customer".to_string(),
                target_id: customer_uuid.to_string(),
                request_id,
                ip_hash: ip_hash.map(ToString::to_string),
                metadata: serde_json::json!({ "locale": locale }),
            },
        )
        .await?;
        tx.commit().await?;

        Ok(CustomerAuthResponse {
            access_token: raw_token,
            expires_at,
            customer: map_profile_row(scope.store_id(), row),
        })
    }

    pub async fn login(
        pool: &PgPool,
        scope: StoreScopeGuard,
        request_id: RequestId,
        input: &LoginCustomerInput,
        ip_hash: Option<&str>,
        user_agent: Option<&str>,
    ) -> Result<CustomerAuthResponse, DomainError> {
        let email = normalize_email(&input.email)?;
        let store_uuid = scope.store_id().as_uuid();
        let now = Utc::now();

        let mut tx = pool.begin().await?;
        type AuthRow = (Uuid, Option<String>, String, i32, Option<DateTime<Utc>>);
        let row: Option<AuthRow> = sqlx::query_as(
            r#"
            SELECT id, password_hash, status, failed_login_attempts, locked_until
              FROM customers
             WHERE store_id = $1 AND email = $2
             FOR UPDATE
            "#,
        )
        .bind(store_uuid)
        .bind(&email)
        .fetch_optional(&mut *tx)
        .await?;

        let Some((customer_uuid, stored_hash_opt, status, failed_attempts, locked_until)) = row
        else {
            // Constant-time dummy work prevents timing enumeration
            let _ = verify_password_constant_time(&input.password, "invalid_placeholder");
            return Err(DomainError::Unauthorized {
                code: "INVALID_CUSTOMER_CREDENTIALS",
                message: "Invalid email or password".to_string(),
            });
        };

        if status != "active" {
            return Err(DomainError::Unauthorized {
                code: "CUSTOMER_ACCOUNT_DISABLED",
                message: "This customer account is disabled".to_string(),
            });
        }

        if let Some(until) = locked_until {
            if until > now {
                return Err(DomainError::Forbidden {
                    code: "CUSTOMER_ACCOUNT_LOCKED",
                    message: "Too many failed sign-in attempts. Please try again later."
                        .to_string(),
                });
            }
        }

        let stored_hash = stored_hash_opt.as_deref().unwrap_or("invalid_placeholder");
        if !verify_password_constant_time(&input.password, stored_hash).valid {
            let next_attempts = failed_attempts + 1;
            let next_lock = if next_attempts >= MAX_FAILED_LOGIN_ATTEMPTS {
                Some(now + Duration::minutes(LOCKOUT_MINUTES))
            } else {
                None
            };
            sqlx::query(
                "UPDATE customers SET failed_login_attempts = $1, locked_until = $2, updated_at = now() WHERE store_id = $3 AND id = $4",
            )
            .bind(next_attempts)
            .bind(next_lock)
            .bind(store_uuid)
            .bind(customer_uuid)
            .execute(&mut *tx)
            .await?;
            tx.commit().await?;
            return Err(DomainError::Unauthorized {
                code: "INVALID_CUSTOMER_CREDENTIALS",
                message: "Invalid email or password".to_string(),
            });
        }

        sqlx::query(
            "UPDATE customers SET failed_login_attempts = 0, locked_until = NULL, last_login_at = now(), updated_at = now() WHERE store_id = $1 AND id = $2",
        )
        .bind(store_uuid)
        .bind(customer_uuid)
        .execute(&mut *tx)
        .await?;

        let raw_token = generate_customer_token("fcust");
        let token_hash = sha256_token_hex(&raw_token);
        let expires_at = now + Duration::days(CUSTOMER_SESSION_TTL_DAYS);

        sqlx::query(
            r#"
            INSERT INTO customer_sessions (
                id, store_id, customer_id, token_sha256, ip_hash, user_agent, expires_at
            ) VALUES ($1, $2, $3, $4, $5, $6, $7)
            "#,
        )
        .bind(Uuid::new_v4())
        .bind(store_uuid)
        .bind(customer_uuid)
        .bind(&token_hash)
        .bind(ip_hash)
        .bind(user_agent)
        .bind(expires_at)
        .execute(&mut *tx)
        .await?;

        let profile_row: ProfileRow = sqlx::query_as(
            r#"
            SELECT id, email, first_name, last_name, phone, locale, status,
                   email_verified_at, last_login_at, tags, metadata_json, created_at, updated_at
              FROM customers
             WHERE store_id = $1 AND id = $2
            "#,
        )
        .bind(store_uuid)
        .bind(customer_uuid)
        .fetch_one(&mut *tx)
        .await?;

        PgAuditRepository::record_in_tx(
            &mut tx,
            &NewAuditEvent {
                store_id: Some(scope.store_id()),
                actor_type: AuditActorType::Customer,
                actor_id: customer_uuid.to_string(),
                action: "customer.logged_in".to_string(),
                target_type: "customer".to_string(),
                target_id: customer_uuid.to_string(),
                request_id,
                ip_hash: ip_hash.map(ToString::to_string),
                metadata: serde_json::json!({}),
            },
        )
        .await?;
        tx.commit().await?;

        Ok(CustomerAuthResponse {
            access_token: raw_token,
            expires_at,
            customer: map_profile_row(scope.store_id(), profile_row),
        })
    }

    pub async fn authenticate_session(
        pool: &PgPool,
        store_id: StoreId,
        raw_token: &str,
    ) -> Result<CustomerProfileView, DomainError> {
        let trimmed = raw_token.trim();
        if trimmed.is_empty() {
            return Err(DomainError::Unauthorized {
                code: "MISSING_CUSTOMER_TOKEN",
                message: "Customer authentication token is required".to_string(),
            });
        }
        let token_hash = sha256_token_hex(trimmed);
        let row: Option<ProfileRow> = sqlx::query_as(
            r#"
            SELECT c.id, c.email, c.first_name, c.last_name, c.phone, c.locale, c.status,
                   c.email_verified_at, c.last_login_at, c.tags, c.metadata_json, c.created_at, c.updated_at
              FROM customer_sessions s
              JOIN customers c ON c.store_id = s.store_id AND c.id = s.customer_id
             WHERE s.store_id = $1
               AND s.token_sha256 = $2
               AND s.revoked_at IS NULL
               AND s.expires_at > now()
               AND c.status = 'active'
            "#,
        )
        .bind(store_id.as_uuid())
        .bind(&token_hash)
        .fetch_optional(pool)
        .await?;
        row.map(|r| map_profile_row(store_id, r))
            .ok_or_else(|| DomainError::Unauthorized {
                code: "INVALID_CUSTOMER_SESSION",
                message: "Customer session is invalid or expired".to_string(),
            })
    }

    pub async fn logout_session(
        pool: &PgPool,
        store_id: StoreId,
        raw_token: &str,
    ) -> Result<(), DomainError> {
        let token_hash = sha256_token_hex(raw_token.trim());
        sqlx::query(
            "UPDATE customer_sessions SET revoked_at = now() WHERE store_id = $1 AND token_sha256 = $2 AND revoked_at IS NULL",
        )
        .bind(store_id.as_uuid())
        .bind(&token_hash)
        .execute(pool)
        .await?;
        Ok(())
    }

    pub async fn request_password_reset(
        pool: &PgPool,
        scope: StoreScopeGuard,
        raw_email: &str,
    ) -> Result<Option<(CustomerId, String, String)>, DomainError> {
        let email = normalize_email(raw_email)?;
        let store_uuid = scope.store_id().as_uuid();
        let cust: Option<(Uuid,)> = sqlx::query_as(
            "SELECT id FROM customers WHERE store_id = $1 AND email = $2 AND status = 'active'",
        )
        .bind(store_uuid)
        .bind(&email)
        .fetch_optional(pool)
        .await?;
        let Some((cust_uuid,)) = cust else {
            return Ok(None);
        };
        let raw_token = generate_customer_token("fcrst");
        let token_hash = sha256_token_hex(&raw_token);
        let expires_at = Utc::now() + Duration::minutes(PASSWORD_RESET_TTL_MINUTES);
        sqlx::query(
            "INSERT INTO customer_password_resets (id, store_id, customer_id, token_sha256, expires_at) VALUES ($1, $2, $3, $4, $5)",
        )
        .bind(Uuid::new_v4())
        .bind(store_uuid)
        .bind(cust_uuid)
        .bind(&token_hash)
        .bind(expires_at)
        .execute(pool)
        .await?;
        Ok(Some((CustomerId::from_uuid(cust_uuid), email, raw_token)))
    }

    pub async fn reset_password(
        pool: &PgPool,
        scope: StoreScopeGuard,
        raw_token: &str,
        new_password: &str,
    ) -> Result<(), DomainError> {
        validate_password_strength(new_password)?;
        let token_hash = sha256_token_hex(raw_token.trim());
        let store_uuid = scope.store_id().as_uuid();
        let new_hash = hash_password(new_password)?;

        let mut tx = pool.begin().await?;
        let rec: Option<(Uuid, Uuid)> = sqlx::query_as(
            r#"
            SELECT id, customer_id
              FROM customer_password_resets
             WHERE store_id = $1
               AND token_sha256 = $2
               AND used_at IS NULL
               AND expires_at > now()
             FOR UPDATE
            "#,
        )
        .bind(store_uuid)
        .bind(&token_hash)
        .fetch_optional(&mut *tx)
        .await?;

        let Some((reset_id, customer_uuid)) = rec else {
            return Err(DomainError::Validation {
                code: "INVALID_RESET_TOKEN",
                message: "Password reset token is invalid or has expired".to_string(),
            });
        };

        sqlx::query("UPDATE customer_password_resets SET used_at = now() WHERE id = $1")
            .bind(reset_id)
            .execute(&mut *tx)
            .await?;
        sqlx::query(
            "UPDATE customers SET password_hash = $1, failed_login_attempts = 0, locked_until = NULL, updated_at = now() WHERE store_id = $2 AND id = $3",
        )
        .bind(&new_hash)
        .bind(store_uuid)
        .bind(customer_uuid)
        .execute(&mut *tx)
        .await?;
        sqlx::query(
            "UPDATE customer_sessions SET revoked_at = now() WHERE store_id = $1 AND customer_id = $2 AND revoked_at IS NULL",
        )
        .bind(store_uuid)
        .bind(customer_uuid)
        .execute(&mut *tx)
        .await?;
        tx.commit().await?;
        Ok(())
    }

    pub async fn update_profile(
        pool: &PgPool,
        store_id: StoreId,
        customer_id: CustomerId,
        input: &UpdateCustomerProfileInput,
    ) -> Result<CustomerProfileView, DomainError> {
        let store_uuid = store_id.as_uuid();
        let row: Option<ProfileRow> = sqlx::query_as(
            r#"
            UPDATE customers
               SET first_name = COALESCE($1, first_name),
                   last_name = COALESCE($2, last_name),
                   phone = COALESCE($3, phone),
                   locale = COALESCE($4, locale),
                   updated_at = now()
             WHERE store_id = $5 AND id = $6 AND status = 'active'
            RETURNING id, email, first_name, last_name, phone, locale, status,
                      email_verified_at, last_login_at, tags, metadata_json, created_at, updated_at
            "#,
        )
        .bind(input.first_name.as_deref().map(str::trim))
        .bind(input.last_name.as_deref().map(str::trim))
        .bind(input.phone.as_deref().map(str::trim))
        .bind(
            input
                .locale
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty()),
        )
        .bind(store_uuid)
        .bind(customer_id.as_uuid())
        .fetch_optional(pool)
        .await?;
        row.map(|r| map_profile_row(store_id, r))
            .ok_or_else(|| DomainError::NotFound {
                code: "CUSTOMER_NOT_FOUND",
                message: "Customer account not found".to_string(),
            })
    }

    pub async fn change_password(
        pool: &PgPool,
        store_id: StoreId,
        customer_id: CustomerId,
        current_password: &str,
        new_password: &str,
    ) -> Result<(), DomainError> {
        validate_password_strength(new_password)?;
        let store_uuid = store_id.as_uuid();
        let current_hash: Option<(Option<String>,)> = sqlx::query_as(
            "SELECT password_hash FROM customers WHERE store_id = $1 AND id = $2 AND status = 'active'",
        )
        .bind(store_uuid)
        .bind(customer_id.as_uuid())
        .fetch_optional(pool)
        .await?;
        let Some((Some(stored),)) = current_hash else {
            return Err(DomainError::Unauthorized {
                code: "INVALID_CURRENT_PASSWORD",
                message: "Current password is incorrect".to_string(),
            });
        };
        if !verify_password_constant_time(current_password, &stored).valid {
            return Err(DomainError::Unauthorized {
                code: "INVALID_CURRENT_PASSWORD",
                message: "Current password is incorrect".to_string(),
            });
        }
        let next_hash = hash_password(new_password)?;
        sqlx::query(
            "UPDATE customers SET password_hash = $1, updated_at = now() WHERE store_id = $2 AND id = $3",
        )
        .bind(&next_hash)
        .bind(store_uuid)
        .bind(customer_id.as_uuid())
        .execute(pool)
        .await?;
        Ok(())
    }

    pub async fn list_addresses(
        pool: &PgPool,
        store_id: StoreId,
        customer_id: CustomerId,
    ) -> Result<Vec<CustomerAddressView>, DomainError> {
        type Row = (
            Uuid,
            Option<String>,
            String,
            Option<String>,
            String,
            Option<String>,
            String,
            Option<String>,
            Option<String>,
            String,
            Option<String>,
            bool,
            bool,
            DateTime<Utc>,
        );
        let rows: Vec<Row> = sqlx::query_as(
            r#"
            SELECT id, label, recipient_name, company, line1, line2, city, region_code,
                   postal_code, trim(country_code), phone, is_default_shipping, is_default_billing, created_at
              FROM customer_addresses
             WHERE store_id = $1 AND customer_id = $2
             ORDER BY is_default_shipping DESC, is_default_billing DESC, created_at DESC
            "#,
        )
        .bind(store_id.as_uuid())
        .bind(customer_id.as_uuid())
        .fetch_all(pool)
        .await?;

        Ok(rows
            .into_iter()
            .map(|r| CustomerAddressView {
                id: r.0,
                customer_id,
                label: r.1,
                recipient_name: r.2,
                company: r.3,
                line1: r.4,
                line2: r.5,
                city: r.6,
                region_code: r.7,
                postal_code: r.8.unwrap_or_default(),
                country_code: r.9,
                phone: r.10,
                is_default_shipping: r.11,
                is_default_billing: r.12,
                created_at: r.13,
            })
            .collect())
    }

    pub async fn create_address(
        pool: &PgPool,
        store_id: StoreId,
        customer_id: CustomerId,
        input: &UpsertCustomerAddressInput,
    ) -> Result<CustomerAddressView, DomainError> {
        let cc = input.country_code.trim().to_ascii_uppercase();
        if cc.len() != 2 || !cc.chars().all(|c| c.is_ascii_uppercase()) {
            return Err(DomainError::Validation {
                code: "INVALID_COUNTRY_CODE",
                message: "country_code must be a 2-letter ISO 3166-1 code".to_string(),
            });
        }
        if input.recipient_name.trim().is_empty()
            || input.line1.trim().is_empty()
            || input.city.trim().is_empty()
        {
            return Err(DomainError::Validation {
                code: "INVALID_ADDRESS_FIELDS",
                message: "recipient_name, line1, and city are required".to_string(),
            });
        }
        let store_uuid = store_id.as_uuid();
        let cust_uuid = customer_id.as_uuid();
        let mut tx = pool.begin().await?;
        if input.is_default_shipping {
            sqlx::query(
                "UPDATE customer_addresses SET is_default_shipping = false WHERE store_id = $1 AND customer_id = $2",
            )
            .bind(store_uuid)
            .bind(cust_uuid)
            .execute(&mut *tx)
            .await?;
        }
        if input.is_default_billing {
            sqlx::query(
                "UPDATE customer_addresses SET is_default_billing = false WHERE store_id = $1 AND customer_id = $2",
            )
            .bind(store_uuid)
            .bind(cust_uuid)
            .execute(&mut *tx)
            .await?;
        }
        let addr_id = Uuid::new_v4();
        let postal = input
            .postal_code
            .as_deref()
            .unwrap_or("")
            .trim()
            .to_string();
        let created_at: DateTime<Utc> = sqlx::query_scalar(
            r#"
            INSERT INTO customer_addresses (
                id, store_id, customer_id, label, recipient_name, company, line1, line2,
                city, region_code, postal_code, country_code, phone, is_default_shipping, is_default_billing
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
            RETURNING created_at
            "#,
        )
        .bind(addr_id)
        .bind(store_uuid)
        .bind(cust_uuid)
        .bind(input.label.as_deref().map(str::trim).filter(|s| !s.is_empty()))
        .bind(input.recipient_name.trim())
        .bind(input.company.as_deref().map(str::trim).filter(|s| !s.is_empty()))
        .bind(input.line1.trim())
        .bind(input.line2.as_deref().map(str::trim).filter(|s| !s.is_empty()))
        .bind(input.city.trim())
        .bind(input.region_code.as_deref().map(str::trim).filter(|s| !s.is_empty()))
        .bind(&postal)
        .bind(&cc)
        .bind(input.phone.as_deref().map(str::trim).filter(|s| !s.is_empty()))
        .bind(input.is_default_shipping)
        .bind(input.is_default_billing)
        .fetch_one(&mut *tx)
        .await?;
        tx.commit().await?;

        Ok(CustomerAddressView {
            id: addr_id,
            customer_id,
            label: input.label.clone(),
            recipient_name: input.recipient_name.trim().to_string(),
            company: input.company.clone(),
            line1: input.line1.trim().to_string(),
            line2: input.line2.clone(),
            city: input.city.trim().to_string(),
            region_code: input.region_code.clone(),
            postal_code: postal,
            country_code: cc,
            phone: input.phone.clone(),
            is_default_shipping: input.is_default_shipping,
            is_default_billing: input.is_default_billing,
            created_at,
        })
    }

    pub async fn update_address(
        pool: &PgPool,
        store_id: StoreId,
        customer_id: CustomerId,
        address_id: Uuid,
        input: &UpsertCustomerAddressInput,
    ) -> Result<CustomerAddressView, DomainError> {
        let cc = input.country_code.trim().to_ascii_uppercase();
        if cc.len() != 2 || !cc.chars().all(|c| c.is_ascii_uppercase()) {
            return Err(DomainError::Validation {
                code: "INVALID_COUNTRY_CODE",
                message: "country_code must be a 2-letter ISO 3166-1 code".to_string(),
            });
        }
        let store_uuid = store_id.as_uuid();
        let cust_uuid = customer_id.as_uuid();
        let mut tx = pool.begin().await?;
        if input.is_default_shipping {
            sqlx::query(
                "UPDATE customer_addresses SET is_default_shipping = false WHERE store_id = $1 AND customer_id = $2",
            )
            .bind(store_uuid)
            .bind(cust_uuid)
            .execute(&mut *tx)
            .await?;
        }
        if input.is_default_billing {
            sqlx::query(
                "UPDATE customer_addresses SET is_default_billing = false WHERE store_id = $1 AND customer_id = $2",
            )
            .bind(store_uuid)
            .bind(cust_uuid)
            .execute(&mut *tx)
            .await?;
        }
        let postal = input
            .postal_code
            .as_deref()
            .unwrap_or("")
            .trim()
            .to_string();
        let created_at: Option<DateTime<Utc>> = sqlx::query_scalar(
            r#"
            UPDATE customer_addresses
               SET label = $1, recipient_name = $2, company = $3, line1 = $4, line2 = $5,
                   city = $6, region_code = $7, postal_code = $8, country_code = $9, phone = $10,
                   is_default_shipping = $11, is_default_billing = $12
             WHERE store_id = $13 AND customer_id = $14 AND id = $15
            RETURNING created_at
            "#,
        )
        .bind(
            input
                .label
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty()),
        )
        .bind(input.recipient_name.trim())
        .bind(
            input
                .company
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty()),
        )
        .bind(input.line1.trim())
        .bind(
            input
                .line2
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty()),
        )
        .bind(input.city.trim())
        .bind(
            input
                .region_code
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty()),
        )
        .bind(&postal)
        .bind(&cc)
        .bind(
            input
                .phone
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty()),
        )
        .bind(input.is_default_shipping)
        .bind(input.is_default_billing)
        .bind(store_uuid)
        .bind(cust_uuid)
        .bind(address_id)
        .fetch_optional(&mut *tx)
        .await?;

        let Some(created_at) = created_at else {
            return Err(DomainError::NotFound {
                code: "CUSTOMER_ADDRESS_NOT_FOUND",
                message: "Address not found".to_string(),
            });
        };
        tx.commit().await?;

        Ok(CustomerAddressView {
            id: address_id,
            customer_id,
            label: input.label.clone(),
            recipient_name: input.recipient_name.trim().to_string(),
            company: input.company.clone(),
            line1: input.line1.trim().to_string(),
            line2: input.line2.clone(),
            city: input.city.trim().to_string(),
            region_code: input.region_code.clone(),
            postal_code: postal,
            country_code: cc,
            phone: input.phone.clone(),
            is_default_shipping: input.is_default_shipping,
            is_default_billing: input.is_default_billing,
            created_at,
        })
    }

    pub async fn delete_address(
        pool: &PgPool,
        store_id: StoreId,
        customer_id: CustomerId,
        address_id: Uuid,
    ) -> Result<(), DomainError> {
        let res = sqlx::query(
            "DELETE FROM customer_addresses WHERE store_id = $1 AND customer_id = $2 AND id = $3",
        )
        .bind(store_id.as_uuid())
        .bind(customer_id.as_uuid())
        .bind(address_id)
        .execute(pool)
        .await?;
        if res.rows_affected() == 0 {
            return Err(DomainError::NotFound {
                code: "CUSTOMER_ADDRESS_NOT_FOUND",
                message: "Address not found".to_string(),
            });
        }
        Ok(())
    }

    pub async fn list_wishlist(
        pool: &PgPool,
        store_id: StoreId,
        customer_id: CustomerId,
    ) -> Result<Vec<CustomerWishlistItemView>, DomainError> {
        type Row = (
            Uuid,
            Uuid,
            Option<Uuid>,
            String,
            String,
            Option<String>,
            DateTime<Utc>,
        );
        let rows: Vec<Row> = sqlx::query_as(
            r#"
            SELECT w.id, w.product_id, w.variant_id, p.handle, p.title,
                   (SELECT pm.public_url FROM product_media pm
                     WHERE pm.store_id = p.store_id AND pm.product_id = p.id
                     ORDER BY pm.position ASC LIMIT 1) AS image_url,
                   w.created_at
              FROM customer_wishlists w
              JOIN products p ON p.store_id = w.store_id AND p.id = w.product_id
             WHERE w.store_id = $1 AND w.customer_id = $2 AND p.status = 'active' AND p.deleted_at IS NULL
             ORDER BY w.created_at DESC
            "#,
        )
        .bind(store_id.as_uuid())
        .bind(customer_id.as_uuid())
        .fetch_all(pool)
        .await?;

        Ok(rows
            .into_iter()
            .map(|r| CustomerWishlistItemView {
                id: r.0,
                product_id: ProductId::from_uuid(r.1),
                variant_id: r.2.map(VariantId::from_uuid),
                product_handle: r.3,
                product_title: r.4,
                image_url: r.5,
                created_at: r.6,
            })
            .collect())
    }

    pub async fn add_wishlist_item(
        pool: &PgPool,
        store_id: StoreId,
        customer_id: CustomerId,
        product_id: ProductId,
        variant_id: Option<VariantId>,
    ) -> Result<Uuid, DomainError> {
        let id = Uuid::new_v4();
        let returned_id: Uuid = sqlx::query_scalar(
            r#"
            INSERT INTO customer_wishlists (id, store_id, customer_id, product_id, variant_id)
            VALUES ($1, $2, $3, $4, $5)
            ON CONFLICT (store_id, customer_id, product_id) DO UPDATE
               SET variant_id = COALESCE(EXCLUDED.variant_id, customer_wishlists.variant_id)
            RETURNING id
            "#,
        )
        .bind(id)
        .bind(store_id.as_uuid())
        .bind(customer_id.as_uuid())
        .bind(product_id.as_uuid())
        .bind(variant_id.map(VariantId::as_uuid))
        .fetch_one(pool)
        .await?;
        Ok(returned_id)
    }

    pub async fn remove_wishlist_item(
        pool: &PgPool,
        store_id: StoreId,
        customer_id: CustomerId,
        product_id: ProductId,
    ) -> Result<(), DomainError> {
        sqlx::query(
            "DELETE FROM customer_wishlists WHERE store_id = $1 AND customer_id = $2 AND product_id = $3",
        )
        .bind(store_id.as_uuid())
        .bind(customer_id.as_uuid())
        .bind(product_id.as_uuid())
        .execute(pool)
        .await?;
        Ok(())
    }

    // =========================================================================
    // ADMIN CRM: CUSTOMER CRUD, NOTES & CUSTOMER GROUPS
    // =========================================================================

    pub async fn admin_create_customer(
        pool: &PgPool,
        scope: StoreScopeGuard,
        actor_id: UserId,
        request_id: RequestId,
        input: &AdminCreateCustomerInput,
    ) -> Result<CustomerProfileView, DomainError> {
        let email = normalize_email(&input.email)?;
        let password_hash = match input
            .password
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            Some(pw) => {
                validate_password_strength(pw)?;
                Some(hash_password(pw)?)
            }
            None => None,
        };
        let locale = input
            .locale
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("en-US");
        let id = Uuid::new_v4();
        let store_uuid = scope.store_id().as_uuid();
        let mut tx = pool.begin().await?;
        let row: ProfileRow = sqlx::query_as(
            r#"
            INSERT INTO customers (
                id, store_id, email, password_hash, first_name, last_name, phone, locale, status, tags
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'active', $9)
            RETURNING id, email, first_name, last_name, phone, locale, status,
                      email_verified_at, last_login_at, tags, metadata_json, created_at, updated_at
            "#,
        )
        .bind(id)
        .bind(store_uuid)
        .bind(&email)
        .bind(password_hash)
        .bind(input.first_name.as_deref().map(str::trim).filter(|s| !s.is_empty()))
        .bind(input.last_name.as_deref().map(str::trim).filter(|s| !s.is_empty()))
        .bind(input.phone.as_deref().map(str::trim).filter(|s| !s.is_empty()))
        .bind(locale)
        .bind(&input.tags)
        .fetch_one(&mut *tx)
        .await
        .map_err(|e| {
            if e.to_string().contains("duplicate key") {
                DomainError::Conflict {
                    code: "CUSTOMER_EMAIL_EXISTS",
                    message: format!("Customer '{email}' already exists"),
                }
            } else {
                DomainError::from(e)
            }
        })?;

        PgAuditRepository::record_in_tx(
            &mut tx,
            &NewAuditEvent {
                store_id: Some(scope.store_id()),
                actor_type: AuditActorType::Staff,
                actor_id: actor_id.as_uuid().to_string(),
                action: "customer.created".to_string(),
                target_type: "customer".to_string(),
                target_id: id.to_string(),
                request_id,
                ip_hash: None,
                metadata: serde_json::json!({}),
            },
        )
        .await?;
        tx.commit().await?;
        Ok(map_profile_row(scope.store_id(), row))
    }

    pub async fn admin_update_customer(
        pool: &PgPool,
        scope: StoreScopeGuard,
        actor_id: UserId,
        request_id: RequestId,
        customer_id: CustomerId,
        input: &AdminUpdateCustomerInput,
    ) -> Result<CustomerProfileView, DomainError> {
        if let Some(st) = input.status.as_deref() {
            if !matches!(st, "active" | "disabled") {
                return Err(DomainError::Validation {
                    code: "INVALID_CUSTOMER_STATUS",
                    message: "status must be 'active' or 'disabled'".to_string(),
                });
            }
        }
        let store_uuid = scope.store_id().as_uuid();
        let mut tx = pool.begin().await?;
        let row: Option<ProfileRow> = sqlx::query_as(
            r#"
            UPDATE customers
               SET first_name = COALESCE($1, first_name),
                   last_name = COALESCE($2, last_name),
                   phone = COALESCE($3, phone),
                   locale = COALESCE($4, locale),
                   status = COALESCE($5, status),
                   tags = COALESCE($6, tags),
                   updated_at = now()
             WHERE store_id = $7 AND id = $8 AND anonymized_at IS NULL
            RETURNING id, email, first_name, last_name, phone, locale, status,
                      email_verified_at, last_login_at, tags, metadata_json, created_at, updated_at
            "#,
        )
        .bind(input.first_name.as_deref().map(str::trim))
        .bind(input.last_name.as_deref().map(str::trim))
        .bind(input.phone.as_deref().map(str::trim))
        .bind(
            input
                .locale
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty()),
        )
        .bind(input.status.as_deref())
        .bind(input.tags.as_ref())
        .bind(store_uuid)
        .bind(customer_id.as_uuid())
        .fetch_optional(&mut *tx)
        .await?;

        let Some(row) = row else {
            return Err(DomainError::NotFound {
                code: "CUSTOMER_NOT_FOUND",
                message: "Customer not found or already anonymized".to_string(),
            });
        };

        if input.status.as_deref() == Some("disabled") {
            sqlx::query(
                "UPDATE customer_sessions SET revoked_at = now() WHERE store_id = $1 AND customer_id = $2 AND revoked_at IS NULL",
            )
            .bind(store_uuid)
            .bind(customer_id.as_uuid())
            .execute(&mut *tx)
            .await?;
        }

        PgAuditRepository::record_in_tx(
            &mut tx,
            &NewAuditEvent {
                store_id: Some(scope.store_id()),
                actor_type: AuditActorType::Staff,
                actor_id: actor_id.as_uuid().to_string(),
                action: "customer.updated".to_string(),
                target_type: "customer".to_string(),
                target_id: customer_id.as_uuid().to_string(),
                request_id,
                ip_hash: None,
                metadata: serde_json::json!({}),
            },
        )
        .await?;
        tx.commit().await?;
        Ok(map_profile_row(scope.store_id(), row))
    }

    pub async fn list_notes(
        pool: &PgPool,
        store_id: StoreId,
        customer_id: CustomerId,
    ) -> Result<Vec<CustomerNoteView>, DomainError> {
        let rows: Vec<(Uuid, Option<Uuid>, String, DateTime<Utc>)> = sqlx::query_as(
            "SELECT id, author_user_id, body, created_at FROM customer_notes WHERE store_id = $1 AND customer_id = $2 ORDER BY created_at DESC LIMIT 100",
        )
        .bind(store_id.as_uuid())
        .bind(customer_id.as_uuid())
        .fetch_all(pool)
        .await?;
        Ok(rows
            .into_iter()
            .map(|(id, author, body, created_at)| CustomerNoteView {
                id,
                customer_id,
                author_user_id: author.map(UserId::from_uuid),
                body,
                created_at,
            })
            .collect())
    }

    pub async fn add_note(
        pool: &PgPool,
        scope: StoreScopeGuard,
        actor_id: UserId,
        customer_id: CustomerId,
        body: &str,
    ) -> Result<CustomerNoteView, DomainError> {
        let clean = body.trim();
        if clean.is_empty() || clean.len() > 2000 {
            return Err(DomainError::Validation {
                code: "INVALID_NOTE_BODY",
                message: "Note body must be 1..2000 characters".to_string(),
            });
        }
        let id = Uuid::new_v4();
        let created_at: DateTime<Utc> = sqlx::query_scalar(
            "INSERT INTO customer_notes (id, store_id, customer_id, author_user_id, body) VALUES ($1, $2, $3, $4, $5) RETURNING created_at",
        )
        .bind(id)
        .bind(scope.store_id().as_uuid())
        .bind(customer_id.as_uuid())
        .bind(actor_id.as_uuid())
        .bind(clean)
        .fetch_one(pool)
        .await?;
        Ok(CustomerNoteView {
            id,
            customer_id,
            author_user_id: Some(actor_id),
            body: clean.to_string(),
            created_at,
        })
    }

    pub async fn delete_note(
        pool: &PgPool,
        store_id: StoreId,
        customer_id: CustomerId,
        note_id: Uuid,
    ) -> Result<(), DomainError> {
        sqlx::query(
            "DELETE FROM customer_notes WHERE store_id = $1 AND customer_id = $2 AND id = $3",
        )
        .bind(store_id.as_uuid())
        .bind(customer_id.as_uuid())
        .bind(note_id)
        .execute(pool)
        .await?;
        Ok(())
    }

    pub async fn list_groups(
        pool: &PgPool,
        store_id: StoreId,
    ) -> Result<Vec<CustomerGroupView>, DomainError> {
        let rows: Vec<(Uuid, String, String, i64, DateTime<Utc>)> = sqlx::query_as(
            r#"
            SELECT g.id, g.code, g.name,
                   (SELECT COUNT(*)::bigint FROM customer_group_memberships m
                     WHERE m.store_id = g.store_id AND m.customer_group_id = g.id) AS member_count,
                   g.created_at
              FROM customer_groups g
             WHERE g.store_id = $1
             ORDER BY g.created_at DESC
            "#,
        )
        .bind(store_id.as_uuid())
        .fetch_all(pool)
        .await?;
        Ok(rows
            .into_iter()
            .map(
                |(id, code, name, member_count, created_at)| CustomerGroupView {
                    id,
                    store_id,
                    code,
                    name,
                    member_count,
                    created_at,
                },
            )
            .collect())
    }

    pub async fn create_group(
        pool: &PgPool,
        store_id: StoreId,
        code: &str,
        name: &str,
    ) -> Result<CustomerGroupView, DomainError> {
        let clean_code = code.trim().to_ascii_lowercase();
        let clean_name = name.trim();
        if clean_code.len() < 2 || clean_code.len() > 64 || clean_name.is_empty() {
            return Err(DomainError::Validation {
                code: "INVALID_CUSTOMER_GROUP",
                message: "Valid group code (2..64 chars) and name are required".to_string(),
            });
        }
        let id = Uuid::new_v4();
        let created_at: DateTime<Utc> = sqlx::query_scalar(
            "INSERT INTO customer_groups (id, store_id, code, name) VALUES ($1, $2, $3, $4) RETURNING created_at",
        )
        .bind(id)
        .bind(store_id.as_uuid())
        .bind(&clean_code)
        .bind(clean_name)
        .fetch_one(pool)
        .await
        .map_err(|e| {
            if e.to_string().contains("duplicate key") {
                DomainError::Conflict {
                    code: "CUSTOMER_GROUP_CODE_EXISTS",
                    message: format!("Customer group code '{clean_code}' already exists"),
                }
            } else {
                DomainError::from(e)
            }
        })?;
        Ok(CustomerGroupView {
            id,
            store_id,
            code: clean_code,
            name: clean_name.to_string(),
            member_count: 0,
            created_at,
        })
    }

    pub async fn update_group(
        pool: &PgPool,
        store_id: StoreId,
        group_id: Uuid,
        name: &str,
    ) -> Result<CustomerGroupView, DomainError> {
        let clean_name = name.trim();
        if clean_name.is_empty() {
            return Err(DomainError::Validation {
                code: "INVALID_CUSTOMER_GROUP",
                message: "Group name is required".to_string(),
            });
        }
        let row: Option<(String, DateTime<Utc>, i64)> = sqlx::query_as(
            r#"
            UPDATE customer_groups g
               SET name = $1
             WHERE g.store_id = $2 AND g.id = $3
            RETURNING g.code, g.created_at,
                      (SELECT COUNT(*)::bigint FROM customer_group_memberships m
                        WHERE m.store_id = g.store_id AND m.customer_group_id = g.id)
            "#,
        )
        .bind(clean_name)
        .bind(store_id.as_uuid())
        .bind(group_id)
        .fetch_optional(pool)
        .await?;
        let Some((code, created_at, member_count)) = row else {
            return Err(DomainError::NotFound {
                code: "CUSTOMER_GROUP_NOT_FOUND",
                message: "Customer group not found".to_string(),
            });
        };
        Ok(CustomerGroupView {
            id: group_id,
            store_id,
            code,
            name: clean_name.to_string(),
            member_count,
            created_at,
        })
    }

    pub async fn delete_group(
        pool: &PgPool,
        store_id: StoreId,
        group_id: Uuid,
    ) -> Result<(), DomainError> {
        sqlx::query("DELETE FROM customer_groups WHERE store_id = $1 AND id = $2")
            .bind(store_id.as_uuid())
            .bind(group_id)
            .execute(pool)
            .await?;
        Ok(())
    }

    pub async fn add_customer_to_group(
        pool: &PgPool,
        store_id: StoreId,
        group_id: Uuid,
        customer_id: CustomerId,
    ) -> Result<(), DomainError> {
        sqlx::query(
            r#"
            INSERT INTO customer_group_memberships (store_id, customer_group_id, customer_id)
            VALUES ($1, $2, $3)
            ON CONFLICT DO NOTHING
            "#,
        )
        .bind(store_id.as_uuid())
        .bind(group_id)
        .bind(customer_id.as_uuid())
        .execute(pool)
        .await?;
        Ok(())
    }

    pub async fn remove_customer_from_group(
        pool: &PgPool,
        store_id: StoreId,
        group_id: Uuid,
        customer_id: CustomerId,
    ) -> Result<(), DomainError> {
        sqlx::query(
            "DELETE FROM customer_group_memberships WHERE store_id = $1 AND customer_group_id = $2 AND customer_id = $3",
        )
        .bind(store_id.as_uuid())
        .bind(group_id)
        .bind(customer_id.as_uuid())
        .execute(pool)
        .await?;
        Ok(())
    }
}
