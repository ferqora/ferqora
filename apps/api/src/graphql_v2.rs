//! Wave 3 M3.4 (Upgraded): Spec-Compliant Read-Only Storefront GraphQL v2 Gateway
//! (`POST /api/v2/storefront/graphql`).
//!
//! Features:
//! - Recursive-descent GraphQL lexer & AST parser (operations, aliases, arguments, variables,
//!   nested selection sets, comments)
//! - Strict pre-database AST guards:
//!   - Query-only (rejects `mutation` and `subscription`)
//!   - Disables introspection (`__schema`, `__type`, `__typename` only if explicitly allowed; blocks `__schema`/`__type`)
//!   - Maximum selection nesting depth `<= 8`
//!   - Maximum AST field complexity `<= 64`
//! - True field projection (only returns explicitly requested fields with alias support)
//! - Relational resolvers: `store`, `products(limit, offset, handle, search)`, `product(handle)`,
//!   `categories(limit)`, and nested `variants` / `categories` on products.

use std::collections::{BTreeMap, HashMap};

use axum::{
    extract::State,
    http::{HeaderMap, StatusCode},
    response::IntoResponse,
    Extension, Json,
};
use ferqora_foundation::DomainError;
use ferqora_observability::RequestTraceContext;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::{extract_storefront_principal, ApiAppState, HttpAppError};

pub const MAX_GRAPHQL_DEPTH: usize = 8;
pub const MAX_GRAPHQL_COMPLEXITY: usize = 64;
const MAX_QUERY_BYTES: usize = 16_384;
const MAX_LIST_LIMIT: i64 = 50;

#[derive(Debug, Deserialize)]
pub(crate) struct GraphqlV2Request {
    pub query: String,
    #[serde(default)]
    pub variables: Option<serde_json::Map<String, serde_json::Value>>,
    #[serde(default, rename = "operationName")]
    pub operation_name: Option<String>,
}

#[derive(Debug, Serialize)]
pub(crate) struct GraphqlErrorEntry {
    pub message: String,
    pub code: String,
}

#[derive(Debug, Serialize)]
pub(crate) struct GraphqlV2Response {
    pub data: serde_json::Value,
    pub errors: Vec<GraphqlErrorEntry>,
    pub meta: serde_json::Value,
}

// =============================================================================
// 1. GRAPHQL LEXER & RECURSIVE-DESCENT AST PARSER
// =============================================================================

#[derive(Debug, Clone, PartialEq)]
enum Token {
    LBrace,
    RBrace,
    LParen,
    RParen,
    LBracket,
    RBracket,
    Colon,
    Dollar,
    Equals,
    Bang,
    Spread,
    Name(String),
    Int(i64),
    Float(f64),
    StringLit(String),
}

#[derive(Debug, Clone, PartialEq)]
pub enum GqlValue {
    Int(i64),
    Float(f64),
    String(String),
    Bool(bool),
    Null,
    Enum(String),
    Variable(String),
    List(Vec<GqlValue>),
    Object(BTreeMap<String, GqlValue>),
}

#[derive(Debug, Clone, PartialEq)]
pub struct GqlField {
    pub alias: Option<String>,
    pub name: String,
    pub arguments: BTreeMap<String, GqlValue>,
    pub selections: Vec<GqlField>,
}

impl GqlField {
    fn response_key(&self) -> &str {
        self.alias.as_deref().unwrap_or(self.name.as_str())
    }
}

#[derive(Debug, Clone)]
pub struct ParsedReadOnlyQuery {
    pub operation_name: Option<String>,
    pub selections: Vec<GqlField>,
    pub max_depth: usize,
    pub complexity: usize,
}

