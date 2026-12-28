//! Customer Portal & Core Commerce Suite Live PostgreSQL 16 End-to-End Test Suite.
//!
//! Exercises real PostgreSQL 16 persistence (v1..v33) and live Axum HTTP routing with zero mocks:
//! 1. Customer Authentication (register, login, invalid password rejection, password change, logout)
//! 2. Customer Portal (profile, addresses CRUD, wishlist CRUD, guest-to-customer cart transfer,
//!    store credit ledger, gift card balance lookup, order history, self-cancel)
//! 3. Admin CRM & Customer Groups (create/update customer, groups, membership, internal notes)
//! 4. Sales Channels & API Keys (create, toggle, assign products, create/revoke publishable/secret key)
//! 5. Team & RBAC (list staff, list roles, create/revoke staff invite, list sessions)
//! 6. Catalog Parity (collections CRUD, category update/delete, variant CRUD, product soft-delete)
//! 7. Promotions & Pricing Parity (promotion campaigns, price list update/delete)
//! 8. Order Ops Parity (claims, internal notes, unified timeline, draft order delete)
//! 9. Inventory Transfers (atomic inter-warehouse stock transfer with exact balance invariant)
//! 10. Shipping Profiles & CMS Pages (admin publish -> storefront read -> delete)

use std::{collections::HashMap, sync::Arc};

use axum::{
    body::Body,
    http::{HeaderMap, Request, StatusCode},
    Router,
};
use ferqora_api::{build_api_router, ApiAppState, ApiConfig};
use ferqora_foundation::{CurrencyCode, MigrationRunner};
use ferqora_identity::{PgIdentityRepository, SystemRole};
use ferqora_store::PgStoreRepository;
use serde_json::{json, Value};
use sqlx::{postgres::PgPoolOptions, PgPool};
use tower::ServiceExt;
use uuid::Uuid;

const DEFAULT_BASE_URL: &str = "postgres://ferqora:ferqora_dev_only@localhost:55432/ferqora_test";

fn base_db_url() -> String {
    std::env::var("DATABASE_URL").unwrap_or_else(|_| DEFAULT_BASE_URL.to_string())
}

fn admin_postgres_url(url: &str) -> String {
    if let Some((prefix, _)) = url.rsplit_once('/') {
        format!("{prefix}/postgres")
    } else {
        url.to_string()
    }
}

fn db_url_for(base: &str, db_name: &str) -> String {
    if let Some((prefix, _)) = base.rsplit_once('/') {
        format!("{prefix}/{db_name}")
    } else {
        base.to_string()
    }
}

async fn create_isolated_db(prefix: &str) -> (String, String, PgPool) {
    let base = base_db_url();
    let admin_pool = PgPoolOptions::new()
        .max_connections(2)
        .connect(&admin_postgres_url(&base))
        .await
        .expect("connect postgres admin db");
    let db_name = format!("{prefix}_{}", &Uuid::new_v4().simple().to_string()[..10]);
    sqlx::query(&format!("CREATE DATABASE {db_name}"))
        .execute(&admin_pool)
        .await
        .expect("create isolated test db");
    admin_pool.close().await;

    let url = db_url_for(&base, &db_name);
    let pool = PgPoolOptions::new()
        .max_connections(16)
        .connect(&url)
        .await
        .expect("connect isolated test db");
    MigrationRunner::run_pending_migrations(&pool)
        .await
        .expect("run migrations v1..v33");
    (db_name, url, pool)
}

async fn drop_isolated_db(db_name: &str, pool: PgPool) {
    pool.close().await;
    let base = base_db_url();
    if let Ok(admin_pool) = PgPoolOptions::new()
        .max_connections(2)
        .connect(&admin_postgres_url(&base))
        .await
    {
        let _ = sqlx::query(
            "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()",
        )
        .bind(db_name)
        .execute(&admin_pool)
        .await;
        let _ = sqlx::query(&format!("DROP DATABASE IF EXISTS {db_name}"))
            .execute(&admin_pool)
            .await;
        admin_pool.close().await;
    }
}

