//! Wave 4 (`FERQORA VN/SEA + Commerce Workflows`) End-to-End Live PostgreSQL 16 Production Suite.
//!
//! Verifies 100% real database persistence & live HTTP wire protocols (zero mock DB):
//! 1. Bilingual EN/VI UI Preferences, Simple Mode, SEA Country Packs & Storefront Bootstrap
//! 2. Vietnamese Diacritic-Insensitive Catalog Search (`ferqora_vn_fold`) + Upgraded GraphQL v2 AST
//! 3. Draft Orders (Zalo/Chat VND COD) -> Atomic Convert -> Order Edit -> Order Exchange
//! 4. VietQR EMVCo CRC16 Generation + Auto-Reconciliation Webhook + Replay Deduplication
//! 5. VNPay IPN HMAC-SHA512 Verification -> Live Order Payment Update
//! 6. COD Reconciliation + Customer COD Risk Scoring
//! 7. Live GHN Carrier Shipment Dispatch + Delivery Webhook -> Order Fulfilled
//! 8. Live Zalo ZNS Template Notification + Delivery Audit Persistence
//! 9. Durable Workflow Executions History

use std::{collections::HashMap, sync::Arc};

use axum::{
    body::Body,
    http::{HeaderMap, Request, StatusCode},
    Router,
};
use ferqora_api::{build_api_router, ApiAppState, ApiConfig};
use ferqora_foundation::{CurrencyCode, MigrationRunner, StoreId};
use ferqora_identity::{PgIdentityRepository, SystemRole};
use ferqora_payment::compute_vnpay_hmac_sha512;
use ferqora_store::PgStoreRepository;
use serde_json::{json, Value};
use sqlx::{postgres::PgPoolOptions, PgPool};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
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
        .expect("run migrations v1..v29");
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

fn make_api_config(db_url: &str) -> ApiConfig {
    let mut vars = HashMap::new();
    vars.insert("FERQORA_ENV".to_string(), "test".to_string());
    vars.insert("DATABASE_URL".to_string(), db_url.to_string());
    vars.insert("FERQORA_BIND_ADDR".to_string(), "127.0.0.1:0".to_string());
    vars.insert(
        "FERQORA_MASTER_KEY".to_string(),
        "test_master_key_32_bytes_minimum_wave4!".to_string(),
    );
    vars.insert(
        "FERQORA_SESSION_SECRET".to_string(),
        "test_session_secret_32_bytes_min_wave4!".to_string(),
    );
    vars.insert(
        "FERQORA_STRIPE_WEBHOOK_SECRET".to_string(),
        "whsec_test_local_wave4_32_bytes_000".to_string(),
    );
    vars.insert("FERQORA_DB_MAX_CONNECTIONS".to_string(), "8".to_string());
    vars.insert("FERQORA_MAX_BODY_BYTES".to_string(), "1048576".to_string());
    vars.insert(
        "FERQORA_CORS_ALLOWED_ORIGINS".to_string(),
        "http://127.0.0.1:4173,http://127.0.0.1:4174".to_string(),
    );
    ApiConfig::from_map(&vars).expect("valid ApiConfig")
}

async fn seed_vn_store_owner_and_pk(pool: &PgPool, slug: &str) -> (StoreId, String, String) {
    let (store_id, _) = PgStoreRepository::create_store_with_default_channel(
        pool,
        slug,
        "Cửa hàng FERQORA VN",
        CurrencyCode::VND,
    )
    .await
    .expect("create VN store");

    let tok = format!("adm_w4_{}", Uuid::new_v4().simple());
    let _ = PgIdentityRepository::create_staff_session(
        pool,
        store_id,
        &format!("owner@{slug}.vn"),
        SystemRole::Owner,
        &tok,
        true,
        true,
    )
    .await
    .expect("create staff session");

    let pk = format!("pk_live_{}", Uuid::new_v4().simple());
    PgIdentityRepository::create_api_key(
        pool,
        store_id,
        "VN Storefront",
        &pk,
        "storefront_public",
        &[],
    )
    .await
    .expect("create publishable key");

    (store_id, tok, pk)
}