fn tokenize(input: &str) -> Result<Vec<Token>, (&'static str, String)> {
    let bytes = input.as_bytes();
    let mut i = 0_usize;
    let mut tokens = Vec::new();

    while i < bytes.len() {
        let b = bytes[i];
        match b {
            b' ' | b'\t' | b'\r' | b'\n' | b',' => {
                i += 1;
            }
            b'#' => {
                while i < bytes.len() && bytes[i] != b'\n' {
                    i += 1;
                }
            }
            b'{' => {
                tokens.push(Token::LBrace);
                i += 1;
            }
            b'}' => {
                tokens.push(Token::RBrace);
                i += 1;
            }
            b'(' => {
                tokens.push(Token::LParen);
                i += 1;
            }
            b')' => {
                tokens.push(Token::RParen);
                i += 1;
            }
            b'[' => {
                tokens.push(Token::LBracket);
                i += 1;
            }
            b']' => {
                tokens.push(Token::RBracket);
                i += 1;
            }
            b':' => {
                tokens.push(Token::Colon);
                i += 1;
            }
            b'$' => {
                tokens.push(Token::Dollar);
                i += 1;
            }
            b'=' => {
                tokens.push(Token::Equals);
                i += 1;
            }
            b'!' => {
                tokens.push(Token::Bang);
                i += 1;
            }
            b'.' if bytes.get(i..i + 3) == Some(b"...") => {
                tokens.push(Token::Spread);
                i += 3;
            }
            b'"' => {
                i += 1;
                let mut out = String::new();
                let mut closed = false;
                while i < bytes.len() {
                    let ch = input[i..].chars().next().unwrap_or('\0');
                    i += ch.len_utf8();
                    if ch == '"' {
                        closed = true;
                        break;
                    }
                    if ch == '\\' {
                        let esc = input[i..].chars().next().ok_or((
                            "GRAPHQL_SYNTAX_ERROR",
                            "Unterminated escape sequence in string literal".to_string(),
                        ))?;
                        i += esc.len_utf8();
                        match esc {
                            '"' => out.push('"'),
                            '\\' => out.push('\\'),
                            '/' => out.push('/'),
                            'n' => out.push('\n'),
                            'r' => out.push('\r'),
                            't' => out.push('\t'),
                            other => out.push(other),
                        }
                    } else {
                        out.push(ch);
                    }
                }
                if !closed {
                    return Err((
                        "GRAPHQL_SYNTAX_ERROR",
                        "Unterminated string literal".to_string(),
                    ));
                }
                tokens.push(Token::StringLit(out));
            }
            b'-' | b'0'..=b'9' => {
                let start = i;
                if bytes[i] == b'-' {
                    i += 1;
                }
                let mut is_float = false;
                while i < bytes.len() && bytes[i].is_ascii_digit() {
                    i += 1;
                }
                if i < bytes.len() && bytes[i] == b'.' {
                    is_float = true;
                    i += 1;
                    while i < bytes.len() && bytes[i].is_ascii_digit() {
                        i += 1;
                    }
                }
                let slice = &input[start..i];
                if is_float {
                    let v = slice.parse::<f64>().map_err(|_| {
                        (
                            "GRAPHQL_SYNTAX_ERROR",
                            format!("Invalid float literal '{slice}'"),
                        )
                    })?;
                    tokens.push(Token::Float(v));
                } else {
                    let v = slice.parse::<i64>().map_err(|_| {
                        (
                            "GRAPHQL_SYNTAX_ERROR",
                            format!("Invalid integer literal '{slice}'"),
                        )
                    })?;
                    tokens.push(Token::Int(v));
                }
            }
            c if c.is_ascii_alphabetic() || c == b'_' => {
                let start = i;
                while i < bytes.len() && (bytes[i].is_ascii_alphanumeric() || bytes[i] == b'_') {
                    i += 1;
                }
                tokens.push(Token::Name(input[start..i].to_string()));
            }
            _ => {
                return Err((
                    "GRAPHQL_SYNTAX_ERROR",
                    format!("Unexpected character '{}' at byte {i}", b as char),
                ));
            }
        }
    }

    Ok(tokens)
}

struct Parser {
    tokens: Vec<Token>,
    pos: usize,
    max_depth: usize,
    complexity: usize,
}

impl Parser {
    fn peek(&self) -> Option<&Token> {
        self.tokens.get(self.pos)
    }

    fn next_tok(&mut self) -> Option<Token> {
        if self.pos < self.tokens.len() {
            let t = self.tokens[self.pos].clone();
            self.pos += 1;
            Some(t)
        } else {
            None
        }
    }

    fn expect_name(&mut self) -> Result<String, (&'static str, String)> {
        match self.next_tok() {
            Some(Token::Name(n)) => Ok(n),
            other => Err((
                "GRAPHQL_SYNTAX_ERROR",
                format!("Expected identifier, found {other:?}"),
            )),
        }
    }