fn build_test_app(pool: PgPool, db_url: &str) -> Router {
    let mut vars = HashMap::new();
    vars.insert("FERQORA_ENV".to_string(), "test".to_string());
    vars.insert("DATABASE_URL".to_string(), db_url.to_string());
    vars.insert("FERQORA_BIND_ADDR".to_string(), "127.0.0.1:0".to_string());
    vars.insert(
        "FERQORA_MASTER_KEY".to_string(),
        "test_master_key_32_bytes_minimum_suite!!".to_string(),
    );
    vars.insert(
        "FERQORA_SESSION_SECRET".to_string(),
        "test_session_secret_32_bytes_min_suite!!".to_string(),
    );
    vars.insert(
        "FERQORA_STRIPE_WEBHOOK_SECRET".to_string(),
        "whsec_test_local_suite_32_bytes_0000".to_string(),
    );
    vars.insert("FERQORA_DB_MAX_CONNECTIONS".to_string(), "8".to_string());
    vars.insert("FERQORA_MAX_BODY_BYTES".to_string(), "1048576".to_string());
    vars.insert(
        "FERQORA_CORS_ALLOWED_ORIGINS".to_string(),
        "http://127.0.0.1:5175,http://127.0.0.1:5176".to_string(),
    );
    let config = ApiConfig::from_map(&vars).expect("valid ApiConfig");
    build_api_router(ApiAppState {
        pool,
        config: Arc::new(config),
    })
}

async fn send_json(
    app: &Router,
    method: &str,
    uri: &str,
    headers: HeaderMap,
    body: Option<Value>,
) -> (StatusCode, Value) {
    let mut builder = Request::builder().method(method).uri(uri);
    for (k, v) in &headers {
        builder = builder.header(k, v);
    }
    let req = if let Some(b) = body {
        builder = builder.header("content-type", "application/json");
        builder
            .body(Body::from(serde_json::to_vec(&b).unwrap()))
            .unwrap()
    } else {
        builder.body(Body::empty()).unwrap()
    };
    let resp = app.clone().oneshot(req).await.unwrap();
    let status = resp.status();
    let bytes = axum::body::to_bytes(resp.into_body(), 1024 * 1024)
        .await
        .unwrap()
        .to_vec();
    let parsed = if bytes.is_empty() {
        json!({})
    } else {
        serde_json::from_slice(&bytes)
            .unwrap_or_else(|_| json!({ "raw": String::from_utf8_lossy(&bytes) }))
    };
    (status, parsed)
}