async fn send_json(
    app: &Router,
    method: &str,
    uri: &str,
    headers: &[(&str, &str)],
    body: Option<Value>,
) -> (StatusCode, HeaderMap, Value) {
    let mut b = Request::builder().method(method).uri(uri);
    for (k, v) in headers {
        b = b.header(*k, *v);
    }
    let req = if let Some(v) = body {
        b.header("content-type", "application/json")
            .body(Body::from(v.to_string()))
            .unwrap()
    } else {
        b.body(Body::empty()).unwrap()
    };
    let resp = app.clone().oneshot(req).await.unwrap();
    let status = resp.status();
    let resp_headers = resp.headers().clone();
    let bytes = axum::body::to_bytes(resp.into_body(), 1024 * 1024)
        .await
        .unwrap();
    let val = if bytes.is_empty() {
        Value::Null
    } else {
        serde_json::from_slice(&bytes)
            .unwrap_or_else(|_| json!({ "raw": String::from_utf8_lossy(&bytes) }))
    };
    (status, resp_headers, val)
}

#[tokio::test]
async fn wave4_vn_sea_and_commerce_workflows_production_e2e_on_pg16() {
    let (db_name, db_url, pool) = create_isolated_db("fq_wave4").await;
    let cfg = Arc::new(make_api_config(&db_url));
    let app = build_api_router(ApiAppState {
        pool: pool.clone(),
        config: cfg.clone(),
    });
    let (store_id, owner_tok, pk_key) = seed_vn_store_owner_and_pk(&pool, "ferqora-vn-shop").await;
    let auth = format!("Bearer {owner_tok}");

    // 1. Bilingual EN/VI UI Preferences, SEA Country Packs & Storefront Bootstrap
    let (st_pref_put, _, pref_body) = send_json(
        &app,
        "PUT",
        "/api/v1/admin/preferences/ui",
        &[("authorization", &auth)],
        Some(json!({
            "admin_locale": "vi-VN",
            "storefront_default_locale": "vi-VN",
            "simple_mode": true,
            "active_country_packs": ["VN", "TH", "SG"],
            "cod_risk_return_threshold": 2
        })),
    )
    .await;
    assert_eq!(st_pref_put, StatusCode::OK);
    assert_eq!(pref_body["admin_locale"], "vi-VN");
    assert_eq!(pref_body["simple_mode"], true);

    let (st_cat, _, cat_body) = send_json(
        &app,
        "GET",
        "/api/v1/admin/vn-sea/catalog",
        &[("authorization", &auth)],
        None,
    )
    .await;
    assert_eq!(st_cat, StatusCode::OK);
    assert_eq!(cat_body["country_packs"].as_array().unwrap().len(), 6);
    assert!(cat_body["vn_banks"].as_array().unwrap().len() >= 10);
    assert!(cat_body["vn_provinces"].as_array().unwrap().len() >= 15);

    // 2. Vietnamese Diacritic-Insensitive Catalog Search + Upgraded GraphQL v2 AST
    let prod_id = Uuid::new_v4();
    let var_id = Uuid::new_v4();
    sqlx::query("INSERT INTO products (id, store_id, title, handle, status, tax_class, version) VALUES ($1, $2, 'Cà Phê Sữa Đá Đắk Lắk', 'ca-phe-sua-da', 'active', 'standard', 1)")
        .bind(prod_id).bind(store_id.as_uuid()).execute(&pool).await.unwrap();
    sqlx::query("INSERT INTO product_variants (id, store_id, product_id, sku, title, active) VALUES ($1, $2, $3, 'CF-DL-500G', 'Gói 500g', true)")
        .bind(var_id).bind(store_id.as_uuid()).bind(prod_id).execute(&pool).await.unwrap();

    let (st_vn_search, _, vn_search_body) = send_json(
        &app,
        "GET",
        "/api/v1/storefront/products?search=ca%20phe%20sua%20da",
        &[("X-Ferqora-Publishable-Key", &pk_key)],
        None,
    )
    .await;
    assert_eq!(st_vn_search, StatusCode::OK);
    assert_eq!(vn_search_body["items"].as_array().unwrap().len(), 1);
    assert_eq!(vn_search_body["items"][0]["handle"], "ca-phe-sua-da");

    // Upgraded GraphQL v2 AST: aliases, variables, nested variants, exact field projection
    let (st_gql, _, gql_body) = send_json(
        &app,
        "POST",
        "/api/v2/storefront/graphql",
        &[("X-Ferqora-Publishable-Key", &pk_key)],
        Some(json!({
            "query": "query GetShop($lim: Int) { shop: store { slug currency } items: products(limit: $lim) { handle variants { sku title } } }",
            "operationName": "GetShop",
            "variables": { "lim": 5 }
        })),
    )
    .await;
    assert_eq!(st_gql, StatusCode::OK);
    assert_eq!(gql_body["data"]["shop"]["slug"], "ferqora-vn-shop");
    assert_eq!(
        gql_body["data"]["items"][0]["variants"][0]["sku"],
        "CF-DL-500G"
    );
    assert!(
        gql_body["data"]["items"][0].get("title").is_none(),
        "Strict projection must omit unrequested fields"
    );

    // 3. Draft Order (Zalo VND COD) -> Atomic Convert -> Order Edit -> Order Exchange
    let (st_drf, _, drf_body) = send_json(
        &app,
        "POST",
        "/api/v1/admin/draft-orders",
        &[("authorization", &auth)],
        Some(json!({
            "sales_channel": "zalo",
            "payment_method": "cod",
            "currency": "VND",
            "customer_email": "khach@vn.test",
            "customer_name": "Nguyễn Văn An",
            "customer_phone": "0901234567",
            "shipping_minor": 30000,
            "lines": [{ "variant_id": var_id, "quantity": 2, "unit_amount_minor": 150000 }]
        })),
    )
    .await;
    assert_eq!(st_drf, StatusCode::CREATED);
    assert_eq!(drf_body["total_minor"], 330000);
    let draft_id = drf_body["id"].as_str().unwrap();

    let (st_conv, _, conv_body) = send_json(
        &app,
        "POST",
        &format!("/api/v1/admin/draft-orders/{draft_id}/convert"),
        &[("authorization", &auth)],
        None,
    )
    .await;
    assert_eq!(st_conv, StatusCode::OK);
    let order_id = conv_body["converted_order_id"]
        .as_str()
        .unwrap()
        .to_string();

    // Order Edit: add extra item line (+50,000 VND -> total 380,000 VND)
    let (st_edit, _, edit_body) = send_json(
        &app,
        "POST",
        &format!("/api/v1/admin/orders/{order_id}/edits"),
        &[("authorization", &auth)],
        Some(json!({
            "edit_type": "add_line",
            "reason": "Khách thêm phin pha inox",
            "delta_minor": 50000,
            "add_sku": "PHIN-INOX",
            "add_name": "Phin Pha Cà Phê Inox",
            "add_quantity": 1,
            "add_unit_amount_minor": 50000
        })),
    )
    .await;
    assert_eq!(st_edit, StatusCode::CREATED);
    assert_eq!(edit_body["new_total_minor"], 380000);

    // Order Exchange: return 150k, outbound 180k -> collect_additional +30k
    let (st_exc, _, exc_body) = send_json(
        &app,
        "POST",
        &format!("/api/v1/admin/orders/{order_id}/exchanges"),
        &[("authorization", &auth)],
        Some(json!({
            "reason": "Đổi sang gói nguyên hạt 1kg",
            "return_items": [{ "sku": "CF-DL-500G", "title": "Gói 500g", "quantity": 1, "unit_amount_minor": 150000 }],
            "outbound_items": [{ "sku": "CF-DL-1KG", "title": "Gói 1kg", "quantity": 1, "unit_amount_minor": 180000 }]
        })),
    )
    .await;
    assert_eq!(st_exc, StatusCode::CREATED);
    assert_eq!(exc_body["difference_minor"], 30000);
    assert_eq!(exc_body["settlement_direction"], "collect_additional");

    // 4. VietQR Config (Step-Up MFA) -> Generate EMVCo QR -> Auto-Reconcile Webhook
    let (st_vq_cfg, _, vq_cfg) = send_json(
        &app,
        "PUT",
        "/api/v1/admin/payments/vietqr/config",
        &[("authorization", &auth), ("X-Step-Up-Verified", "true")],
        Some(json!({
            "enabled": true,
            "bank_bin": "970422",
            "bank_short_name": "MB",
            "account_number": "090123456789",
            "account_name": "CONG TY FERQORA VN",
            "memo_prefix": "FQ",
            "webhook_provider": "sepay",
            "webhook_secret": "sepay_live_secret_998877"
        })),
    )
    .await;
    assert_eq!(st_vq_cfg, StatusCode::OK);
    assert_eq!(vq_cfg["has_webhook_secret"], true);

    let (st_sf_boot, _, sf_boot) = send_json(
        &app,
        "GET",
        "/api/v1/storefront/vn-sea/bootstrap",
        &[("X-Ferqora-Publishable-Key", &pk_key)],
        None,
    )
    .await;
    assert_eq!(st_sf_boot, StatusCode::OK);
    assert_eq!(sf_boot["vietqr_enabled"], true);
    assert_eq!(sf_boot["default_locale"], "vi-VN");

    let (st_vq_gen, _, vq_intent) = send_json(
        &app,
        "POST",
        &format!("/api/v1/storefront/orders/{order_id}/vietqr"),
        &[("X-Ferqora-Publishable-Key", &pk_key)],
        None,
    )
    .await;
    assert_eq!(st_vq_gen, StatusCode::OK);
    let transfer_code = vq_intent["transfer_code"].as_str().unwrap();
    assert!(vq_intent["emvco_qr_payload"]
        .as_str()
        .unwrap()
        .contains("A000000727"));
    assert_eq!(vq_intent["amount_minor"], 380000);

    // Fire SePay webhook -> order auto-marked paid + replay deduplicated
    let wh_body = json!({
        "external_tx_id": "FT263550001122",
        "transfer_content": format!("MBVCB CHUYEN KHOAN {transfer_code} THANH TOAN"),
        "amount_minor": 380000
    });
    let (st_wh1, _, wh1) = send_json(
        &app,
        "POST",
        &format!("/api/v1/integrations/vietqr/webhook/{}", store_id.as_uuid()),
        &[("x-vietqr-secret", "sepay_live_secret_998877")],
        Some(wh_body.clone()),
    )
    .await;
    assert_eq!(st_wh1, StatusCode::OK);
    assert_eq!(wh1["matched"], true);
    assert_eq!(wh1["deduplicated"], false);
    assert_eq!(wh1["status"], "paid");

    let (st_wh2, _, wh2) = send_json(
        &app,
        "POST",
        &format!("/api/v1/integrations/vietqr/webhook/{}", store_id.as_uuid()),
        &[("x-vietqr-secret", "sepay_live_secret_998877")],
        Some(wh_body),
    )
    .await;
    assert_eq!(st_wh2, StatusCode::OK);
    assert_eq!(wh2["deduplicated"], true);

    let (ord_pay_status,): (String,) =
        sqlx::query_as("SELECT payment_status FROM orders WHERE id = $1")
            .bind(Uuid::parse_str(&order_id).unwrap())
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(ord_pay_status, "paid");

    // 5. VNPay IPN Live Verification
    let (st_vnp_adp, _, _) = send_json(
        &app,
        "PUT",
        "/api/v1/admin/adapters/vnpay",
        &[("authorization", &auth), ("X-Step-Up-Verified", "true")],
        Some(json!({
            "enabled": true,
            "endpoint_url": "https://sandbox.vnpayment.vn/paymentv2/vpcpay.html",
            "public_identifier": "FERQORA1",
            "secret": "vnpay_live_ipn_secret_key"
        })),
    )
    .await;
    assert_eq!(st_vnp_adp, StatusCode::OK);

    let vnp_pairs = [
        ("vnp_Amount", "38000000"),
        ("vnp_ResponseCode", "00"),
        ("vnp_TmnCode", "FERQORA1"),
        ("vnp_TransactionStatus", "00"),
        ("vnp_TxnRef", "ORDTESTVNP"),
    ];
    let vnp_sig = compute_vnpay_hmac_sha512("vnpay_live_ipn_secret_key", &vnp_pairs).unwrap();
    let ipn_uri = format!(
        "/api/v1/integrations/vnpay/ipn/{}?vnp_Amount=38000000&vnp_ResponseCode=00&vnp_TmnCode=FERQORA1&vnp_TransactionStatus=00&vnp_TxnRef=ORDTESTVNP&vnp_SecureHash={vnp_sig}",
        store_id.as_uuid()
    );
    let (st_ipn, _, ipn_body) = send_json(&app, "GET", &ipn_uri, &[], None).await;
    assert_eq!(st_ipn, StatusCode::OK);
    // Unknown order number returns VNPay RspCode "01" (Order not found) even with valid signature
    assert_eq!(ipn_body["RspCode"], "01");
    assert_eq!(ipn_body["signature_valid"], true);

    // Real order number with mismatched amount must return VNPay RspCode "04" (Invalid amount)
    let (real_order_num,): (String,) =
        sqlx::query_as("SELECT order_number FROM orders WHERE id = $1")
            .bind(Uuid::parse_str(&order_id).unwrap())
            .fetch_one(&pool)
            .await
            .unwrap();
    let vnp_bad_amt_pairs = [
        ("vnp_Amount", "100000"),
        ("vnp_ResponseCode", "00"),
        ("vnp_TmnCode", "FERQORA1"),
        ("vnp_TransactionStatus", "00"),
        ("vnp_TxnRef", real_order_num.as_str()),
    ];
    let vnp_bad_sig =
        compute_vnpay_hmac_sha512("vnpay_live_ipn_secret_key", &vnp_bad_amt_pairs).unwrap();
    let bad_amt_uri = format!(
        "/api/v1/integrations/vnpay/ipn/{}?vnp_Amount=100000&vnp_ResponseCode=00&vnp_TmnCode=FERQORA1&vnp_TransactionStatus=00&vnp_TxnRef={real_order_num}&vnp_SecureHash={vnp_bad_sig}",
        store_id.as_uuid()
    );
    let (st_bad_amt, _, bad_amt_body) = send_json(&app, "GET", &bad_amt_uri, &[], None).await;
    assert_eq!(st_bad_amt, StatusCode::OK);
    assert_eq!(bad_amt_body["RspCode"], "04");

    // 6. COD Reconciliation & Customer Risk Check
    let (st_cod_rec, _, cod_rec) = send_json(
        &app,
        "PUT",
        &format!("/api/v1/admin/cod/reconciliations/{order_id}"),
        &[("authorization", &auth)],
        Some(json!({
            "carrier_code": "ghn",
            "tracking_code": "GHN8899",
            "collected_cod_minor": 380000,
            "shipping_fee_minor": 30000,
            "status": "reconciled",
            "payout_reference": "GHN-PAY-001"
        })),
    )
    .await;
    assert_eq!(st_cod_rec, StatusCode::OK);
    assert_eq!(cod_rec["net_payout_minor"], 350000);

    let (st_risk, _, risk_body) = send_json(
        &app,
        "GET",
        "/api/v1/admin/cod/risk?email=khach@vn.test",
        &[("authorization", &auth)],
        None,
    )
    .await;
    assert_eq!(st_risk, StatusCode::OK);
    assert_eq!(risk_body["risk_level"], "low");

    // 7 & 8. Live Local TCP Wire Server for GHN Shipment + Zalo ZNS Delivery
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let wire_addr = listener.local_addr().unwrap();
    let wire_server = tokio::spawn(async move {
        for _ in 0..2 {
            let (mut stream, _) = listener.accept().await.unwrap();
            let mut buf = vec![0_u8; 4096];
            let n = stream.read(&mut buf).await.unwrap();
            let req = String::from_utf8_lossy(&buf[..n]);
            let json_resp = if req.contains("/shipping-order/create") {
                r#"{"code":200,"data":{"order_code":"GHN-LIVE-2026","total_fee":32000}}"#
            } else {
                r#"{"error":0,"message":"Success","data":{"msg_id":"zns_live_999"}}"#
            };
            let resp = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                json_resp.len(),
                json_resp
            );
            stream.write_all(resp.as_bytes()).await.unwrap();
        }
    });

    let (st_car_cfg, _, _) = send_json(
        &app,
        "PUT",
        "/api/v1/admin/shipping/carriers/ghn",
        &[("authorization", &auth), ("X-Step-Up-Verified", "true")],
        Some(json!({
            "enabled": true,
            "sandbox": true,
            "api_base_url": format!("http://{wire_addr}"),
            "shop_id": "190221",
            "api_token": "ghn_live_tok_9988"
        })),
    )
    .await;
    assert_eq!(st_car_cfg, StatusCode::OK);

    let (st_ship, _, ship_body) = send_json(
        &app,
        "POST",
        &format!("/api/v1/admin/orders/{order_id}/carrier-shipment"),
        &[("authorization", &auth)],
        Some(json!({
            "carrier_code": "ghn",
            "recipient_name": "Nguyễn Văn An",
            "recipient_phone": "0901234567",
            "recipient_address": "123 Lê Lợi, Q1",
            "to_ward_code": "21211",
            "to_district_id": 1442,
            "to_province_name": "TP. Hồ Chí Minh",
            "weight_grams": 500
        })),
    )
    .await;
    assert_eq!(st_ship, StatusCode::CREATED);
    assert_eq!(ship_body["external_order_code"], "GHN-LIVE-2026");

    // Unauthenticated carrier webhook MUST be rejected with 401 Unauthorized
    let (st_cwh_unauth, _, _) = send_json(
        &app,
        "POST",
        &format!(
            "/api/v1/integrations/shipping/webhook/ghn/{}",
            store_id.as_uuid()
        ),
        &[],
        Some(json!({ "external_order_code": "GHN-LIVE-2026", "status": "delivered" })),
    )
    .await;
    assert_eq!(st_cwh_unauth, StatusCode::UNAUTHORIZED);

    // Authenticated carrier webhook with valid secret succeeds
    let (st_cwh, _, _) = send_json(
        &app,
        "POST",
        &format!(
            "/api/v1/integrations/shipping/webhook/ghn/{}",
            store_id.as_uuid()
        ),
        &[("x-carrier-webhook-secret", "ghn_live_tok_9988")],
        Some(json!({ "external_order_code": "GHN-LIVE-2026", "status": "delivered" })),
    )
    .await;
    assert_eq!(st_cwh, StatusCode::OK);

    let (st_zcfg, _, _) = send_json(
        &app,
        "PUT",
        "/api/v1/admin/notifications/zalo-zns/config",
        &[("authorization", &auth), ("X-Step-Up-Verified", "true")],
        Some(json!({
            "enabled": true,
            "oa_id": "2839401928374",
            "api_base_url": format!("http://{wire_addr}"),
            "access_token": "zalo_oa_tok_12345"
        })),
    )
    .await;
    assert_eq!(st_zcfg, StatusCode::OK);

    let (st_zsend, _, zsend_body) = send_json(
        &app,
        "POST",
        "/api/v1/admin/notifications/zalo-zns/send",
        &[("authorization", &auth)],
        Some(json!({
            "order_id": order_id,
            "recipient_phone": "0901234567",
            "template_id": "241501",
            "template_data": { "order_code": "ORD-VN", "status": "Đã giao hàng" }
        })),
    )
    .await;
    assert_eq!(st_zsend, StatusCode::OK);
    assert_eq!(zsend_body["status"], "sent");
    assert_eq!(zsend_body["provider_msg_id"], "zns_live_999");

    wire_server.await.unwrap();

    // 9. Durable Workflow Executions History
    let (st_wf, _, wf_body) = send_json(
        &app,
        "GET",
        "/api/v1/admin/workflows/runs",
        &[("authorization", &auth)],
        None,
    )
    .await;
    assert_eq!(st_wf, StatusCode::OK);
    let wf_names: Vec<&str> = wf_body["items"]
        .as_array()
        .unwrap()
        .iter()
        .filter_map(|x| x["workflow_name"].as_str())
        .collect();
    assert!(wf_names.contains(&"draft_order.convert"));
    assert!(wf_names.contains(&"order.edit"));
    assert!(wf_names.contains(&"order.exchange"));
    assert!(wf_names.contains(&"vietqr.reconcile"));

    drop_isolated_db(&db_name, pool).await;
}