    fn parse_document(&mut self) -> Result<ParsedReadOnlyQuery, (&'static str, String)> {
        if self.tokens.is_empty() {
            return Err((
                "GRAPHQL_EMPTY_QUERY",
                "Query string cannot be empty".to_string(),
            ));
        }

        let mut operation_name = None;
        match self.peek() {
            Some(Token::LBrace) => {}
            Some(Token::Name(op)) => {
                let op_lower = op.to_ascii_lowercase();
                if op_lower == "mutation" || op_lower == "subscription" {
                    return Err((
                        "GRAPHQL_MUTATION_FORBIDDEN",
                        "Storefront GraphQL v2 is strictly read-only; mutations and subscriptions are forbidden"
                            .to_string(),
                    ));
                }
                if op_lower == "query" {
                    self.next_tok();
                    if let Some(Token::Name(name)) = self.peek().cloned() {
                        operation_name = Some(name);
                        self.next_tok();
                    }
                    if matches!(self.peek(), Some(Token::LParen)) {
                        self.skip_variable_definitions()?;
                    }
                } else {
                    return Err((
                        "GRAPHQL_SYNTAX_ERROR",
                        format!("Unsupported top-level keyword '{op}'"),
                    ));
                }
            }
            other => {
                return Err((
                    "GRAPHQL_SYNTAX_ERROR",
                    format!("Expected query operation or '{{', found {other:?}"),
                ));
            }
        }

        let selections = self.parse_selection_set(1)?;
        if self.peek().is_some() {
            return Err((
                "GRAPHQL_SYNTAX_ERROR",
                "Unexpected trailing tokens after selection set (multiple operations or fragments are not enabled)"
                    .to_string(),
            ));
        }

        Ok(ParsedReadOnlyQuery {
            operation_name,
            selections,
            max_depth: self.max_depth,
            complexity: self.complexity,
        })
    }

    fn skip_variable_definitions(&mut self) -> Result<(), (&'static str, String)> {
        // Consumes `($var: Type = default, ...)`
        if self.next_tok() != Some(Token::LParen) {
            return Err(("GRAPHQL_SYNTAX_ERROR", "Expected '('".to_string()));
        }
        let mut depth = 1_usize;
        while let Some(tok) = self.next_tok() {
            match tok {
                Token::LParen => depth += 1,
                Token::RParen => {
                    depth -= 1;
                    if depth == 0 {
                        return Ok(());
                    }
                }
                _ => {}
            }
        }
        Err((
            "GRAPHQL_SYNTAX_ERROR",
            "Unterminated variable definitions".to_string(),
        ))
    }

    fn parse_selection_set(
        &mut self,
        depth: usize,
    ) -> Result<Vec<GqlField>, (&'static str, String)> {
        if self.next_tok() != Some(Token::LBrace) {
            return Err((
                "GRAPHQL_SYNTAX_ERROR",
                "Expected '{' to start selection set".to_string(),
            ));
        }
        if depth > self.max_depth {
            self.max_depth = depth;
        }
        if depth > MAX_GRAPHQL_DEPTH {
            return Err((
                "GRAPHQL_DEPTH_EXCEEDED",
                format!("Query depth exceeds maximum allowed depth {MAX_GRAPHQL_DEPTH}"),
            ));
        }

        let mut fields = Vec::new();
        while let Some(tok) = self.peek() {
            if *tok == Token::RBrace {
                self.next_tok();
                break;
            }
            if *tok == Token::Spread {
                return Err((
                    "GRAPHQL_FRAGMENTS_UNSUPPORTED",
                    "Inline and named fragments are not supported on the bounded read-only endpoint"
                        .to_string(),
                ));
            }
            fields.push(self.parse_field(depth)?);
        }

        if fields.is_empty() {
            return Err((
                "GRAPHQL_SYNTAX_ERROR",
                "Selection set cannot be empty".to_string(),
            ));
        }
        Ok(fields)
    }