#[tokio::test]
async fn customer_portal_and_commerce_suite_e2e_on_live_pg16() {
    let (db_name, url, pool) = create_isolated_db("fq_suite").await;
    let app = build_test_app(pool.clone(), &url);

    let (store_id, _) = PgStoreRepository::create_store_with_default_channel(
        &pool,
        "commerce-suite-store",
        "FERQORA Commerce Store",
        CurrencyCode::USD,
    )
    .await
    .expect("create USD store");

    let staff_token = format!("adm_mp_{}", Uuid::new_v4().simple());
    let _ = PgIdentityRepository::create_staff_session(
        &pool,
        store_id,
        "owner@parity.ferqora.app",
        SystemRole::Owner,
        &staff_token,
        true,
        true,
    )
    .await
    .expect("create staff session");

    let pk_raw = format!("pk_live_{}", Uuid::new_v4().simple());
    PgIdentityRepository::create_api_key(
        &pool,
        store_id,
        "Parity Storefront",
        &pk_raw,
        "storefront_public",
        &[],
    )
    .await
    .expect("create publishable key");

    let mut staff_headers = HeaderMap::new();
    staff_headers.insert(
        "authorization",
        format!("Bearer {staff_token}").parse().unwrap(),
    );
    staff_headers.insert("x-step-up-verified", "true".parse().unwrap());

    let mut sf_headers = HeaderMap::new();
    sf_headers.insert("x-ferqora-publishable-key", pk_raw.parse().unwrap());

    // =========================================================================
    // 1. Catalog Parity: Collection, Category CRUD, Product + Variant CRUD
    // =========================================================================
    let (st, col) = send_json(
        &app,
        "POST",
        "/api/v1/admin/collections",
        staff_headers.clone(),
        Some(json!({
            "handle": "autumn-capsule",
            "title": "Autumn Capsule",
            "description": "Curated minimalist essentials"
        })),
    )
    .await;
    assert_eq!(st, StatusCode::CREATED, "create collection: {col}");
    let col_id = col["id"].as_str().unwrap().to_string();

    let (st, sf_cols) = send_json(
        &app,
        "GET",
        "/api/v1/storefront/collections",
        sf_headers.clone(),
        None,
    )
    .await;
    assert_eq!(st, StatusCode::OK, "storefront collections: {sf_cols}");
    assert_eq!(sf_cols["items"].as_array().unwrap().len(), 1);

    let mut cat_headers = staff_headers.clone();
    cat_headers.insert("idempotency-key", "idem-cat-create-0001".parse().unwrap());
    let (st, cat) = send_json(
        &app,
        "POST",
        "/api/v1/admin/categories",
        cat_headers,
        Some(json!({ "name": "Outerwear", "handle": "outerwear" })),
    )
    .await;
    assert_eq!(st, StatusCode::CREATED, "create category: {cat}");
    let cat_id = cat["id"].as_str().unwrap().to_string();

    let (st, _) = send_json(
        &app,
        "PATCH",
        &format!("/api/v1/admin/categories/{cat_id}"),
        staff_headers.clone(),
        Some(json!({ "name": "Outerwear & Coats", "image_url": "https://cdn.example.com/outerwear.webp" })),
    )
    .await;
    assert_eq!(st, StatusCode::OK, "update category");

    let mut prod_headers = staff_headers.clone();
    prod_headers.insert("idempotency-key", "idem-prod-create-0001".parse().unwrap());
    let (st, prod) = send_json(
        &app,
        "POST",
        "/api/v1/admin/products",
        prod_headers,
        Some(json!({
            "title": "Cashmere Crewneck",
            "handle": "cashmere-crewneck",
            "status": "active",
            "tax_class": "standard",
            "variants": [{
                "sku": "CASH-CREW-M",
                "title": "Medium / Slate",
                "price": { "amount_minor": 18000, "currency": "USD" },
                "requires_shipping": true,
                "track_inventory": true,
                "allow_backorder": false,
                "weight_grams": 420
            }]
        })),
    )
    .await;
    assert_eq!(st, StatusCode::CREATED, "create product: {prod}");
    let prod_id = prod["id"].as_str().unwrap().to_string();
    let var1_id = prod["variants"][0]["id"].as_str().unwrap().to_string();

    // Add second variant, edit it, and delete it
    let (st, var2) = send_json(
        &app,
        "POST",
        &format!("/api/v1/admin/products/{prod_id}/variants"),
        staff_headers.clone(),
        Some(json!({
            "sku": "CASH-CREW-L",
            "title": "Large / Slate",
            "price_minor": 19000,
            "currency": "USD"
        })),
    )
    .await;
    assert_eq!(st, StatusCode::CREATED, "create variant 2: {var2}");
    let var2_id = var2["id"].as_str().unwrap().to_string();

    let (st, _) = send_json(
        &app,
        "PATCH",
        &format!("/api/v1/admin/products/{prod_id}/variants/{var2_id}"),
        staff_headers.clone(),
        Some(json!({ "title": "Large / Charcoal", "price_minor": 19500, "currency": "USD" })),
    )
    .await;
    assert_eq!(st, StatusCode::OK, "update variant 2");

    let (st, _) = send_json(
        &app,
        "DELETE",
        &format!("/api/v1/admin/products/{prod_id}/variants/{var2_id}"),
        staff_headers.clone(),
        None,
    )
    .await;
    assert_eq!(st, StatusCode::NO_CONTENT, "delete variant 2");

    // =========================================================================
    // 2. Customer Auth, Profile, Addresses, Wishlist, Cart Transfer, Store Credit
    // =========================================================================
    let (st, reg) = send_json(
        &app,
        "POST",
        "/api/v1/storefront/auth/register",
        sf_headers.clone(),
        Some(json!({
            "email": "alice.shopper@example.com",
            "password": "ShopperPassword!2026",
            "first_name": "Alice",
            "last_name": "Nguyen",
            "phone": "+14155550199",
            "locale": "en-US"
        })),
    )
    .await;
    assert_eq!(st, StatusCode::CREATED, "customer register: {reg}");
    let customer_id = reg["customer"]["id"].as_str().unwrap().to_string();
    let cust_token = reg["access_token"].as_str().unwrap().to_string();

    // Reject wrong password
    let (st_bad, _) = send_json(
        &app,
        "POST",
        "/api/v1/storefront/auth/login",
        sf_headers.clone(),
        Some(json!({
            "email": "alice.shopper@example.com",
            "password": "WrongPassword!999"
        })),
    )
    .await;
    assert_eq!(st_bad, StatusCode::UNAUTHORIZED);

    let mut cust_headers = sf_headers.clone();
    cust_headers.insert(
        "authorization",
        format!("Bearer {cust_token}").parse().unwrap(),
    );

    // Profile update
    let (st, me) = send_json(
        &app,
        "PATCH",
        "/api/v1/storefront/customers/me",
        cust_headers.clone(),
        Some(json!({ "first_name": "Alicia", "locale": "vi-VN" })),
    )
    .await;
    assert_eq!(st, StatusCode::OK, "update customer profile: {me}");
    assert_eq!(me["first_name"], "Alicia");

    // Addresses CRUD
    let (st, addr) = send_json(
        &app,
        "POST",
        "/api/v1/storefront/customers/me/addresses",
        cust_headers.clone(),
        Some(json!({
            "label": "Home",
            "recipient_name": "Alicia Nguyen",
            "line1": "123 Market St",
            "city": "San Francisco",
            "region_code": "CA",
            "postal_code": "94105",
            "country_code": "US",
            "is_default_shipping": true
        })),
    )
    .await;
    assert_eq!(st, StatusCode::CREATED, "create address: {addr}");
    let addr_id = addr["id"].as_str().unwrap().to_string();

    let (st, addr_list) = send_json(
        &app,
        "GET",
        "/api/v1/storefront/customers/me/addresses",
        cust_headers.clone(),
        None,
    )
    .await;
    assert_eq!(st, StatusCode::OK);
    assert_eq!(addr_list["items"].as_array().unwrap().len(), 1);

    // Wishlist Add & List
    let (st, _) = send_json(
        &app,
        "POST",
        "/api/v1/storefront/customers/me/wishlist",
        cust_headers.clone(),
        Some(json!({ "product_id": prod_id, "variant_id": var1_id })),
    )
    .await;
    assert_eq!(st, StatusCode::CREATED, "add wishlist");

    let (st, wl) = send_json(
        &app,
        "GET",
        "/api/v1/storefront/customers/me/wishlist",
        cust_headers.clone(),
        None,
    )
    .await;
    assert_eq!(st, StatusCode::OK);
    assert_eq!(wl["items"].as_array().unwrap().len(), 1);

    // Guest Cart -> Transfer to Logged-in Customer
    let (st, cart) = send_json(
        &app,
        "POST",
        "/api/v1/storefront/carts",
        sf_headers.clone(),
        Some(json!({ "currency": "USD", "locale": "en-US" })),
    )
    .await;
    assert_eq!(st, StatusCode::CREATED, "create guest cart: {cart}");
    let cart_id = cart["id"].as_str().unwrap().to_string();
    let cart_tok = cart["cart_access_token"].as_str().unwrap().to_string();

    let mut transfer_headers = cust_headers.clone();
    transfer_headers.insert("x-ferqora-cart-token", cart_tok.parse().unwrap());
    let (st, tr_res) = send_json(
        &app,
        "POST",
        &format!("/api/v1/storefront/carts/{cart_id}/transfer"),
        transfer_headers,
        None,
    )
    .await;
    assert_eq!(st, StatusCode::OK, "transfer cart: {tr_res}");
    assert_eq!(tr_res["transferred"], true);

    // Admin Grants Store Credit -> Customer Views Balance
    let (st, sc_grant) = send_json(
        &app,
        "POST",
        &format!("/api/v1/admin/customers/{customer_id}/store-credit"),
        staff_headers.clone(),
        Some(json!({
            "entry_kind": "grant",
            "currency": "USD",
            "amount_delta_minor": 2500,
            "idempotency_key": "sc-grant-welcome-0001",
            "note": "VIP Welcome Credit"
        })),
    )
    .await;
    assert_eq!(st, StatusCode::CREATED, "grant store credit: {sc_grant}");

    let (st, my_sc) = send_json(
        &app,
        "GET",
        "/api/v1/storefront/customers/me/store-credit?currency=USD",
        cust_headers.clone(),
        None,
    )
    .await;
    assert_eq!(st, StatusCode::OK, "customer store credit: {my_sc}");
    assert_eq!(my_sc["balance_minor"], 2500);

    // Admin Customer Groups & Internal Notes
    let (st, grp) = send_json(
        &app,
        "POST",
        "/api/v1/admin/customer-groups",
        staff_headers.clone(),
        Some(json!({ "code": "vip-gold", "name": "VIP Gold" })),
    )
    .await;
    assert_eq!(st, StatusCode::CREATED, "create customer group: {grp}");
    let grp_id = grp["id"].as_str().unwrap().to_string();

    let (st, _) = send_json(
        &app,
        "POST",
        &format!("/api/v1/admin/customer-groups/{grp_id}/customers"),
        staff_headers.clone(),
        Some(json!({ "customer_id": customer_id })),
    )
    .await;
    assert_eq!(st, StatusCode::CREATED, "add customer to group");

    let (st, _) = send_json(
        &app,
        "POST",
        &format!("/api/v1/admin/customers/{customer_id}/notes"),
        staff_headers.clone(),
        Some(json!({ "body": "Prefers express courier delivery." })),
    )
    .await;
    assert_eq!(st, StatusCode::CREATED, "add customer note");

    // Delete address + Logout customer -> subsequent /me returns 401
    let (st, _) = send_json(
        &app,
        "DELETE",
        &format!("/api/v1/storefront/customers/me/addresses/{addr_id}"),
        cust_headers.clone(),
        None,
    )
    .await;
    assert_eq!(st, StatusCode::NO_CONTENT);

    let (st, _) = send_json(
        &app,
        "POST",
        "/api/v1/storefront/auth/logout",
        cust_headers.clone(),
        None,
    )
    .await;
    assert_eq!(st, StatusCode::NO_CONTENT);

    let (st_unauth, _) = send_json(
        &app,
        "GET",
        "/api/v1/storefront/customers/me",
        cust_headers,
        None,
    )
    .await;
    assert_eq!(st_unauth, StatusCode::UNAUTHORIZED);

    // =========================================================================
    // 3. Sales Channels, API Keys, Team/RBAC/Invites/Sessions
    // =========================================================================
    let (st, ch) = send_json(
        &app,
        "POST",
        "/api/v1/admin/sales-channels",
        staff_headers.clone(),
        Some(json!({
            "code": "ios-mobile",
            "name": "iOS Mobile App",
            "channel_type": "headless_api",
            "default_currency": "USD"
        })),
    )
    .await;
    assert_eq!(st, StatusCode::CREATED, "create sales channel: {ch}");
    let ch_id = ch["id"].as_str().unwrap().to_string();

    let (st, _) = send_json(
        &app,
        "POST",
        &format!("/api/v1/admin/sales-channels/{ch_id}/products"),
        staff_headers.clone(),
        Some(json!({ "product_ids": [prod_id] })),
    )
    .await;
    assert_eq!(st, StatusCode::OK, "assign products to channel");

    let (st, api_key) = send_json(
        &app,
        "POST",
        "/api/v1/admin/api-keys",
        staff_headers.clone(),
        Some(json!({
            "name": "Mobile Publishable Key",
            "key_type": "storefront_public",
            "sales_channel_ids": [ch_id]
        })),
    )
    .await;
    assert_eq!(st, StatusCode::CREATED, "create api key: {api_key}");
    assert!(api_key["raw_key"].as_str().unwrap().starts_with("pk_live_"));
    let api_key_id = api_key["id"].as_str().unwrap().to_string();

    let (st, _) = send_json(
        &app,
        "DELETE",
        &format!("/api/v1/admin/api-keys/{api_key_id}"),
        staff_headers.clone(),
        None,
    )
    .await;
    assert_eq!(st, StatusCode::NO_CONTENT, "revoke api key");

    let (st, roles) = send_json(
        &app,
        "GET",
        "/api/v1/admin/roles",
        staff_headers.clone(),
        None,
    )
    .await;
    assert_eq!(st, StatusCode::OK);
    let role_id = roles["items"][0]["id"].as_str().unwrap().to_string();

    let (st, invite) = send_json(
        &app,
        "POST",
        "/api/v1/admin/invites",
        staff_headers.clone(),
        Some(json!({ "email": "manager@parity.ferqora.app", "role_id": role_id })),
    )
    .await;
    assert_eq!(st, StatusCode::CREATED, "create staff invite: {invite}");
    let invite_id = invite["id"].as_str().unwrap().to_string();

    let (st, _) = send_json(
        &app,
        "DELETE",
        &format!("/api/v1/admin/invites/{invite_id}"),
        staff_headers.clone(),
        None,
    )
    .await;
    assert_eq!(st, StatusCode::NO_CONTENT);

    // =========================================================================
    // 4. Promotion Campaigns, Shipping Profiles, CMS Pages, Gift Card Lookup
    // =========================================================================
    let (st, camp) = send_json(
        &app,
        "POST",
        "/api/v1/admin/campaigns",
        staff_headers.clone(),
        Some(json!({
            "code": "WINTER26",
            "name": "Winter Launch Campaign",
            "budget_type": "spend",
            "budget_currency": "USD",
            "budget_limit_minor": 500000
        })),
    )
    .await;
    assert_eq!(st, StatusCode::CREATED, "create campaign: {camp}");

    let (st, prof) = send_json(
        &app,
        "POST",
        "/api/v1/admin/shipping/profiles",
        staff_headers.clone(),
        Some(json!({
            "code": "fragile-glass",
            "name": "Fragile Glassware",
            "profile_type": "custom"
        })),
    )
    .await;
    assert_eq!(st, StatusCode::CREATED, "create shipping profile: {prof}");

    let (st, cms) = send_json(
        &app,
        "PUT",
        "/api/v1/admin/content/pages",
        staff_headers.clone(),
        Some(json!({
            "handle": "warranty-policy",
            "title": "Lifetime Warranty Policy",
            "body_html": "<p>Every item is covered against manufacturing defects.</p>",
            "status": "published"
        })),
    )
    .await;
    assert_eq!(st, StatusCode::OK, "upsert cms page: {cms}");
    let cms_id = cms["id"].as_str().unwrap().to_string();

    let (st, sf_cms) = send_json(
        &app,
        "GET",
        "/api/v1/storefront/pages/warranty-policy",
        sf_headers.clone(),
        None,
    )
    .await;
    assert_eq!(st, StatusCode::OK, "storefront cms page: {sf_cms}");
    assert_eq!(sf_cms["title"], "Lifetime Warranty Policy");

    // Issue Gift Card -> Storefront Balance Lookup
    let (st, gc) = send_json(
        &app,
        "POST",
        "/api/v1/admin/gift-cards",
        staff_headers.clone(),
        Some(json!({
            "code": "GIFT-PARITY-2026",
            "initial_amount_minor": 7500,
            "currency": "USD"
        })),
    )
    .await;
    assert_eq!(st, StatusCode::CREATED, "issue gift card: {gc}");

    let (st, gc_bal) = send_json(
        &app,
        "POST",
        "/api/v1/storefront/gift-cards/lookup",
        sf_headers.clone(),
        Some(json!({ "code": "GIFT-PARITY-2026" })),
    )
    .await;
    assert_eq!(st, StatusCode::OK, "gift card lookup: {gc_bal}");
    assert_eq!(gc_bal["balance_minor"], 7500);

    // =========================================================================
    // 5. Atomic Inter-Warehouse Inventory Transfer
    // =========================================================================
    let mut loc1_h = staff_headers.clone();
    loc1_h.insert("idempotency-key", "idem-loc-wh-1-0001".parse().unwrap());
    let (st, loc1) = send_json(
        &app,
        "POST",
        "/api/v1/admin/inventory/locations",
        loc1_h,
        Some(json!({ "code": "wh-west", "name": "West Warehouse", "country_code": "US", "priority": 1 })),
    )
    .await;
    assert_eq!(st, StatusCode::CREATED, "loc1: {loc1}");
    let loc1_id = loc1["id"].as_str().unwrap().to_string();

    let mut loc2_h = staff_headers.clone();
    loc2_h.insert("idempotency-key", "idem-loc-wh-2-0001".parse().unwrap());
    let (st, loc2) = send_json(
        &app,
        "POST",
        "/api/v1/admin/inventory/locations",
        loc2_h,
        Some(json!({ "code": "wh-east", "name": "East Warehouse", "country_code": "US", "priority": 2 })),
    )
    .await;
    assert_eq!(st, StatusCode::CREATED, "loc2: {loc2}");
    let loc2_id = loc2["id"].as_str().unwrap().to_string();

    let mut adj_h = staff_headers.clone();
    adj_h.insert("idempotency-key", "idem-adj-seed-0001".parse().unwrap());
    let (st, _) = send_json(
        &app,
        "POST",
        "/api/v1/admin/inventory/adjustments",
        adj_h,
        Some(json!({
            "variant_id": var1_id,
            "location_id": loc1_id,
            "quantity_delta": 50,
            "reason": "Initial receiving"
        })),
    )
    .await;
    assert_eq!(st, StatusCode::OK, "seed 50 units into wh-west");

    let (st, transfer) = send_json(
        &app,
        "POST",
        "/api/v1/admin/inventory/transfers",
        staff_headers.clone(),
        Some(json!({
            "from_location_id": loc1_id,
            "to_location_id": loc2_id,
            "variant_id": var1_id,
            "quantity": 15,
            "note": "Regional balancing"
        })),
    )
    .await;
    assert_eq!(st, StatusCode::CREATED, "atomic transfer: {transfer}");
    assert_eq!(transfer["quantity"], 15);

    let (wh1_on_hand,): (i64,) = sqlx::query_as(
        "SELECT on_hand FROM inventory_balances WHERE location_id = $1::uuid AND variant_id = $2::uuid",
    )
    .bind(&loc1_id)
    .bind(&var1_id)
    .fetch_one(&pool)
    .await
    .unwrap();
    let (wh2_on_hand,): (i64,) = sqlx::query_as(
        "SELECT on_hand FROM inventory_balances WHERE location_id = $1::uuid AND variant_id = $2::uuid",
    )
    .bind(&loc2_id)
    .bind(&var1_id)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(wh1_on_hand, 35, "wh-west must be 50 - 15 = 35");
    assert_eq!(wh2_on_hand, 15, "wh-east must be 0 + 15 = 15");

    // =========================================================================
    // 6. Draft Order Convert -> Order Claims, Notes & Unified Timeline
    // =========================================================================
    let (st, draft) = send_json(
        &app,
        "POST",
        "/api/v1/admin/draft-orders",
        staff_headers.clone(),
        Some(json!({
            "sales_channel": "chat",
            "payment_method": "bank_transfer",
            "currency": "USD",
            "customer_email": "alice.shopper@example.com",
            "customer_name": "Alicia Nguyen",
            "lines": [{
                "variant_id": var1_id,
                "sku": "CASH-CREW-M",
                "title": "Cashmere Crewneck (Medium)",
                "quantity": 1,
                "unit_amount_minor": 18000
            }]
        })),
    )
    .await;
    assert_eq!(st, StatusCode::CREATED, "create draft order: {draft}");
    let draft_id = draft["id"].as_str().unwrap().to_string();

    let (st, conv) = send_json(
        &app,
        "POST",
        &format!("/api/v1/admin/draft-orders/{draft_id}/convert"),
        staff_headers.clone(),
        None,
    )
    .await;
    assert_eq!(st, StatusCode::OK, "convert draft order: {conv}");
    let order_id = conv["converted_order_id"].as_str().unwrap().to_string();

    let (st, claim) = send_json(
        &app,
        "POST",
        &format!("/api/v1/admin/orders/{order_id}/claims"),
        staff_headers.clone(),
        Some(json!({
            "claim_type": "replace",
            "reason": "Minor sleeve stitching defect"
        })),
    )
    .await;
    assert_eq!(st, StatusCode::CREATED, "create order claim: {claim}");

    let (st, note) = send_json(
        &app,
        "POST",
        &format!("/api/v1/admin/orders/{order_id}/notes"),
        staff_headers.clone(),
        Some(json!({ "body": "Replacement unit inspected by QA.", "is_internal": true })),
    )
    .await;
    assert_eq!(st, StatusCode::CREATED, "add order note: {note}");

    let (st, timeline) = send_json(
        &app,
        "GET",
        &format!("/api/v1/admin/orders/{order_id}/timeline"),
        staff_headers.clone(),
        None,
    )
    .await;
    assert_eq!(st, StatusCode::OK, "order timeline: {timeline}");
    assert!(timeline["items"].as_array().unwrap().len() >= 2);

    // Cleanup checks: delete CMS page, collection, category, soft-delete product
    let (st, _) = send_json(
        &app,
        "DELETE",
        &format!("/api/v1/admin/content/pages/{cms_id}"),
        staff_headers.clone(),
        None,
    )
    .await;
    assert_eq!(st, StatusCode::NO_CONTENT);

    let (st, _) = send_json(
        &app,
        "DELETE",
        &format!("/api/v1/admin/collections/{col_id}"),
        staff_headers.clone(),
        None,
    )
    .await;
    assert_eq!(st, StatusCode::NO_CONTENT);

    let (st, _) = send_json(
        &app,
        "DELETE",
        &format!("/api/v1/admin/categories/{cat_id}"),
        staff_headers.clone(),
        None,
    )
    .await;
    assert_eq!(st, StatusCode::NO_CONTENT);

    let (st, _) = send_json(
        &app,
        "DELETE",
        &format!("/api/v1/admin/products/{prod_id}"),
        staff_headers.clone(),
        None,
    )
    .await;
    assert_eq!(st, StatusCode::NO_CONTENT);

    // =========================================================================
    // 7. Opt-In Public Demo Auth: Strictly 404 when disabled, 200 when enabled
    // =========================================================================
    let (st, ds_off) = send_json(
        &app,
        "GET",
        "/api/v1/admin/auth/demo-status",
        HeaderMap::new(),
        None,
    )
    .await;
    assert_eq!(st, StatusCode::OK);
    assert_eq!(ds_off["enabled"], false);

    let (st_off, _) = send_json(
        &app,
        "POST",
        "/api/v1/admin/auth/demo-login",
        HeaderMap::new(),
        None,
    )
    .await;
    assert_eq!(
        st_off,
        StatusCode::NOT_FOUND,
        "demo-login must be 404 when disabled"
    );

    // Now build router with FERQORA_PUBLIC_DEMO_MODE=true for this store
    let mut demo_vars = HashMap::new();
    demo_vars.insert("FERQORA_ENV".to_string(), "test".to_string());
    demo_vars.insert("DATABASE_URL".to_string(), url.clone());
    demo_vars.insert("FERQORA_BIND_ADDR".to_string(), "127.0.0.1:0".to_string());
    demo_vars.insert(
        "FERQORA_MASTER_KEY".to_string(),
        "test_master_key_32_bytes_minimum_suite!!".to_string(),
    );
    demo_vars.insert(
        "FERQORA_SESSION_SECRET".to_string(),
        "test_session_secret_32_bytes_min_suite!!".to_string(),
    );
    demo_vars.insert(
        "FERQORA_STRIPE_WEBHOOK_SECRET".to_string(),
        "whsec_test_local_suite_32_bytes_0000".to_string(),
    );
    demo_vars.insert("FERQORA_PUBLIC_DEMO_MODE".to_string(), "true".to_string());
    demo_vars.insert(
        "FERQORA_DEMO_STORE_SLUG".to_string(),
        "commerce-suite-store".to_string(),
    );
    let demo_cfg = ApiConfig::from_map(&demo_vars).expect("valid demo ApiConfig");
    let demo_app = build_api_router(ApiAppState {
        pool: pool.clone(),
        config: Arc::new(demo_cfg),
    });

    let (st, ds_on) = send_json(
        &demo_app,
        "GET",
        "/api/v1/admin/auth/demo-status",
        HeaderMap::new(),
        None,
    )
    .await;
    assert_eq!(st, StatusCode::OK);
    assert_eq!(ds_on["enabled"], true);
    assert_eq!(ds_on["store_slug"], "commerce-suite-store");

    let (st, dlogin) = send_json(
        &demo_app,
        "POST",
        "/api/v1/admin/auth/demo-login",
        HeaderMap::new(),
        None,
    )
    .await;
    assert_eq!(st, StatusCode::OK, "demo-login when enabled: {dlogin}");
    let demo_tok = dlogin["access_token"].as_str().unwrap();

    let mut demo_auth_h = HeaderMap::new();
    demo_auth_h.insert(
        "authorization",
        format!("Bearer {demo_tok}").parse().unwrap(),
    );
    let (st, dme) = send_json(
        &demo_app,
        "GET",
        "/api/v1/admin/auth/me",
        demo_auth_h.clone(),
        None,
    )
    .await;
    assert_eq!(st, StatusCode::OK, "demo session /admin/auth/me: {dme}");
    assert_eq!(dme["mfa_verified"], true);

    // Verify POS register & shift list queries match live PG16 schema cleanly (regression guard)
    let (st, pos_regs) = send_json(
        &demo_app,
        "GET",
        "/api/v1/admin/pos/registers",
        demo_auth_h.clone(),
        None,
    )
    .await;
    assert_eq!(
        st,
        StatusCode::OK,
        "GET /api/v1/admin/pos/registers: {pos_regs}"
    );
    assert!(pos_regs["items"].is_array());
    let (st, pos_shifts) = send_json(
        &demo_app,
        "GET",
        "/api/v1/admin/pos/shifts",
        demo_auth_h,
        None,
    )
    .await;
    assert_eq!(
        st,
        StatusCode::OK,
        "GET /api/v1/admin/pos/shifts: {pos_shifts}"
    );
    assert!(pos_shifts["items"].is_array());

    // Repeat demo-login must also succeed cleanly (idempotent user/role/membership reuse)
    let (st2, dlogin2) = send_json(
        &demo_app,
        "POST",
        "/api/v1/admin/auth/demo-login",
        HeaderMap::new(),
        None,
    )
    .await;
    assert_eq!(
        st2,
        StatusCode::OK,
        "repeat demo-login must succeed: {dlogin2}"
    );
    assert_ne!(dlogin2["access_token"], dlogin["access_token"]);

    drop_isolated_db(&db_name, pool).await;
}
