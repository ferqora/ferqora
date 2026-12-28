//! `ferqora-observability` — Layer 0 (`L0`) audit logging, secret redaction, and background job queue primitives.
//!
//! Ownership (`docs/02-architecture.md`):
//! - Tables: `audit_events`, `jobs`
//! - Allowed internal crate dependencies: `ferqora-foundation`

use std::{
    fmt,
    io::Write,
    sync::atomic::{AtomicU64, Ordering},
};

use chrono::{DateTime, Utc};
use ferqora_foundation::{
    AuditEventId, CorrelationId, CursorPage, DomainError, PaginationLimit, RequestId, StoreId,
};
use serde::{Deserialize, Serialize};
use sqlx::{PgPool, Postgres, Transaction};
use tracing::field::{Field, Visit};
use uuid::Uuid;

pub mod analytics;
pub mod siem;
pub use analytics::*;
pub use siem::*;

struct JsonFieldVisitor {
    message: Option<String>,
    fields: serde_json::Map<String, serde_json::Value>,
}

impl JsonFieldVisitor {
    fn new() -> Self {
        Self {
            message: None,
            fields: serde_json::Map::new(),
        }
    }

    fn insert_scrubbed(&mut self, name: &str, value: serde_json::Value) {
        if name == "message" {
            if let Some(s) = value.as_str() {
                self.message = Some(s.to_string());
                return;
            }
        }
        let lower = name.to_ascii_lowercase();
        let safe_val = if lower.contains("password")
            || lower.contains("secret")
            || lower.contains("token")
            || lower.contains("authorization")
            || lower.contains("cvv")
            || lower.contains("card_number")
            || lower == "pan"
        {
            serde_json::Value::String("[REDACTED]".to_string())
        } else {
            value
        };
        self.fields.insert(name.to_string(), safe_val);
    }
}

impl Visit for JsonFieldVisitor {
    fn record_i64(&mut self, field: &Field, value: i64) {
        self.insert_scrubbed(field.name(), serde_json::Value::from(value));
    }
    fn record_u64(&mut self, field: &Field, value: u64) {
        self.insert_scrubbed(field.name(), serde_json::Value::from(value));
    }
    fn record_bool(&mut self, field: &Field, value: bool) {
        self.insert_scrubbed(field.name(), serde_json::Value::from(value));
    }
    fn record_str(&mut self, field: &Field, value: &str) {
        self.insert_scrubbed(field.name(), serde_json::Value::from(value));
    }
    fn record_debug(&mut self, field: &Field, value: &dyn fmt::Debug) {
        self.insert_scrubbed(field.name(), serde_json::Value::from(format!("{value:?}")));
    }
}

struct FerqoraJsonSubscriber {
    service: &'static str,
    max_level: tracing::Level,
    next_span_id: AtomicU64,
}

impl tracing::Subscriber for FerqoraJsonSubscriber {
    fn enabled(&self, metadata: &tracing::Metadata<'_>) -> bool {
        *metadata.level() <= self.max_level
    }

    fn new_span(&self, _span: &tracing::span::Attributes<'_>) -> tracing::span::Id {
        let id = self.next_span_id.fetch_add(1, Ordering::Relaxed) + 1;
        tracing::span::Id::from_u64(id)
    }