    fn parse_field(&mut self, depth: usize) -> Result<GqlField, (&'static str, String)> {
        self.complexity += 1;
        if self.complexity > MAX_GRAPHQL_COMPLEXITY {
            return Err((
                "GRAPHQL_COMPLEXITY_EXCEEDED",
                format!("Query complexity exceeds maximum {MAX_GRAPHQL_COMPLEXITY}"),
            ));
        }

        let first = self.expect_name()?;
        let (alias, name) = if matches!(self.peek(), Some(Token::Colon)) {
            self.next_tok();
            let real_name = self.expect_name()?;
            (Some(first), real_name)
        } else {
            (None, first)
        };

        let lower_name = name.to_ascii_lowercase();
        if lower_name == "__schema" || lower_name == "__type" {
            return Err((
                "GRAPHQL_INTROSPECTION_DISABLED",
                "Introspection fields (__schema, __type) are disabled in production".to_string(),
            ));
        }

        let mut arguments = BTreeMap::new();
        if matches!(self.peek(), Some(Token::LParen)) {
            self.next_tok();
            while let Some(tok) = self.peek() {
                if *tok == Token::RParen {
                    self.next_tok();
                    break;
                }
                let arg_name = self.expect_name()?;
                if self.next_tok() != Some(Token::Colon) {
                    return Err((
                        "GRAPHQL_SYNTAX_ERROR",
                        format!("Expected ':' after argument '{arg_name}'"),
                    ));
                }
                let val = self.parse_value(0)?;
                arguments.insert(arg_name, val);
            }
        }

        let selections = if matches!(self.peek(), Some(Token::LBrace)) {
            self.parse_selection_set(depth + 1)?
        } else {
            Vec::new()
        };

        Ok(GqlField {
            alias,
            name,
            arguments,
            selections,
        })
    }

    fn parse_value(&mut self, value_depth: usize) -> Result<GqlValue, (&'static str, String)> {
        const MAX_GRAPHQL_VALUE_DEPTH: usize = 16;
        if value_depth > MAX_GRAPHQL_VALUE_DEPTH {
            return Err((
                "GRAPHQL_VALUE_DEPTH_EXCEEDED",
                format!("Input value nesting exceeds maximum {MAX_GRAPHQL_VALUE_DEPTH}"),
            ));
        }
        match self.next_tok() {
            Some(Token::Int(v)) => Ok(GqlValue::Int(v)),
            Some(Token::Float(v)) => Ok(GqlValue::Float(v)),
            Some(Token::StringLit(s)) => Ok(GqlValue::String(s)),
            Some(Token::Dollar) => Ok(GqlValue::Variable(self.expect_name()?)),
            Some(Token::Name(n)) => match n.as_str() {
                "true" => Ok(GqlValue::Bool(true)),
                "false" => Ok(GqlValue::Bool(false)),
                "null" => Ok(GqlValue::Null),
                _ => Ok(GqlValue::Enum(n)),
            },
            Some(Token::LBracket) => {
                let mut items = Vec::new();
                while let Some(tok) = self.peek() {
                    if *tok == Token::RBracket {
                        self.next_tok();
                        return Ok(GqlValue::List(items));
                    }
                    items.push(self.parse_value(value_depth + 1)?);
                }
                Err((
                    "GRAPHQL_SYNTAX_ERROR",
                    "Unterminated list literal".to_string(),
                ))
            }
            Some(Token::LBrace) => {
                let mut map = BTreeMap::new();
                while let Some(tok) = self.peek() {
                    if *tok == Token::RBrace {
                        self.next_tok();
                        return Ok(GqlValue::Object(map));
                    }
                    let k = self.expect_name()?;
                    if self.next_tok() != Some(Token::Colon) {
                        return Err((
                            "GRAPHQL_SYNTAX_ERROR",
                            "Expected ':' in input object".to_string(),
                        ));
                    }
                    let v = self.parse_value(value_depth + 1)?;
                    map.insert(k, v);
                }
                Err((
                    "GRAPHQL_SYNTAX_ERROR",
                    "Unterminated input object literal".to_string(),
                ))
            }
            other => Err((
                "GRAPHQL_SYNTAX_ERROR",
                format!("Expected GraphQL value, found {other:?}"),
            )),
        }
    }
}

pub fn parse_readonly_graphql_query(
    raw: &str,
) -> Result<ParsedReadOnlyQuery, (&'static str, String)> {
    let q = raw.trim();
    if q.is_empty() {
        return Err((
            "GRAPHQL_EMPTY_QUERY",
            "Query string cannot be empty".to_string(),
        ));
    }
    if q.len() > MAX_QUERY_BYTES {
        return Err((
            "GRAPHQL_QUERY_TOO_LARGE",
            "Query exceeds 16 KiB limit".to_string(),
        ));
    }
    let tokens = tokenize(q)?;
    let mut parser = Parser {
        tokens,
        pos: 0,
        max_depth: 0,
        complexity: 0,
    };
    parser.parse_document()
}

