//! Wave 3 M3.6: Enterprise OIDC/SAML SSO Providers & SCIM 2.0 User Provisioning (`enterprise_sso.rs`).

use chrono::{DateTime, Utc};
use ferqora_foundation::{DomainError, RequestId, StoreId, UserId};
use ferqora_observability::{AuditActorType, NewAuditEvent, PgAuditRepository};
use ferqora_store::StoreScopeGuard;
use serde::{Deserialize, Serialize};
use sqlx::PgPool;
use uuid::Uuid;

use crate::{decrypt_secret_aead_fqmf2, encrypt_secret_aead_fqmf2, SecretAeadContext};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EnterpriseSsoProviderView {
    pub id: Uuid,
    pub store_id: StoreId,
    pub provider_kind: String,
    pub slug: String,
    pub issuer_url: String,
    pub client_id: String,
    pub has_secret: bool,
    pub secret_hint: Option<String>,
    pub enabled: bool,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ScimUserView {
    pub id: Uuid,
    pub external_id: String,
    pub email: String,
    pub full_name: String,
    pub role_slug: String,
    pub active: bool,
    pub linked_user_id: Option<UserId>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct UpsertSsoProviderInput {
    pub provider_kind: String,
    pub slug: String,
    pub issuer_url: String,
    pub client_id: String,
    pub client_secret: Option<String>,
    pub enabled: bool,
}

#[derive(Debug, Clone, Deserialize)]
pub struct ScimUpsertUserInput {
    pub external_id: String,
    pub email: String,
    pub full_name: String,
    pub role_slug: String,
    pub active: bool,
}

pub struct PgEnterpriseIdentityRepository;

impl PgEnterpriseIdentityRepository {
    pub async fn upsert_sso_provider(
        pool: &PgPool,
        scope: StoreScopeGuard,
        actor_id: UserId,
        request_id: RequestId,
        master_key: &[u8],
        input: &UpsertSsoProviderInput,
    ) -> Result<EnterpriseSsoProviderView, DomainError> {
        let kind = input.provider_kind.trim().to_ascii_lowercase();
        if !matches!(kind.as_str(), "oidc" | "saml") {
            return Err(DomainError::Validation {
                code: "INVALID_SSO_PROVIDER_KIND",
                message: "provider_kind must be oidc or saml".to_string(),
            });
        }
        let issuer = input.issuer_url.trim();
        if !issuer.starts_with("https://")
            || issuer.len() < 12
            || issuer.contains(char::is_whitespace)
        {
            return Err(DomainError::Validation {
                code: "SSO_HTTPS_REQUIRED",
                message: "SSO issuer_url must be a valid https:// URL".to_string(),
            });
        }
        let slug = input.slug.trim().to_ascii_lowercase();
        let store_uuid = scope.store_id().as_uuid();

        let (ct_opt, hint_opt): (Option<Vec<u8>>, Option<String>) = if let Some(sec) = input
            .client_secret
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            let ct = encrypt_secret_aead_fqmf2(
                master_key,
                SecretAeadContext {
                    purpose: "enterprise_sso_secret_v1",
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
        let (pid, has_secret, ret_hint, updated_at): (Uuid, bool, Option<String>, DateTime<Utc>) =
            sqlx::query_as(
                r#"
                INSERT INTO enterprise_sso_providers (
                    id, store_id, provider_kind, slug, issuer_url, client_id,
                    client_secret_ciphertext, secret_hint, enabled, updated_by, updated_at
                ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, now())
                ON CONFLICT (store_id, slug) DO UPDATE SET
                    provider_kind = EXCLUDED.provider_kind,
                    issuer_url = EXCLUDED.issuer_url,
                    client_id = EXCLUDED.client_id,
                    client_secret_ciphertext = COALESCE(EXCLUDED.client_secret_ciphertext, enterprise_sso_providers.client_secret_ciphertext),
                    secret_hint = COALESCE(EXCLUDED.secret_hint, enterprise_sso_providers.secret_hint),
                    enabled = EXCLUDED.enabled,
                    updated_by = EXCLUDED.updated_by,
                    updated_at = now()
                RETURNING id, (client_secret_ciphertext IS NOT NULL), secret_hint, updated_at
                "#,
            )
            .bind(Uuid::new_v4())
            .bind(store_uuid)
            .bind(&kind)
            .bind(&slug)
            .bind(input.issuer_url.trim())
            .bind(input.client_id.trim())
            .bind(ct_opt.as_deref())
            .bind(hint_opt.as_deref())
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
                action: "enterprise.sso.upserted".to_string(),
                target_type: "enterprise_sso_provider".to_string(),
                target_id: pid.to_string(),
                request_id,
                ip_hash: None,
                metadata: serde_json::json!({ "provider_kind": kind, "slug": slug, "enabled": input.enabled }),
            },
        )
        .await?;
        tx.commit().await?;

        Ok(EnterpriseSsoProviderView {
            id: pid,
            store_id: scope.store_id(),
            provider_kind: kind,
            slug,
            issuer_url: input.issuer_url.trim().to_string(),
            client_id: input.client_id.trim().to_string(),
            has_secret,
            secret_hint: ret_hint,
            enabled: input.enabled,
            updated_at,
        })
    }

    pub async fn decrypt_sso_secret(
        pool: &PgPool,
        scope: StoreScopeGuard,
        master_key: &[u8],
        slug: &str,
    ) -> Result<Option<String>, DomainError> {
        let store_uuid = scope.store_id().as_uuid();
        let row: Option<(Vec<u8>,)> = sqlx::query_as(
            "SELECT client_secret_ciphertext FROM enterprise_sso_providers WHERE store_id = $1 AND slug = $2 AND client_secret_ciphertext IS NOT NULL",
        )
        .bind(store_uuid)
        .bind(slug.trim().to_ascii_lowercase())
        .fetch_optional(pool)
        .await?;
        let Some((blob,)) = row else {
            return Ok(None);
        };
        let plain = decrypt_secret_aead_fqmf2(
            master_key,
            SecretAeadContext {
                purpose: "enterprise_sso_secret_v1",
                key_version: 1,
                owner_id: store_uuid,
                subject_id: store_uuid,
            },
            &blob,
        )?;
        Ok(Some(String::from_utf8_lossy(&plain).to_string()))
    }

    pub async fn scim_upsert_user(
        pool: &PgPool,
        scope: StoreScopeGuard,
        actor_id: UserId,
        request_id: RequestId,
        input: &ScimUpsertUserInput,
    ) -> Result<ScimUserView, DomainError> {
        let role = input.role_slug.trim();
        if !matches!(
            role,
            "owner"
                | "store_admin"
                | "catalog_manager"
                | "orders_agent"
                | "finance_auditor"
                | "support_agent"
        ) {
            return Err(DomainError::Validation {
                code: "INVALID_SCIM_ROLE",
                message: format!("Unsupported SCIM role_slug '{role}'"),
            });
        }
        let email = input.email.trim().to_ascii_lowercase();
        let store_uuid = scope.store_id().as_uuid();
        let mut tx = pool.begin().await?;

        // Link existing user or provision federated staff user strictly within store tenant scope
        let existing_uid: Option<(Uuid,)> =
            sqlx::query_as("SELECT id FROM users WHERE email = $1 FOR UPDATE")
                .bind(&email)
                .fetch_optional(&mut *tx)
                .await?;
        let role_id_opt: Option<(Uuid,)> = sqlx::query_as(
            "SELECT id FROM roles WHERE (store_id = $1 OR store_id IS NULL) AND code = $2 ORDER BY store_id NULLS LAST LIMIT 1",
        )
        .bind(store_uuid)
        .bind(role)
        .fetch_optional(&mut *tx)
        .await?;

        let user_id = if let Some((uid,)) = existing_uid {
            // Never mutate global `users.status` or revoke sessions in other stores from a tenant SCIM call.
            if let Some((role_id,)) = role_id_opt {
                sqlx::query(
                    r#"
                    INSERT INTO staff_memberships (id, store_id, user_id, role_id, active)
                    VALUES ($1, $2, $3, $4, $5)
                    ON CONFLICT (store_id, user_id) DO UPDATE SET
                        role_id = EXCLUDED.role_id,
                        active = EXCLUDED.active
                    "#,
                )
                .bind(Uuid::new_v4())
                .bind(store_uuid)
                .bind(uid)
                .bind(role_id)
                .bind(input.active)
                .execute(&mut *tx)
                .await?;
            } else {
                sqlx::query(
                    "UPDATE staff_memberships SET active = $1 WHERE store_id = $2 AND user_id = $3",
                )
                .bind(input.active)
                .bind(store_uuid)
                .bind(uid)
                .execute(&mut *tx)
                .await?;
            }
            if !input.active {
                sqlx::query(
                    "UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND store_id = $2 AND revoked_at IS NULL",
                )
                .bind(uid)
                .bind(store_uuid)
                .execute(&mut *tx)
                .await?;
            }
            uid
        } else {
            let uid = Uuid::new_v4();
            let next_status = if input.active { "active" } else { "disabled" };
            sqlx::query(
                "INSERT INTO users (id, email, password_hash, full_name, status, mfa_enforced) VALUES ($1, $2, '$sso-federated$disabled', $3, $4, true)",
            )
            .bind(uid)
            .bind(&email)
            .bind(input.full_name.trim())
            .bind(next_status)
            .execute(&mut *tx)
            .await?;
            if let Some((role_id,)) = role_id_opt {
                sqlx::query(
                    r#"
                    INSERT INTO staff_memberships (id, store_id, user_id, role_id, active)
                    VALUES ($1, $2, $3, $4, $5)
                    ON CONFLICT (store_id, user_id) DO UPDATE SET
                        role_id = EXCLUDED.role_id,
                        active = EXCLUDED.active
                    "#,
                )
                .bind(Uuid::new_v4())
                .bind(store_uuid)
                .bind(uid)
                .bind(role_id)
                .bind(input.active)
                .execute(&mut *tx)
                .await?;
            }
            uid
        };

        let (scim_id, updated_at): (Uuid, DateTime<Utc>) = sqlx::query_as(
            r#"
            INSERT INTO scim_directory_users (
                id, store_id, external_id, email, full_name, role_slug, active, linked_user_id, updated_at
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now())
            ON CONFLICT (store_id, external_id) DO UPDATE SET
                email = EXCLUDED.email,
                full_name = EXCLUDED.full_name,
                role_slug = EXCLUDED.role_slug,
                active = EXCLUDED.active,
                linked_user_id = EXCLUDED.linked_user_id,
                updated_at = now()
            RETURNING id, updated_at
            "#,
        )
        .bind(Uuid::new_v4())
        .bind(store_uuid)
        .bind(input.external_id.trim())
        .bind(&email)
        .bind(input.full_name.trim())
        .bind(role)
        .bind(input.active)
        .bind(user_id)
        .fetch_one(&mut *tx)
        .await?;

        PgAuditRepository::record_in_tx(
            &mut tx,
            &NewAuditEvent {
                store_id: Some(scope.store_id()),
                actor_type: AuditActorType::Staff,
                actor_id: actor_id.as_uuid().to_string(),
                action: if input.active {
                    "scim.user.provisioned"
                } else {
                    "scim.user.deactivated"
                }
                .to_string(),
                target_type: "scim_user".to_string(),
                target_id: scim_id.to_string(),
                request_id,
                ip_hash: None,
                metadata: serde_json::json!({ "email": email, "active": input.active }),
            },
        )
        .await?;
        tx.commit().await?;

        Ok(ScimUserView {
            id: scim_id,
            external_id: input.external_id.trim().to_string(),
            email,
            full_name: input.full_name.trim().to_string(),
            role_slug: role.to_string(),
            active: input.active,
            linked_user_id: Some(UserId::from_uuid(user_id)),
            updated_at,
        })
    }
}

// =============================================================================
// OIDC AUTHORIZATION CODE + PKCE (RFC 7636) & ID TOKEN VERIFICATION (RFC 7519)
// =============================================================================

const B64URL_ALPHABET: &[u8; 64] =
    b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

fn b64url_encode(input: &[u8]) -> String {
    let mut out = String::with_capacity((input.len() * 4).div_ceil(3));
    let mut i = 0;
    while i + 3 <= input.len() {
        let n =
            (u32::from(input[i]) << 16) | (u32::from(input[i + 1]) << 8) | u32::from(input[i + 2]);
        out.push(B64URL_ALPHABET[((n >> 18) & 0x3f) as usize] as char);
        out.push(B64URL_ALPHABET[((n >> 12) & 0x3f) as usize] as char);
        out.push(B64URL_ALPHABET[((n >> 6) & 0x3f) as usize] as char);
        out.push(B64URL_ALPHABET[(n & 0x3f) as usize] as char);
        i += 3;
    }
    let rem = input.len() - i;
    if rem == 1 {
        let n = u32::from(input[i]) << 16;
        out.push(B64URL_ALPHABET[((n >> 18) & 0x3f) as usize] as char);
        out.push(B64URL_ALPHABET[((n >> 12) & 0x3f) as usize] as char);
    } else if rem == 2 {
        let n = (u32::from(input[i]) << 16) | (u32::from(input[i + 1]) << 8);
        out.push(B64URL_ALPHABET[((n >> 18) & 0x3f) as usize] as char);
        out.push(B64URL_ALPHABET[((n >> 12) & 0x3f) as usize] as char);
        out.push(B64URL_ALPHABET[((n >> 6) & 0x3f) as usize] as char);
    }
    out
}

fn b64url_decode(input: &str) -> Result<Vec<u8>, DomainError> {
    let clean = input.trim_end_matches('=');
    let mut vals = Vec::with_capacity(clean.len());
    for b in clean.bytes() {
        let v = match b {
            b'A'..=b'Z' => b - b'A',
            b'a'..=b'z' => b - b'a' + 26,
            b'0'..=b'9' => b - b'0' + 52,
            b'-' => 62,
            b'_' => 63,
            _ => {
                return Err(DomainError::Validation {
                    code: "OIDC_INVALID_BASE64URL",
                    message: "Invalid base64url character in JWT".to_string(),
                });
            }
        };
        vals.push(v);
    }
    if vals.len() % 4 == 1 {
        return Err(DomainError::Validation {
            code: "OIDC_INVALID_BASE64URL",
            message: "Invalid base64url length in JWT".to_string(),
        });
    }
    let mut out = Vec::with_capacity((vals.len() * 3) / 4);
    let mut i = 0;
    while i + 4 <= vals.len() {
        let n = (u32::from(vals[i]) << 18)
            | (u32::from(vals[i + 1]) << 12)
            | (u32::from(vals[i + 2]) << 6)
            | u32::from(vals[i + 3]);
        out.push(((n >> 16) & 0xff) as u8);
        out.push(((n >> 8) & 0xff) as u8);
        out.push((n & 0xff) as u8);
        i += 4;
    }
    let rem = vals.len() - i;
    if rem == 2 {
        let n = (u32::from(vals[i]) << 18) | (u32::from(vals[i + 1]) << 12);
        out.push(((n >> 16) & 0xff) as u8);
    } else if rem == 3 {
        let n = (u32::from(vals[i]) << 18)
            | (u32::from(vals[i + 1]) << 12)
            | (u32::from(vals[i + 2]) << 6);
        out.push(((n >> 16) & 0xff) as u8);
        out.push(((n >> 8) & 0xff) as u8);
    }
    Ok(out)
}

fn percent_encode_query(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for b in s.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(b as char);
            }
            other => {
                out.push('%');
                out.push_str(&format!("{other:02X}"));
            }
        }
    }
    out
}