    fn record(&self, _span: &tracing::span::Id, _values: &tracing::span::Record<'_>) {}
    fn record_follows_from(&self, _span: &tracing::span::Id, _follows: &tracing::span::Id) {}

    fn event(&self, event: &tracing::Event<'_>) {
        if !self.enabled(event.metadata()) {
            return;
        }
        let mut visitor = JsonFieldVisitor::new();
        event.record(&mut visitor);
        let mut line = serde_json::Map::new();
        line.insert(
            "ts".to_string(),
            serde_json::Value::from(Utc::now().to_rfc3339()),
        );
        line.insert(
            "level".to_string(),
            serde_json::Value::from(event.metadata().level().as_str()),
        );
        line.insert("service".to_string(), serde_json::Value::from(self.service));
        line.insert(
            "target".to_string(),
            serde_json::Value::from(event.metadata().target()),
        );
        if let Some(msg) = visitor.message {
            line.insert("message".to_string(), serde_json::Value::from(msg));
        }
        if !visitor.fields.is_empty() {
            line.insert(
                "fields".to_string(),
                serde_json::Value::Object(visitor.fields),
            );
        }
        if let Ok(encoded) = serde_json::to_string(&serde_json::Value::Object(line)) {
            let mut stderr = std::io::stderr().lock();
            let _ = writeln!(stderr, "{encoded}");
        }
    }

    fn enter(&self, _span: &tracing::span::Id) {}
    fn exit(&self, _span: &tracing::span::Id) {}
}

/// Initializes a zero-dependency structured JSON `tracing` subscriber respecting `RUST_LOG`.
/// Safe to call multiple times (subsequent calls are no-ops).
pub fn init_structured_json_logging(service: &'static str) {
    let max_level = match std::env::var("RUST_LOG")
        .unwrap_or_else(|_| "info".to_string())
        .trim()
        .to_ascii_lowercase()
        .as_str()
    {
        "trace" => tracing::Level::TRACE,
        "debug" => tracing::Level::DEBUG,
        "warn" | "warning" => tracing::Level::WARN,
        "error" => tracing::Level::ERROR,
        _ => tracing::Level::INFO,
    };
    let subscriber = FerqoraJsonSubscriber {
        service,
        max_level,
        next_span_id: AtomicU64::new(0),
    };
    let _ = tracing::subscriber::set_global_default(subscriber);
}

/// Wraps sensitive strings (master keys, session secrets, database passwords, API tokens)
/// so they can NEVER be accidentally printed in `Debug`, `Display`, or JSON logs.
#[derive(Clone, PartialEq, Eq)]
pub struct RedactedSecret(String);

impl RedactedSecret {
    pub fn new(raw: impl Into<String>) -> Result<Self, DomainError> {
        let s = raw.into();
        if s.trim().is_empty() {
            return Err(DomainError::Validation {
                code: "EMPTY_SECRET",
                message: "Secret value must not be empty".to_string(),
            });
        }
        Ok(Self(s))
    }

    pub fn new_min_entropy(raw: impl Into<String>, min_len: usize) -> Result<Self, DomainError> {
        let s = raw.into();
        if s.len() < min_len {
            return Err(DomainError::Validation {
                code: "WEAK_SECRET_ENTROPY",
                message: format!("Secret length must be at least {min_len} characters"),
            });
        }
        Ok(Self(s))
    }

    /// Explicitly exposes the raw secret value for cryptographic operations only.
    #[must_use]
    pub fn expose_secret(&self) -> &str {
        &self.0
    }
}

impl fmt::Debug for RedactedSecret {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "\"[REDACTED]\"")
    }
}

impl fmt::Display for RedactedSecret {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "[REDACTED]")
    }
}

impl Serialize for RedactedSecret {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_str("[REDACTED]")
    }
}