/// Backward-compatible summary validator returning `(max_depth, complexity, wants_products, wants_store)`.
#[allow(dead_code)]
pub fn validate_readonly_graphql_query(
    raw: &str,
) -> Result<(usize, usize, bool, bool), (&'static str, String)> {
    let parsed = parse_readonly_graphql_query(raw)?;
    let wants_products = parsed
        .selections
        .iter()
        .any(|f| f.name == "products" || f.name == "product");
    let wants_store = parsed.selections.iter().any(|f| f.name == "store");
    Ok((
        parsed.max_depth,
        parsed.complexity,
        wants_products,
        wants_store,
    ))
}

// =============================================================================
// 2. ARGUMENT RESOLUTION & STRICT FIELD PROJECTION
// =============================================================================

fn resolve_arg_str(
    field: &GqlField,
    key: &str,
    variables: &serde_json::Map<String, serde_json::Value>,
) -> Option<String> {
    match field.arguments.get(key)? {
        GqlValue::String(s) | GqlValue::Enum(s) => Some(s.clone()),
        GqlValue::Variable(var) => variables
            .get(var)
            .and_then(|v| v.as_str())
            .map(String::from),
        _ => None,
    }
}

fn resolve_arg_i64(
    field: &GqlField,
    key: &str,
    variables: &serde_json::Map<String, serde_json::Value>,
) -> Option<i64> {
    match field.arguments.get(key)? {
        GqlValue::Int(v) => Some(*v),
        GqlValue::Variable(var) => variables.get(var).and_then(serde_json::Value::as_i64),
        _ => None,
    }
}

fn project_scalar_object(
    selections: &[GqlField],
    type_name: &str,
    fields_map: &HashMap<&str, serde_json::Value>,
    errors: &mut Vec<GraphqlErrorEntry>,
) -> serde_json::Value {
    let mut out = serde_json::Map::new();
    for sel in selections {
        let key = sel.response_key().to_string();
        if sel.name == "__typename" {
            out.insert(key, serde_json::Value::String(type_name.to_string()));
            continue;
        }
        if let Some(val) = fields_map.get(sel.name.as_str()) {
            out.insert(key, val.clone());
        } else {
            errors.push(GraphqlErrorEntry {
                code: "GRAPHQL_UNKNOWN_FIELD".to_string(),
                message: format!("Field '{}' does not exist on type '{type_name}'", sel.name),
            });
        }
    }
    serde_json::Value::Object(out)
}

// =============================================================================
// 3. HTTP HANDLER (`POST /api/v2/storefront/graphql`)
// =============================================================================