#[derive(Debug, Clone)]
pub struct ConsumedSsoAuthState {
    pub nonce: String,
    pub code_verifier: String,
    pub redirect_uri: String,
}

impl PgEnterpriseIdentityRepository {
    /// Persists a short-lived single-use OIDC PKCE authorization state (10-minute TTL) in PostgreSQL.
    pub async fn store_sso_auth_state(
        pool: &PgPool,
        store_id: StoreId,
        provider_slug: &str,
        pkce: &OidcPkceChallenge,
        redirect_uri: &str,
    ) -> Result<(), DomainError> {
        use sha2::{Digest, Sha256};

        let state_sha256 = hex::encode(Sha256::digest(pkce.state.as_bytes()));
        let expires_at = Utc::now() + chrono::Duration::minutes(10);
        let _ = sqlx::query("DELETE FROM enterprise_sso_auth_states WHERE expires_at <= now()")
            .execute(pool)
            .await;

        sqlx::query(
            r#"
            INSERT INTO enterprise_sso_auth_states (
                state_sha256, store_id, provider_slug, nonce, code_verifier, redirect_uri, expires_at
            ) VALUES ($1, $2, $3, $4, $5, $6, $7)
            "#,
        )
        .bind(&state_sha256)
        .bind(store_id.as_uuid())
        .bind(provider_slug.trim().to_ascii_lowercase())
        .bind(&pkce.nonce)
        .bind(&pkce.code_verifier)
        .bind(redirect_uri.trim())
        .bind(expires_at)
        .execute(pool)
        .await?;
        Ok(())
    }