/// Scrubs known sensitive keys (`password`, `secret`, `token`, `authorization`, `cvv`, `pan`) from JSON metadata before audit persistence.
#[must_use]
pub fn redact_sensitive_json(value: &serde_json::Value) -> serde_json::Value {
    match value {
        serde_json::Value::Object(map) => {
            let mut out = serde_json::Map::with_capacity(map.len());
            for (k, v) in map {
                let lower = k.to_ascii_lowercase();
                if lower.contains("password")
                    || lower.contains("secret")
                    || lower.contains("token")
                    || lower.contains("authorization")
                    || lower.contains("cvv")
                    || lower.contains("card_number")
                    || lower == "pan"
                {
                    out.insert(
                        k.clone(),
                        serde_json::Value::String("[REDACTED]".to_string()),
                    );
                } else {
                    out.insert(k.clone(), redact_sensitive_json(v));
                }
            }
            serde_json::Value::Object(out)
        }
        serde_json::Value::Array(arr) => {
            serde_json::Value::Array(arr.iter().map(redact_sensitive_json).collect())
        }
        other => other.clone(),
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AuditActorType {
    Staff,
    Customer,
    App,
    System,
    Webhook,
}

impl AuditActorType {
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Staff => "staff",
            Self::Customer => "customer",
            Self::App => "app",
            Self::System => "system",
            Self::Webhook => "webhook",
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AuditEventRecord {
    pub id: AuditEventId,
    pub store_id: Option<StoreId>,
    pub actor_type: String,
    pub actor_id: String,
    pub action: String,
    pub target_type: String,
    pub target_id: String,
    pub request_id: String,
    pub metadata: serde_json::Value,
    pub occurred_at: DateTime<Utc>,
}

#[derive(Debug, Clone)]
pub struct NewAuditEvent {
    pub store_id: Option<StoreId>,
    pub actor_type: AuditActorType,
    pub actor_id: String,
    pub action: String,
    pub target_type: String,
    pub target_id: String,
    pub request_id: RequestId,
    pub ip_hash: Option<String>,
    pub metadata: serde_json::Value,
}

#[derive(Debug, Clone)]
pub struct RequestTraceContext {
    pub request_id: RequestId,
    pub correlation_id: CorrelationId,
    pub store_id: Option<StoreId>,
}

impl RequestTraceContext {
    #[must_use]
    pub fn new(
        request_id: Option<RequestId>,
        correlation_id: Option<CorrelationId>,
        store_id: Option<StoreId>,
    ) -> Self {
        Self {
            request_id: request_id.unwrap_or_default(),
            correlation_id: correlation_id.unwrap_or_default(),
            store_id,
        }
    }
}

pub struct PgAuditRepository;

impl PgAuditRepository {
    pub async fn record_in_tx(
        tx: &mut Transaction<'_, Postgres>,
        event: &NewAuditEvent,
    ) -> Result<AuditEventId, DomainError> {
        let id = AuditEventId::new();
        let clean_meta = redact_sensitive_json(&event.metadata);
        sqlx::query(
            r#"
            INSERT INTO audit_events (
                id, store_id, actor_type, actor_id, action,
                target_type, target_id, request_id, ip_hash, metadata
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
            "#,
        )
        .bind(id.as_uuid())
        .bind(event.store_id.map(StoreId::as_uuid))
        .bind(event.actor_type.as_str())
        .bind(&event.actor_id)
        .bind(&event.action)
        .bind(&event.target_type)
        .bind(&event.target_id)
        .bind(event.request_id.to_string())
        .bind(&event.ip_hash)
        .bind(&clean_meta)
        .execute(&mut **tx)
        .await?;

        Ok(id)
    }

    pub async fn record(pool: &PgPool, event: &NewAuditEvent) -> Result<AuditEventId, DomainError> {
        let mut tx = pool.begin().await?;
        let id = Self::record_in_tx(&mut tx, event).await?;
        tx.commit().await?;
        Ok(id)
    }

    pub async fn list_for_store(
        pool: &PgPool,
        store_id: StoreId,
        limit: PaginationLimit,
    ) -> Result<CursorPage<AuditEventRecord>, DomainError> {
        type AuditRowTuple = (
            Uuid,
            Option<Uuid>,
            String,
            String,
            String,
            String,
            String,
            String,
            serde_json::Value,
            DateTime<Utc>,
        );
        let rows: Vec<AuditRowTuple> = sqlx::query_as(
            r#"
            SELECT id, store_id, actor_type, actor_id, action,
                   target_type, target_id, request_id, metadata, occurred_at
              FROM audit_events
             WHERE store_id = $1
             ORDER BY occurred_at DESC, id DESC
             LIMIT $2
            "#,
        )
        .bind(store_id.as_uuid())
        .bind(limit.get())
        .fetch_all(pool)
        .await?;

        let items = rows
            .into_iter()
            .map(|r| AuditEventRecord {
                id: AuditEventId::from_uuid(r.0),
                store_id: r.1.map(StoreId::from_uuid),
                actor_type: r.2,
                actor_id: r.3,
                action: r.4,
                target_type: r.5,
                target_id: r.6,
                request_id: r.7,
                metadata: r.8,
                occurred_at: r.9,
            })
            .collect();

        Ok(CursorPage {
            items,
            next_cursor: None,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn redacted_secret_never_leaks_in_debug_display_or_json() {
        let secret =
            RedactedSecret::new_min_entropy("super_secret_master_key_32_bytes_minimum!", 32)
                .unwrap();
        assert_eq!(format!("{secret}"), "[REDACTED]");
        assert_eq!(format!("{secret:?}"), "\"[REDACTED]\"");
        assert_eq!(serde_json::to_string(&secret).unwrap(), "\"[REDACTED]\"");
        assert_eq!(
            secret.expose_secret(),
            "super_secret_master_key_32_bytes_minimum!"
        );
    }

    #[test]
    fn sensitive_json_fields_are_scrubbed_recursively() {
        let raw = serde_json::json!({
            "email": "merchant@example.com",
            "password_hash": "argon2id$secret",
            "nested": {
                "api_token": "tok_live_123",
                "safe_count": 42
            }
        });
        let clean = redact_sensitive_json(&raw);
        assert_eq!(clean["email"], "merchant@example.com");
        assert_eq!(clean["password_hash"], "[REDACTED]");
        assert_eq!(clean["nested"]["api_token"], "[REDACTED]");
        assert_eq!(clean["nested"]["safe_count"], 42);
    }
}