pub(crate) async fn handle_storefront_graphql_v2(
    State(state): State<ApiAppState>,
    Extension(trace): Extension<RequestTraceContext>,
    headers: HeaderMap,
    Json(body): Json<GraphqlV2Request>,
) -> Result<impl IntoResponse, HttpAppError> {
    let principal = extract_storefront_principal(&state.pool, &headers)
        .await
        .map_err(|e| HttpAppError::from_domain(e, trace.request_id))?;

    let parsed = match parse_readonly_graphql_query(&body.query) {
        Ok(p) => p,
        Err((code, msg)) => {
            return Ok((
                StatusCode::BAD_REQUEST,
                Json(GraphqlV2Response {
                    data: serde_json::Value::Null,
                    errors: vec![GraphqlErrorEntry {
                        message: msg,
                        code: code.to_string(),
                    }],
                    meta: serde_json::json!({
                        "max_depth": MAX_GRAPHQL_DEPTH,
                        "max_complexity": MAX_GRAPHQL_COMPLEXITY,
                    }),
                }),
            ));
        }
    };

    if let (Some(req_op), Some(ast_op)) = (
        body.operation_name.as_deref(),
        parsed.operation_name.as_deref(),
    ) {
        if req_op != ast_op {
            return Ok((
                StatusCode::BAD_REQUEST,
                Json(GraphqlV2Response {
                    data: serde_json::Value::Null,
                    errors: vec![GraphqlErrorEntry {
                        code: "GRAPHQL_OPERATION_NOT_FOUND".to_string(),
                        message: format!("Unknown operationName '{req_op}'"),
                    }],
                    meta: serde_json::json!({ "read_only": true }),
                }),
            ));
        }
    }

    let variables = body.variables.unwrap_or_default();
    let store_uuid = principal.store_scope().store_id().as_uuid();
    let mut data = serde_json::Map::new();
    let mut errors = Vec::new();

    for root_field in &parsed.selections {
        let resp_key = root_field.response_key().to_string();
        match root_field.name.as_str() {
            "__typename" => {
                data.insert(resp_key, serde_json::Value::String("Query".to_string()));
            }
            "store" => {
                let srow: Option<(String, String, String)> = sqlx::query_as(
                    "SELECT slug, name, trim(default_currency) FROM stores WHERE id = $1",
                )
                .bind(store_uuid)
                .fetch_optional(&state.pool)
                .await
                .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;

                if let Some((slug, name, currency)) = srow {
                    let mut map = HashMap::new();
                    map.insert("id", serde_json::json!(store_uuid));
                    map.insert("slug", serde_json::json!(slug));
                    map.insert("name", serde_json::json!(name));
                    map.insert("currency", serde_json::json!(currency));
                    data.insert(
                        resp_key,
                        project_scalar_object(&root_field.selections, "Store", &map, &mut errors),
                    );
                } else {
                    data.insert(resp_key, serde_json::Value::Null);
                }
            }
            "categories" => {
                let limit = resolve_arg_i64(root_field, "limit", &variables)
                    .unwrap_or(20)
                    .clamp(1, MAX_LIST_LIMIT);
                let crows: Vec<(Uuid, String, String, Option<String>, i32)> = sqlx::query_as(
                    "SELECT id, handle, name, description, position FROM categories WHERE store_id = $1 AND active = true ORDER BY position ASC, created_at DESC LIMIT $2",
                )
                .bind(store_uuid)
                .bind(limit)
                .fetch_all(&state.pool)
                .await
                .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;

                let items: Vec<serde_json::Value> = crows
                    .into_iter()
                    .map(|(id, handle, name, description, position)| {
                        let mut map = HashMap::new();
                        map.insert("id", serde_json::json!(id));
                        map.insert("handle", serde_json::json!(handle));
                        map.insert("name", serde_json::json!(name));
                        map.insert("description", serde_json::json!(description));
                        map.insert("position", serde_json::json!(position));
                        project_scalar_object(&root_field.selections, "Category", &map, &mut errors)
                    })
                    .collect();
                data.insert(resp_key, serde_json::Value::Array(items));
            }
            "products" | "product" => {
                let single_mode = root_field.name == "product";
                let handle_filter = resolve_arg_str(root_field, "handle", &variables);
                let search_filter = resolve_arg_str(root_field, "search", &variables);
                let limit = if single_mode {
                    1
                } else {
                    resolve_arg_i64(root_field, "limit", &variables)
                        .unwrap_or(20)
                        .clamp(1, MAX_LIST_LIMIT)
                };
                let offset = if single_mode {
                    0
                } else {
                    resolve_arg_i64(root_field, "offset", &variables)
                        .unwrap_or(0)
                        .max(0)
                };

                type ProdRow = (
                    Uuid,
                    String,
                    String,
                    Option<String>,
                    Option<String>,
                    String,
                    Option<String>,
                    Option<String>,
                );
                let prows: Vec<ProdRow> = if let Some(ref handle) = handle_filter {
                    sqlx::query_as(
                        "SELECT id, handle, title, subtitle, description_html, status, seo_title, seo_description FROM products WHERE store_id = $1 AND status = 'active' AND handle = $2 LIMIT $3 OFFSET $4",
                    )
                    .bind(store_uuid)
                    .bind(handle)
                    .bind(limit)
                    .bind(offset)
                    .fetch_all(&state.pool)
                    .await
                    .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?
                } else if let Some(ref term) = search_filter {
                    let pattern = format!("%{}%", term.trim());
                    sqlx::query_as(
                        "SELECT id, handle, title, subtitle, description_html, status, seo_title, seo_description FROM products WHERE store_id = $1 AND status = 'active' AND (title ILIKE $2 OR handle ILIKE $2) ORDER BY created_at DESC LIMIT $3 OFFSET $4",
                    )
                    .bind(store_uuid)
                    .bind(pattern)
                    .bind(limit)
                    .bind(offset)
                    .fetch_all(&state.pool)
                    .await
                    .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?
                } else {
                    sqlx::query_as(
                        "SELECT id, handle, title, subtitle, description_html, status, seo_title, seo_description FROM products WHERE store_id = $1 AND status = 'active' ORDER BY created_at DESC LIMIT $2 OFFSET $3",
                    )
                    .bind(store_uuid)
                    .bind(limit)
                    .bind(offset)
                    .fetch_all(&state.pool)
                    .await
                    .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?
                };

                let wants_variants = root_field.selections.iter().any(|s| s.name == "variants");
                let wants_categories = root_field.selections.iter().any(|s| s.name == "categories");

                let product_ids: Vec<Uuid> = prows.iter().map(|r| r.0).collect();

                type VariantRow = (Uuid, Uuid, String, String, Option<String>, i32, bool);
                let mut variants_by_prod: HashMap<Uuid, Vec<VariantRow>> = HashMap::new();
                if wants_variants && !product_ids.is_empty() {
                    let vrows: Vec<VariantRow> = sqlx::query_as(
                        "SELECT id, product_id, sku, title, barcode, weight_grams, active FROM product_variants WHERE store_id = $1 AND product_id = ANY($2) AND active = true ORDER BY position ASC",
                    )
                    .bind(store_uuid)
                    .bind(&product_ids)
                    .fetch_all(&state.pool)
                    .await
                    .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;
                    for vr in vrows {
                        variants_by_prod.entry(vr.1).or_default().push(vr);
                    }
                }

                type ProdCatRow = (Uuid, Uuid, String, String);
                let mut cats_by_prod: HashMap<Uuid, Vec<ProdCatRow>> = HashMap::new();
                if wants_categories && !product_ids.is_empty() {
                    let crows: Vec<ProdCatRow> = sqlx::query_as(
                        "SELECT pc.product_id, c.id, c.handle, c.name FROM product_categories pc JOIN categories c ON c.store_id = pc.store_id AND c.id = pc.category_id WHERE pc.store_id = $1 AND pc.product_id = ANY($2) AND c.active = true ORDER BY pc.position ASC",
                    )
                    .bind(store_uuid)
                    .bind(&product_ids)
                    .fetch_all(&state.pool)
                    .await
                    .map_err(|e| HttpAppError::from_domain(DomainError::from(e), trace.request_id))?;
                    for cr in crows {
                        cats_by_prod.entry(cr.0).or_default().push(cr);
                    }
                }

                let mut projected_products = Vec::with_capacity(prows.len());
                for (id, handle, title, subtitle, desc_html, status, seo_title, seo_desc) in prows {
                    let mut obj = serde_json::Map::new();
                    for sel in &root_field.selections {
                        let key = sel.response_key().to_string();
                        match sel.name.as_str() {
                            "__typename" => {
                                obj.insert(key, serde_json::json!("Product"));
                            }
                            "id" => {
                                obj.insert(key, serde_json::json!(id));
                            }
                            "handle" => {
                                obj.insert(key, serde_json::json!(handle));
                            }
                            "title" => {
                                obj.insert(key, serde_json::json!(title));
                            }
                            "subtitle" => {
                                obj.insert(key, serde_json::json!(subtitle));
                            }
                            "descriptionHtml" | "description_html" => {
                                obj.insert(key, serde_json::json!(desc_html));
                            }
                            "status" => {
                                obj.insert(key, serde_json::json!(status));
                            }
                            "seoTitle" => {
                                obj.insert(key, serde_json::json!(seo_title));
                            }
                            "seoDescription" => {
                                obj.insert(key, serde_json::json!(seo_desc));
                            }
                            "variants" => {
                                let v_list = variants_by_prod
                                    .get(&id)
                                    .into_iter()
                                    .flatten()
                                    .map(|(vid, _, sku, vtitle, barcode, weight_g, active)| {
                                        let mut vm = HashMap::new();
                                        vm.insert("id", serde_json::json!(vid));
                                        vm.insert("sku", serde_json::json!(sku));
                                        vm.insert("title", serde_json::json!(vtitle));
                                        vm.insert("barcode", serde_json::json!(barcode));
                                        vm.insert("weightGrams", serde_json::json!(weight_g));
                                        vm.insert("active", serde_json::json!(active));
                                        project_scalar_object(
                                            &sel.selections,
                                            "ProductVariant",
                                            &vm,
                                            &mut errors,
                                        )
                                    })
                                    .collect();
                                obj.insert(key, serde_json::Value::Array(v_list));
                            }
                            "categories" => {
                                let c_list = cats_by_prod
                                    .get(&id)
                                    .into_iter()
                                    .flatten()
                                    .map(|(_, cid, chandle, cname)| {
                                        let mut cm = HashMap::new();
                                        cm.insert("id", serde_json::json!(cid));
                                        cm.insert("handle", serde_json::json!(chandle));
                                        cm.insert("name", serde_json::json!(cname));
                                        project_scalar_object(
                                            &sel.selections,
                                            "Category",
                                            &cm,
                                            &mut errors,
                                        )
                                    })
                                    .collect();
                                obj.insert(key, serde_json::Value::Array(c_list));
                            }
                            other => {
                                errors.push(GraphqlErrorEntry {
                                    code: "GRAPHQL_UNKNOWN_FIELD".to_string(),
                                    message: format!(
                                        "Field '{other}' does not exist on type 'Product'"
                                    ),
                                });
                            }
                        }
                    }
                    projected_products.push(serde_json::Value::Object(obj));
                }

                if single_mode {
                    data.insert(
                        resp_key,
                        projected_products
                            .into_iter()
                            .next()
                            .unwrap_or(serde_json::Value::Null),
                    );
                } else {
                    data.insert(resp_key, serde_json::Value::Array(projected_products));
                }
            }
            other => {
                errors.push(GraphqlErrorEntry {
                    code: "GRAPHQL_UNKNOWN_FIELD".to_string(),
                    message: format!("Field '{other}' does not exist on type 'Query'"),
                });
            }
        }
    }

    Ok((
        StatusCode::OK,
        Json(GraphqlV2Response {
            data: serde_json::Value::Object(data),
            errors,
            meta: serde_json::json!({
                "depth": parsed.max_depth,
                "complexity": parsed.complexity,
                "read_only": true,
                "ast_validated": true,
            }),
        }),
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_aliases_arguments_variables_and_nested_relations() {
        let q = r#"
            # Fetch storefront catalog with aliases and variables
            query CatalogQuery($lim: Int) {
                shop: store { slug currency }
                items: products(limit: $lim, search: "coffee") {
                    handle
                    title
                    variants { sku title }
                }
            }
        "#;
        let parsed = parse_readonly_graphql_query(q).expect("valid query");
        assert_eq!(parsed.operation_name.as_deref(), Some("CatalogQuery"));
        assert_eq!(parsed.max_depth, 3);
        assert_eq!(parsed.selections.len(), 2);
        assert_eq!(parsed.selections[0].alias.as_deref(), Some("shop"));
        assert_eq!(parsed.selections[0].name, "store");
        assert_eq!(parsed.selections[1].alias.as_deref(), Some("items"));
        assert_eq!(
            parsed.selections[1].arguments.get("limit"),
            Some(&GqlValue::Variable("lim".to_string()))
        );
        assert_eq!(
            parsed.selections[1].arguments.get("search"),
            Some(&GqlValue::String("coffee".to_string()))
        );
        let (d, c, wants_p, wants_s) = validate_readonly_graphql_query(q).expect("compat summary");
        assert_eq!(d, 3);
        assert!(c >= 7);
        assert!(wants_p && wants_s);
    }

    #[test]
    fn rejects_mutations_introspection_and_deep_nesting() {
        assert_eq!(
            parse_readonly_graphql_query("mutation { deleteStore { ok } }")
                .unwrap_err()
                .0,
            "GRAPHQL_MUTATION_FORBIDDEN"
        );
        assert_eq!(
            parse_readonly_graphql_query("{ __schema { types { name } } }")
                .unwrap_err()
                .0,
            "GRAPHQL_INTROSPECTION_DISABLED"
        );
        assert_eq!(
            parse_readonly_graphql_query("{ a { b { c { d { e { f { g { h { i } } } } } } } } }")
                .unwrap_err()
                .0,
            "GRAPHQL_DEPTH_EXCEEDED"
        );
    }

    #[test]
    fn allows_word_mutation_inside_search_string_literal() {
        let q = r#"{ products(search: "mutation coffee") { title } }"#;
        let parsed = parse_readonly_graphql_query(q)
            .expect("string literal must not trigger mutation block");
        assert_eq!(
            parsed.selections[0].arguments.get("search"),
            Some(&GqlValue::String("mutation coffee".to_string()))
        );
    }
}