    /// Atomically consumes a single-use OIDC PKCE authorization state (`DELETE ... RETURNING`).
    pub async fn consume_sso_auth_state(
        pool: &PgPool,
        store_id: StoreId,
        provider_slug: &str,
        raw_state: &str,
    ) -> Result<ConsumedSsoAuthState, DomainError> {
        use sha2::{Digest, Sha256};

        let state_sha256 = hex::encode(Sha256::digest(raw_state.trim().as_bytes()));
        let row: Option<(String, String, String)> = sqlx::query_as(
            r#"
            DELETE FROM enterprise_sso_auth_states
             WHERE state_sha256 = $1
               AND store_id = $2
               AND provider_slug = $3
               AND expires_at > now()
            RETURNING nonce, code_verifier, redirect_uri
            "#,
        )
        .bind(&state_sha256)
        .bind(store_id.as_uuid())
        .bind(provider_slug.trim().to_ascii_lowercase())
        .fetch_optional(pool)
        .await?;

        let (nonce, code_verifier, redirect_uri) =
            row.ok_or_else(|| DomainError::Unauthorized {
                code: "OIDC_INVALID_OR_EXPIRED_STATE",
                message: "OIDC authorization state is invalid, expired, or already consumed"
                    .to_string(),
            })?;
        Ok(ConsumedSsoAuthState {
            nonce,
            code_verifier,
            redirect_uri,
        })
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct OidcPkceChallenge {
    pub code_verifier: String,
    pub code_challenge: String,
    pub code_challenge_method: String,
    pub state: String,
    pub nonce: String,
}

/// Generates a cryptographically random RFC 7636 `S256` PKCE verifier/challenge, `state`, and `nonce`.
pub fn generate_oidc_pkce_challenge() -> OidcPkceChallenge {
    use rand::RngCore;
    use sha2::{Digest, Sha256};

    let mut rng = rand::rngs::OsRng;
    let mut verifier_raw = [0_u8; 32];
    let mut state_raw = [0_u8; 24];
    let mut nonce_raw = [0_u8; 24];
    rng.fill_bytes(&mut verifier_raw);
    rng.fill_bytes(&mut state_raw);
    rng.fill_bytes(&mut nonce_raw);

    let code_verifier = b64url_encode(&verifier_raw);
    let challenge_digest = Sha256::digest(code_verifier.as_bytes());
    let code_challenge = b64url_encode(&challenge_digest);

    OidcPkceChallenge {
        code_verifier,
        code_challenge,
        code_challenge_method: "S256".to_string(),
        state: b64url_encode(&state_raw),
        nonce: b64url_encode(&nonce_raw),
    }
}

#[derive(Debug, Clone)]
pub struct OidcAuthorizeUrlParams<'a> {
    pub authorization_endpoint: &'a str,
    pub client_id: &'a str,
    pub redirect_uri: &'a str,
    pub scope: &'a str,
    pub pkce: &'a OidcPkceChallenge,
}

/// Builds a compliant OIDC Authorization Code + PKCE (`S256`) redirect URL.
pub fn build_oidc_authorization_url(
    params: &OidcAuthorizeUrlParams<'_>,
) -> Result<String, DomainError> {
    let ep = params.authorization_endpoint.trim();
    if !ep.starts_with("https://") {
        return Err(DomainError::Validation {
            code: "OIDC_HTTPS_REQUIRED",
            message: "OIDC authorization_endpoint must use https://".to_string(),
        });
    }
    if params.client_id.trim().is_empty() || params.redirect_uri.trim().is_empty() {
        return Err(DomainError::Validation {
            code: "OIDC_MISSING_AUTH_PARAMS",
            message: "client_id and redirect_uri are required".to_string(),
        });
    }
    let scope = if params.scope.trim().is_empty() {
        "openid email profile"
    } else {
        params.scope.trim()
    };
    let sep = if ep.contains('?') { '&' } else { '?' };
    Ok(format!(
        "{ep}{sep}response_type=code&client_id={}&redirect_uri={}&scope={}&state={}&nonce={}&code_challenge={}&code_challenge_method={}",
        percent_encode_query(params.client_id.trim()),
        percent_encode_query(params.redirect_uri.trim()),
        percent_encode_query(scope),
        percent_encode_query(&params.pkce.state),
        percent_encode_query(&params.pkce.nonce),
        percent_encode_query(&params.pkce.code_challenge),
        percent_encode_query(&params.pkce.code_challenge_method),
    ))
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct OidcIdTokenClaims {
    pub iss: String,
    pub sub: String,
    pub aud: Vec<String>,
    pub exp: i64,
    pub iat: Option<i64>,
    pub nonce: Option<String>,
    pub email: Option<String>,
    pub email_verified: Option<bool>,
    pub name: Option<String>,
}

#[derive(Debug, Clone)]
pub struct OidcValidationExpectations<'a> {
    pub expected_issuer: &'a str,
    pub expected_client_id: &'a str,
    pub expected_nonce: Option<&'a str>,
    pub now_unix: i64,
    pub clock_skew_seconds: i64,
}

/// Verifies an HS256-signed OIDC ID token (header `alg=HS256`, constant-time HMAC-SHA256,
/// and strict `iss`, `aud`, `exp`, `nonce` claim validation).
pub fn verify_oidc_id_token_hs256(
    id_token: &str,
    client_secret: &str,
    expectations: &OidcValidationExpectations<'_>,
) -> Result<OidcIdTokenClaims, DomainError> {
    use hmac::{Hmac, Mac};
    use sha2::Sha256;
    use subtle::ConstantTimeEq;

    type HmacSha256 = Hmac<Sha256>;

    let parts: Vec<&str> = id_token.trim().split('.').collect();
    if parts.len() != 3 {
        return Err(DomainError::Unauthorized {
            code: "OIDC_MALFORMED_JWT",
            message: "ID token must consist of header.payload.signature".to_string(),
        });
    }

    let header_bytes = b64url_decode(parts[0])?;
    let header_json: serde_json::Value =
        serde_json::from_slice(&header_bytes).map_err(|_| DomainError::Unauthorized {
            code: "OIDC_INVALID_HEADER",
            message: "Failed to parse JWT header JSON".to_string(),
        })?;
    let alg = header_json
        .get("alg")
        .and_then(serde_json::Value::as_str)
        .unwrap_or_default();
    if alg != "HS256" {
        return Err(DomainError::Unauthorized {
            code: "OIDC_UNSUPPORTED_ALG",
            message: format!("Expected HS256 JWT algorithm, got '{alg}'"),
        });
    }

    let signing_input = format!("{}.{}", parts[0], parts[1]);
    let provided_sig = b64url_decode(parts[2])?;
    let mut mac = HmacSha256::new_from_slice(client_secret.as_bytes()).map_err(|_| {
        DomainError::Unauthorized {
            code: "OIDC_INVALID_SECRET",
            message: "Invalid HMAC key".to_string(),
        }
    })?;
    mac.update(signing_input.as_bytes());
    let expected_sig = mac.finalize().into_bytes();
    if expected_sig.len() != provided_sig.len()
        || !bool::from(expected_sig.as_slice().ct_eq(provided_sig.as_slice()))
    {
        return Err(DomainError::Unauthorized {
            code: "OIDC_INVALID_SIGNATURE",
            message: "OIDC ID token signature verification failed".to_string(),
        });
    }

    let payload_bytes = b64url_decode(parts[1])?;
    let payload: serde_json::Value =
        serde_json::from_slice(&payload_bytes).map_err(|_| DomainError::Unauthorized {
            code: "OIDC_INVALID_PAYLOAD",
            message: "Failed to parse JWT payload JSON".to_string(),
        })?;

    validate_oidc_claims(&payload, expectations)
}

fn der_encode_length(len: usize, out: &mut Vec<u8>) {
    if len < 0x80 {
        out.push(len as u8);
    } else if len <= 0xff {
        out.push(0x81);
        out.push(len as u8);
    } else {
        out.push(0x82);
        out.push((len >> 8) as u8);
        out.push((len & 0xff) as u8);
    }
}

fn der_encode_unsigned_int(raw: &[u8], out: &mut Vec<u8>) {
    let trimmed = raw
        .iter()
        .position(|&b| b != 0)
        .map_or(&[0u8][..], |idx| &raw[idx..]);
    let needs_pad = (trimmed[0] & 0x80) != 0;
    let total_len = trimmed.len() + usize::from(needs_pad);
    out.push(0x02);
    der_encode_length(total_len, out);
    if needs_pad {
        out.push(0x00);
    }
    out.extend_from_slice(trimmed);
}

fn encode_rsa_jwk_pkcs1_der(n_bytes: &[u8], e_bytes: &[u8]) -> Vec<u8> {
    let mut seq_body = Vec::with_capacity(n_bytes.len() + e_bytes.len() + 16);
    der_encode_unsigned_int(n_bytes, &mut seq_body);
    der_encode_unsigned_int(e_bytes, &mut seq_body);
    let mut der = Vec::with_capacity(seq_body.len() + 4);
    der.push(0x30);
    der_encode_length(seq_body.len(), &mut der);
    der.extend_from_slice(&seq_body);
    der
}

/// Peeks the JWT header `alg` and optional `kid` fields before dispatching verification.
pub fn inspect_jwt_header(id_token: &str) -> Result<(String, Option<String>), DomainError> {
    let header_b64 =
        id_token
            .trim()
            .split('.')
            .next()
            .ok_or_else(|| DomainError::Unauthorized {
                code: "OIDC_MALFORMED_JWT",
                message: "ID token must consist of header.payload.signature".to_string(),
            })?;
    let header_bytes = b64url_decode(header_b64)?;
    let header_json: serde_json::Value =
        serde_json::from_slice(&header_bytes).map_err(|_| DomainError::Unauthorized {
            code: "OIDC_INVALID_HEADER",
            message: "Failed to parse JWT header JSON".to_string(),
        })?;
    let alg = header_json
        .get("alg")
        .and_then(serde_json::Value::as_str)
        .unwrap_or_default()
        .to_string();
    let kid = header_json
        .get("kid")
        .and_then(serde_json::Value::as_str)
        .map(String::from);
    Ok((alg, kid))
}

/// Verifies an asymmetric OIDC ID token (`RS256` or `ES256`) against a JWK Set (`{"keys": [...]}`)
/// using `ring::signature` and strict `iss`, `aud`, `exp`, `nonce` validation.
pub fn verify_oidc_id_token_jwks(
    id_token: &str,
    jwks_json: &serde_json::Value,
    expectations: &OidcValidationExpectations<'_>,
) -> Result<OidcIdTokenClaims, DomainError> {
    use ring::signature::{UnparsedPublicKey, ECDSA_P256_SHA256_FIXED, RSA_PKCS1_2048_8192_SHA256};

    let parts: Vec<&str> = id_token.trim().split('.').collect();
    if parts.len() != 3 {
        return Err(DomainError::Unauthorized {
            code: "OIDC_MALFORMED_JWT",
            message: "ID token must consist of header.payload.signature".to_string(),
        });
    }
    let (alg, kid) = inspect_jwt_header(id_token)?;
    if alg != "RS256" && alg != "ES256" {
        return Err(DomainError::Unauthorized {
            code: "OIDC_UNSUPPORTED_ALG",
            message: format!("JWKS verifier supports RS256 and ES256, got '{alg}'"),
        });
    }

    let keys = jwks_json
        .get("keys")
        .and_then(serde_json::Value::as_array)
        .ok_or_else(|| DomainError::Unauthorized {
            code: "OIDC_INVALID_JWKS",
            message: "OIDC JWKS document missing 'keys' array".to_string(),
        })?;

    let signing_input = format!("{}.{}", parts[0], parts[1]);
    let provided_sig = b64url_decode(parts[2])?;

    let mut verified_ok = false;
    for jwk in keys {
        if let Some(ref want_kid) = kid {
            if jwk.get("kid").and_then(serde_json::Value::as_str) != Some(want_kid.as_str()) {
                continue;
            }
        }
        let kty = jwk
            .get("kty")
            .and_then(serde_json::Value::as_str)
            .unwrap_or_default();
        match (alg.as_str(), kty) {
            ("RS256", "RSA") => {
                let (Some(n_b64), Some(e_b64)) = (
                    jwk.get("n").and_then(serde_json::Value::as_str),
                    jwk.get("e").and_then(serde_json::Value::as_str),
                ) else {
                    continue;
                };
                if let (Ok(n), Ok(e)) = (b64url_decode(n_b64), b64url_decode(e_b64)) {
                    let der = encode_rsa_jwk_pkcs1_der(&n, &e);
                    let pk = UnparsedPublicKey::new(&RSA_PKCS1_2048_8192_SHA256, &der);
                    if pk.verify(signing_input.as_bytes(), &provided_sig).is_ok() {
                        verified_ok = true;
                        break;
                    }
                }
            }
            ("ES256", "EC") => {
                let crv = jwk
                    .get("crv")
                    .and_then(serde_json::Value::as_str)
                    .unwrap_or_default();
                let (Some(x_b64), Some(y_b64)) = (
                    jwk.get("x").and_then(serde_json::Value::as_str),
                    jwk.get("y").and_then(serde_json::Value::as_str),
                ) else {
                    continue;
                };
                if crv == "P-256" {
                    if let (Ok(x), Ok(y)) = (b64url_decode(x_b64), b64url_decode(y_b64)) {
                        if x.len() == 32 && y.len() == 32 {
                            let mut uncompressed = Vec::with_capacity(65);
                            uncompressed.push(0x04);
                            uncompressed.extend_from_slice(&x);
                            uncompressed.extend_from_slice(&y);
                            let pk =
                                UnparsedPublicKey::new(&ECDSA_P256_SHA256_FIXED, &uncompressed);
                            if pk.verify(signing_input.as_bytes(), &provided_sig).is_ok() {
                                verified_ok = true;
                                break;
                            }
                        }
                    }
                }
            }
            _ => {}
        }
    }

    if !verified_ok {
        return Err(DomainError::Unauthorized {
            code: "OIDC_INVALID_SIGNATURE",
            message: "OIDC ID token asymmetric JWKS signature verification failed".to_string(),
        });
    }

    let payload_bytes = b64url_decode(parts[1])?;
    let payload: serde_json::Value =
        serde_json::from_slice(&payload_bytes).map_err(|_| DomainError::Unauthorized {
            code: "OIDC_INVALID_PAYLOAD",
            message: "Failed to parse JWT payload JSON".to_string(),
        })?;

    validate_oidc_claims(&payload, expectations)
}

pub fn validate_oidc_claims(
    payload: &serde_json::Value,
    expectations: &OidcValidationExpectations<'_>,
) -> Result<OidcIdTokenClaims, DomainError> {
    let iss = payload
        .get("iss")
        .and_then(serde_json::Value::as_str)
        .unwrap_or_default()
        .to_string();
    if iss.trim_end_matches('/') != expectations.expected_issuer.trim().trim_end_matches('/') {
        return Err(DomainError::Unauthorized {
            code: "OIDC_ISSUER_MISMATCH",
            message: format!("Unexpected OIDC issuer '{iss}'"),
        });
    }

    let sub = payload
        .get("sub")
        .and_then(serde_json::Value::as_str)
        .filter(|s| !s.trim().is_empty())
        .ok_or_else(|| DomainError::Unauthorized {
            code: "OIDC_MISSING_SUB",
            message: "OIDC ID token missing 'sub' claim".to_string(),
        })?
        .to_string();

    let aud: Vec<String> = match payload.get("aud") {
        Some(serde_json::Value::String(s)) => vec![s.clone()],
        Some(serde_json::Value::Array(arr)) => arr
            .iter()
            .filter_map(serde_json::Value::as_str)
            .map(String::from)
            .collect(),
        _ => Vec::new(),
    };
    if !aud.iter().any(|a| a == expectations.expected_client_id) {
        return Err(DomainError::Unauthorized {
            code: "OIDC_AUDIENCE_MISMATCH",
            message: "OIDC ID token audience does not match client_id".to_string(),
        });
    }

    let exp = payload
        .get("exp")
        .and_then(serde_json::Value::as_i64)
        .ok_or_else(|| DomainError::Unauthorized {
            code: "OIDC_MISSING_EXP",
            message: "OIDC ID token missing 'exp' claim".to_string(),
        })?;
    if expectations.now_unix > exp.saturating_add(expectations.clock_skew_seconds.max(0)) {
        return Err(DomainError::Unauthorized {
            code: "OIDC_TOKEN_EXPIRED",
            message: "OIDC ID token has expired".to_string(),
        });
    }

    let nonce = payload
        .get("nonce")
        .and_then(serde_json::Value::as_str)
        .map(String::from);
    if let Some(exp_nonce) = expectations.expected_nonce {
        if nonce.as_deref() != Some(exp_nonce) {
            return Err(DomainError::Unauthorized {
                code: "OIDC_NONCE_MISMATCH",
                message: "OIDC ID token nonce mismatch".to_string(),
            });
        }
    }

    Ok(OidcIdTokenClaims {
        iss,
        sub,
        aud,
        exp,
        iat: payload.get("iat").and_then(serde_json::Value::as_i64),
        nonce,
        email: payload
            .get("email")
            .and_then(serde_json::Value::as_str)
            .map(String::from),
        email_verified: payload
            .get("email_verified")
            .and_then(serde_json::Value::as_bool),
        name: payload
            .get("name")
            .and_then(serde_json::Value::as_str)
            .map(String::from),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use hmac::{Hmac, Mac};
    use sha2::Sha256;

    #[test]
    fn pkce_authorization_url_and_hs256_id_token_verify_cleanly() {
        let pkce = generate_oidc_pkce_challenge();
        assert_eq!(pkce.code_challenge_method, "S256");
        assert!(pkce.code_verifier.len() >= 43);

        let url = build_oidc_authorization_url(&OidcAuthorizeUrlParams {
            authorization_endpoint: "https://id.acme.example.com/oauth2/authorize",
            client_id: "ferqora-ent-client",
            redirect_uri: "https://admin.ferqora.vn/auth/sso/callback",
            scope: "openid email profile",
            pkce: &pkce,
        })
        .unwrap();
        assert!(url.contains("code_challenge_method=S256"));
        assert!(url.contains(&format!("state={}", pkce.state)));

        let header = b64url_encode(br#"{"alg":"HS256","typ":"JWT"}"#);
        let payload_json = serde_json::json!({
            "iss": "https://id.acme.example.com",
            "sub": "user-123",
            "aud": "ferqora-ent-client",
            "exp": 1_900_000_000_i64,
            "iat": 1_899_999_000_i64,
            "nonce": pkce.nonce,
            "email": "admin@acme.vn",
            "email_verified": true,
            "name": "Nguyen Van A"
        });
        let payload = b64url_encode(&serde_json::to_vec(&payload_json).unwrap());
        let signing_input = format!("{header}.{payload}");
        let mut mac = Hmac::<Sha256>::new_from_slice(b"super_secret_oidc").unwrap();
        mac.update(signing_input.as_bytes());
        let sig = b64url_encode(&mac.finalize().into_bytes());
        let token = format!("{signing_input}.{sig}");

        let claims = verify_oidc_id_token_hs256(
            &token,
            "super_secret_oidc",
            &OidcValidationExpectations {
                expected_issuer: "https://id.acme.example.com",
                expected_client_id: "ferqora-ent-client",
                expected_nonce: Some(&pkce.nonce),
                now_unix: 1_899_999_500,
                clock_skew_seconds: 60,
            },
        )
        .unwrap();
        assert_eq!(claims.email.as_deref(), Some("admin@acme.vn"));

        // Tampered secret fails closed
        assert!(verify_oidc_id_token_hs256(
            &token,
            "wrong_secret",
            &OidcValidationExpectations {
                expected_issuer: "https://id.acme.example.com",
                expected_client_id: "ferqora-ent-client",
                expected_nonce: Some(&pkce.nonce),
                now_unix: 1_899_999_500,
                clock_skew_seconds: 60,
            },
        )
        .is_err());
    }

    #[test]
    fn es256_jwks_id_token_verifies_valid_signature_and_rejects_tampering() {
        use ring::rand::SystemRandom;
        use ring::signature::{EcdsaKeyPair, KeyPair, ECDSA_P256_SHA256_FIXED_SIGNING};

        let rng = SystemRandom::new();
        let pkcs8 = EcdsaKeyPair::generate_pkcs8(&ECDSA_P256_SHA256_FIXED_SIGNING, &rng).unwrap();
        let key_pair =
            EcdsaKeyPair::from_pkcs8(&ECDSA_P256_SHA256_FIXED_SIGNING, pkcs8.as_ref(), &rng)
                .unwrap();
        let pub_bytes = key_pair.public_key().as_ref();
        assert_eq!(pub_bytes.len(), 65);
        assert_eq!(pub_bytes[0], 0x04);
        let x_b64 = b64url_encode(&pub_bytes[1..33]);
        let y_b64 = b64url_encode(&pub_bytes[33..65]);

        let jwks = serde_json::json!({
            "keys": [{
                "kty": "EC",
                "crv": "P-256",
                "kid": "es256-key-1",
                "use": "sig",
                "alg": "ES256",
                "x": x_b64,
                "y": y_b64
            }]
        });

        let header = b64url_encode(br#"{"alg":"ES256","typ":"JWT","kid":"es256-key-1"}"#);
        let payload_json = serde_json::json!({
            "iss": "https://idp.enterprise.example",
            "sub": "ent-sub-42",
            "aud": "ferqora-sso-app",
            "exp": 1_900_000_000_i64,
            "nonce": "nonce_es256_99",
            "email": "cto@enterprise.example",
            "email_verified": true
        });
        let payload = b64url_encode(&serde_json::to_vec(&payload_json).unwrap());
        let signing_input = format!("{header}.{payload}");
        let sig = key_pair.sign(&rng, signing_input.as_bytes()).unwrap();
        let token = format!("{signing_input}.{}", b64url_encode(sig.as_ref()));

        let claims = verify_oidc_id_token_jwks(
            &token,
            &jwks,
            &OidcValidationExpectations {
                expected_issuer: "https://idp.enterprise.example",
                expected_client_id: "ferqora-sso-app",
                expected_nonce: Some("nonce_es256_99"),
                now_unix: 1_899_999_500,
                clock_skew_seconds: 60,
            },
        )
        .unwrap();
        assert_eq!(claims.email.as_deref(), Some("cto@enterprise.example"));
        assert_eq!(claims.email_verified, Some(true));

        // Tampered payload fails closed
        let tampered_payload = b64url_encode(br#"{"iss":"https://idp.enterprise.example","sub":"attacker","aud":"ferqora-sso-app","exp":1900000000,"nonce":"nonce_es256_99","email":"evil@enterprise.example","email_verified":true}"#);
        let tampered = format!(
            "{header}.{tampered_payload}.{}",
            b64url_encode(sig.as_ref())
        );
        assert!(verify_oidc_id_token_jwks(
            &tampered,
            &jwks,
            &OidcValidationExpectations {
                expected_issuer: "https://idp.enterprise.example",
                expected_client_id: "ferqora-sso-app",
                expected_nonce: Some("nonce_es256_99"),
                now_unix: 1_899_999_500,
                clock_skew_seconds: 60,
            },
        )
        .is_err());
    }
}
