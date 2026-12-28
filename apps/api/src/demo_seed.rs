//! Idempotent KOVA Studio & Goods Demo Store Seeder (`apps/api/src/demo_seed.rs`).
//!
//! Shared cleanly between:
//! - `POST /api/v1/admin/onboarding/seed-demo` (Admin Onboarding Wizard 1-click Demo Setup)
//! - `ferqora seed-demo --store-slug <slug> --theme <dawn|atelier|pulse|botanica>` (CLI & Installer)

use chrono::{Duration, Utc};
use ferqora_content::{
    PgThemeLayoutRepository, PgThemeRepository, ThemeConfiguration, UpsertThemeDraftInput,
};
use ferqora_foundation::{DomainError, RequestId, StoreId, UserId};
use ferqora_observability::{AuditActorType, NewAuditEvent, PgAuditRepository};
use ferqora_store::StoreScopeGuard;
use serde::{Deserialize, Serialize};
use sqlx::PgPool;
use uuid::Uuid;

const PRESET_DAWN_JSON: &str = include_str!("../../../themes/presets/dawn.json");
const PRESET_ATELIER_JSON: &str = include_str!("../../../themes/presets/atelier.json");
const PRESET_PULSE_JSON: &str = include_str!("../../../themes/presets/pulse.json");
const PRESET_BOTANICA_JSON: &str = include_str!("../../../themes/presets/botanica.json");

#[derive(Debug, Clone, Deserialize)]
struct PresetFileEnvelope {
    theme_id: String,
    name: String,
    theme_version: String,
    compatibility_version: String,
    locale: String,
    config: ThemeConfiguration,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SeedDemoOptions {
    #[serde(default = "default_theme_preset")]
    pub theme_preset: String,
    #[serde(default = "default_true")]
    pub include_orders: bool,
}

fn default_theme_preset() -> String {
    "dawn".to_string()
}

fn default_true() -> bool {
    true
}

impl Default for SeedDemoOptions {
    fn default() -> Self {
        Self {
            theme_preset: default_theme_preset(),
            include_orders: true,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SeedDemoReport {
    pub store_id: StoreId,
    pub active_theme_preset: String,
    pub categories_seeded: usize,
    pub products_seeded: usize,
    pub variants_seeded: usize,
    pub customers_seeded: usize,
    pub orders_seeded: usize,
    pub promotions_seeded: usize,
    pub themes_registered: usize,
    pub idempotent_replay: bool,
}

pub fn normalize_theme_preset(raw: &str) -> Result<&'static str, DomainError> {
    match raw
        .trim()
        .to_ascii_lowercase()
        .trim_start_matches("ferqora-")
    {
        "" | "dawn" | "default" => Ok("dawn"),
        "atelier" => Ok("atelier"),
        "pulse" => Ok("pulse"),
        "botanica" => Ok("botanica"),
        other => Err(DomainError::Validation {
            code: "INVALID_THEME_PRESET",
            message: format!(
                "Unsupported theme preset '{other}'. Choose one of: dawn, atelier, pulse, botanica"
            ),
        }),
    }
}

struct DemoVariantSpec {
    sku: &'static str,
    title: &'static str,
    price_minor: i64,
    compare_at_minor: Option<i64>,
    requires_shipping: bool,
    track_inventory: bool,
    on_hand: i64,
    weight_grams: i32,
}

struct DemoProductSpec {
    handle: &'static str,
    title: &'static str,
    subtitle: &'static str,
    category_handle: &'static str,
    tax_class: &'static str,
    media_url: &'static str,
    media_alt: &'static str,
    description_html: &'static str,
    variants: &'static [DemoVariantSpec],
}

const DEMO_CATEGORIES: &[(&str, &str, &str)] = &[
    (
        "workspace-audio",
        "Workspace & Audio",
        "Studio-grade acoustic headphones, anodized lighting, and tactile mechanical input.",
    ),
    (
        "ceramics-living",
        "Ceramics & Living",
        "Hand-thrown kiln stoneware, pour-over coffee rituals, and Belgian table linens.",
    ),
    (
        "everyday-carry",
        "Everyday Carry",
        "Weatherproof commuter packs, full-grain vegetable-tanned sleeves, and titanium vessels.",
    ),
    (
        "botanical-wellness",
        "Botanical & Wellness",
        "Small-batch hinoki soy candles, botanical apothecary care, and solid brass objects.",
    ),
    (
        "digital-editions",
        "Digital Editions",
        "Instant-delivery interior lighting lookbooks and modular workspace blueprints.",
    ),
];

const DEMO_PRODUCTS: &[DemoProductSpec] = &[
    DemoProductSpec {
        handle: "kova-studio-wireless-headphones",
        title: "KOVA Studio Wireless Headphones",
        subtitle: "45-hour ANC acoustic monitoring with milled aluminum earcups",
        category_handle: "workspace-audio",
        tax_class: "standard",
        media_url: "/assets/demo/prod-headphones.webp",
        media_alt: "KOVA Studio Wireless Headphones in matte obsidian",
        description_html: "<p>Engineered around custom 42mm beryllium-coated drivers for neutral studio reference sound and effortless all-day comfort.</p><p>Includes USB-C lossless audio cable, braided 3.5mm studio cord, and molded travel case.</p>",
        variants: &[
            DemoVariantSpec { sku: "KOVA-HP-OBS", title: "Obsidian Black", price_minor: 24900, compare_at_minor: Some(29900), requires_shipping: true, track_inventory: true, on_hand: 34, weight_grams: 310 },
            DemoVariantSpec { sku: "KOVA-HP-SND", title: "Warm Sand", price_minor: 24900, compare_at_minor: Some(29900), requires_shipping: true, track_inventory: true, on_hand: 18, weight_grams: 310 },
        ],
    },
    DemoProductSpec {
        handle: "aether-anodized-desk-lamp",
        title: "Aether Anodized Desk Lamp",
        subtitle: "Stepless 2700K–5000K architectural task lighting",
        category_handle: "workspace-audio",
        tax_class: "standard",
        media_url: "/assets/demo/prod-lamp.webp",
        media_alt: "Aether Anodized Aluminum Desk Lamp",
        description_html: "<p>Precision-machined from recycled 6061 aluminum with a weighted steel base and flicker-free CRI 97+ optical diffuser.</p>",
        variants: &[
            DemoVariantSpec { sku: "KOVA-LMP-CHR", title: "Matte Charcoal", price_minor: 16500, compare_at_minor: None, requires_shipping: true, track_inventory: true, on_hand: 22, weight_grams: 1450 },
            DemoVariantSpec { sku: "KOVA-LMP-SLV", title: "Brushed Silver", price_minor: 17500, compare_at_minor: None, requires_shipping: true, track_inventory: true, on_hand: 14, weight_grams: 1450 },
        ],
    },
    DemoProductSpec {
        handle: "tactile-75-mechanical-keyboard",
        title: "Tactile 75 Mechanical Keyboard",
        subtitle: "Gasket-mounted CNC aluminum chassis with hot-swap switches",
        category_handle: "workspace-audio",
        tax_class: "standard",
        media_url: "/assets/demo/prod-keyboard.webp",
        media_alt: "Tactile 75 Wireless Mechanical Keyboard",
        description_html: "<p>Compact 75% acoustic layout featuring multi-host Bluetooth 5.3, double-shot PBT monochrome keycaps, and QMK/VIA programmability.</p>",
        variants: &[
            DemoVariantSpec { sku: "KOVA-KB-TAC", title: "Quiet Tactile Switch", price_minor: 18900, compare_at_minor: Some(21500), requires_shipping: true, track_inventory: true, on_hand: 3, weight_grams: 1280 },
            DemoVariantSpec { sku: "KOVA-KB-LIN", title: "Linear Cloud Switch", price_minor: 18900, compare_at_minor: Some(21500), requires_shipping: true, track_inventory: true, on_hand: 16, weight_grams: 1280 },
        ],
    },
    DemoProductSpec {
        handle: "kyoto-pour-over-carafe-set",
        title: "Kyoto Pour-Over Carafe Set",
        subtitle: "Kiln-fired ceramic dripper & 600ml server with walnut collar",
        category_handle: "ceramics-living",
        tax_class: "standard",
        media_url: "/assets/demo/prod-carafe.webp",
        media_alt: "Kyoto Ceramic Pour-Over Coffee Carafe",
        description_html: "<p>Wheel-thrown stoneware designed for balanced thermal retention during bloom and extraction. Removable oiled American walnut collar.</p>",
        variants: &[
            DemoVariantSpec { sku: "KOVA-CRF-600", title: "600ml Set (Ash Glaze)", price_minor: 8800, compare_at_minor: None, requires_shipping: true, track_inventory: true, on_hand: 28, weight_grams: 740 },
        ],
    },
    DemoProductSpec {
        handle: "kiln-stoneware-mug-duo",
        title: "Kiln Stoneware Mug Duo",
        subtitle: "Set of 2 hand-glazed 320ml morning mugs",
        category_handle: "ceramics-living",
        tax_class: "standard",
        media_url: "/assets/demo/prod-mugs.webp",
        media_alt: "Kiln Stoneware Mug Duo in Ash White and Moss Green",
        description_html: "<p>Fired at 1,280°C with raw speckled clay foot rings and satin food-safe mineral glaze. Dishwasher and microwave safe.</p>",
        variants: &[
            DemoVariantSpec { sku: "KOVA-MUG-DUO", title: "Ash White & Moss Duo", price_minor: 5400, compare_at_minor: Some(6200), requires_shipping: true, track_inventory: true, on_hand: 45, weight_grams: 680 },
        ],
    },
    DemoProductSpec {
        handle: "belgian-linen-table-runner",
        title: "Woven Belgian Linen Table Runner",
        subtitle: "Heavyweight 260gsm washed European flax linen",
        category_handle: "ceramics-living",
        tax_class: "standard",
        media_url: "/assets/demo/prod-linen.webp",
        media_alt: "Natural oatmeal Belgian linen table runner",
        description_html: "<p>Stone-washed for an effortless architectural drape that softens naturally with every wash. Mitered 3cm tailored hems.</p>",
        variants: &[
            DemoVariantSpec { sku: "KOVA-LIN-220", title: "220cm (6–8 Seat Table)", price_minor: 7200, compare_at_minor: None, requires_shipping: true, track_inventory: true, on_hand: 19, weight_grams: 420 },
            DemoVariantSpec { sku: "KOVA-LIN-280", title: "280cm (8–10 Seat Table)", price_minor: 8600, compare_at_minor: None, requires_shipping: true, track_inventory: true, on_hand: 12, weight_grams: 540 },
        ],
    },
    DemoProductSpec {
        handle: "nomad-commuter-pack-22l",
        title: "Nomad Weatherproof Commuter Pack 22L",
        subtitle: "Recycled ripstop shell with suspended 16-inch laptop vault",
        category_handle: "everyday-carry",
        tax_class: "standard",
        media_url: "/assets/demo/prod-pack.webp",
        media_alt: "Nomad 22L Weatherproof Commuter Backpack in Slate",
        description_html: "<p>Built for rain-or-shine daily commutes with AquaGuard zippers, magnetic sternum strap, and quick-access top tech organizer.</p>",
        variants: &[
            DemoVariantSpec { sku: "KOVA-PCK-SLT", title: "Slate Charcoal", price_minor: 17800, compare_at_minor: Some(19800), requires_shipping: true, track_inventory: true, on_hand: 26, weight_grams: 980 },
            DemoVariantSpec { sku: "KOVA-PCK-OLV", title: "Field Olive", price_minor: 17800, compare_at_minor: Some(19800), requires_shipping: true, track_inventory: true, on_hand: 4, weight_grams: 980 },
        ],
    },
    DemoProductSpec {
        handle: "full-grain-leather-laptop-sleeve",
        title: "Full-Grain Leather Laptop Sleeve",
        subtitle: "Vegetable-tanned Italian hide with merino wool felt lining",
        category_handle: "everyday-carry",
        tax_class: "standard",
        media_url: "/assets/demo/prod-sleeve.webp",
        media_alt: "Cognac Full-Grain Leather Laptop Sleeve",
        description_html: "<p>Develops a rich amber patina over years of studio travel. Concealed magnetic brass closure keeps devices scratch-free.</p>",
        variants: &[
            DemoVariantSpec { sku: "KOVA-SLV-14", title: "14-inch Cognac", price_minor: 11200, compare_at_minor: None, requires_shipping: true, track_inventory: true, on_hand: 15, weight_grams: 340 },
            DemoVariantSpec { sku: "KOVA-SLV-16", title: "16-inch Cognac (Restocking)", price_minor: 12400, compare_at_minor: None, requires_shipping: true, track_inventory: true, on_hand: 0, weight_grams: 390 },
        ],
    },
    DemoProductSpec {
        handle: "titanium-thermal-tumbler-450",
        title: "Thermal Titanium Travel Tumbler 450ml",
        subtitle: "Ultralight double-wall Grade 1 titanium with leakproof lid",
        category_handle: "everyday-carry",
        tax_class: "standard",
        media_url: "/assets/demo/prod-tumbler.webp",
        media_alt: "Brushed Titanium Thermal Travel Tumbler",
        description_html: "<p>Zero metallic aftertaste for specialty pour-over coffee or cold brew. Keeps beverages hot for 8 hours or chilled for 16 hours.</p>",
        variants: &[
            DemoVariantSpec { sku: "KOVA-TMB-450", title: "Brushed Raw Titanium", price_minor: 6400, compare_at_minor: None, requires_shipping: true, track_inventory: true, on_hand: 42, weight_grams: 210 },
        ],
    },
    DemoProductSpec {
        handle: "hinoki-cedarwood-soy-candle",
        title: "Hinoki & Cedarwood Soy Candle 240g",
        subtitle: "55-hour clean burn in reusable matte ceramic vessel",
        category_handle: "botanical-wellness",
        tax_class: "standard",
        media_url: "/assets/demo/prod-candle.webp",
        media_alt: "Hinoki and Cedarwood Ceramic Soy Candle",
        description_html: "<p>Hand-poured botanical soy and coconut wax scented with Japanese hinoki cypress, Atlas cedar, and crushed vetiver root.</p>",
        variants: &[
            DemoVariantSpec { sku: "KOVA-CND-240", title: "240g Ceramic Vessel", price_minor: 4200, compare_at_minor: None, requires_shipping: true, track_inventory: true, on_hand: 54, weight_grams: 510 },
        ],
    },
    DemoProductSpec {
        handle: "botanical-hand-body-wash",
        title: "Botanical Hand & Body Wash 500ml",
        subtitle: "Cold-pressed bergamot, rosemary leaf, and oat amino cleansers",
        category_handle: "botanical-wellness",
        tax_class: "standard",
        media_url: "/assets/demo/prod-wash.webp",
        media_alt: "Amber Glass Apothecary Botanical Hand Wash",
        description_html: "<p>Sulfate-free daily cleanser bottled in UV-protective refillable amber glass with matte black apothecary pump.</p>",
        variants: &[
            DemoVariantSpec { sku: "KOVA-WSH-500", title: "500ml Amber Glass", price_minor: 3800, compare_at_minor: None, requires_shipping: true, track_inventory: true, on_hand: 39, weight_grams: 640 },
        ],
    },
    DemoProductSpec {
        handle: "solid-brass-incense-holder",
        title: "Solid Brass Incense Holder",
        subtitle: "Lathe-turned unlacquered brass ash dish & sphere mount",
        category_handle: "botanical-wellness",
        tax_class: "standard",
        media_url: "/assets/demo/prod-incense.webp",
        media_alt: "Solid Brushed Brass Incense Dish",
        description_html: "<p>Weighted dish catches 100% of falling ash cleanly while aging into a warm satin heirloom tone.</p>",
        variants: &[
            DemoVariantSpec { sku: "KOVA-INC-BRS", title: "Raw Brushed Brass", price_minor: 4800, compare_at_minor: None, requires_shipping: true, track_inventory: true, on_hand: 24, weight_grams: 320 },
        ],
    },
    DemoProductSpec {
        handle: "interior-lighting-lookbook-digital",
        title: "Interior Lighting Lookbook (Digital PDF)",
        subtitle: "140-page architectural daylight & warm fixture reference guide",
        category_handle: "digital-editions",
        tax_class: "zero",
        media_url: "/assets/demo/prod-digital-lighting.webp",
        media_alt: "Minimalist Interior Lighting Lookbook Digital Edition",
        description_html: "<p>Instant digital download featuring 36 residential lighting schematics, Kelvin pairing charts, and CAD fixture dimensions. No physical shipping required.</p>",
        variants: &[
            DemoVariantSpec { sku: "KOVA-DIG-LGT", title: "Instant PDF + CAD Pack", price_minor: 2400, compare_at_minor: Some(3200), requires_shipping: false, track_inventory: false, on_hand: 0, weight_grams: 0 },
        ],
    },
    DemoProductSpec {
        handle: "workspace-setup-blueprint-digital",
        title: "Minimalist Workspace Blueprint (Digital)",
        subtitle: "Ergonomic desk geometry, acoustic treatment & cable templates",
        category_handle: "digital-editions",
        tax_class: "zero",
        media_url: "/assets/demo/prod-digital-desk.webp",
        media_alt: "Workspace Productivity Blueprint Digital Guide",
        description_html: "<p>Instant digital edition covering acoustic desk layouts, dual-monitor ergonomics, and printable cable-routing templates.</p>",
        variants: &[
            DemoVariantSpec { sku: "KOVA-DIG-DSK", title: "Digital Guide + Notion Kit", price_minor: 1900, compare_at_minor: None, requires_shipping: false, track_inventory: false, on_hand: 0, weight_grams: 0 },
        ],
    },
];

pub async fn seed_demo_store(
    pool: &PgPool,
    scope: StoreScopeGuard,
    actor_user_id: Option<UserId>,
    request_id: RequestId,
    options: &SeedDemoOptions,
) -> Result<SeedDemoReport, DomainError> {
    let chosen_preset = normalize_theme_preset(&options.theme_preset)?;
    let store_uuid = scope.store_id().as_uuid();

    // Check idempotency marker before seeding
    let existing_products: (i64,) =
        sqlx::query_as("SELECT COUNT(*)::bigint FROM products WHERE store_id = $1 AND handle = 'kova-studio-wireless-headphones'")
            .bind(store_uuid)
            .fetch_one(pool)
            .await?;
    let idempotent_replay = existing_products.0 > 0;

    // 1. Ensure store is active and retrieve default currency & primary sales channel
    let (store_currency,): (String,) = sqlx::query_as(
        "UPDATE stores SET status = 'active', updated_at = now() WHERE id = $1 RETURNING trim(default_currency)::text",
    )
    .bind(store_uuid)
    .fetch_one(pool)
    .await?;

    let channel_id: Uuid = match sqlx::query_as::<_, (Uuid,)>(
        "SELECT id FROM sales_channels WHERE store_id = $1 ORDER BY created_at ASC LIMIT 1",
    )
    .bind(store_uuid)
    .fetch_optional(pool)
    .await?
    {
        Some((id,)) => id,
        None => {
            let new_ch = Uuid::new_v4();
            sqlx::query(
                "INSERT INTO sales_channels (id, store_id, code, name, channel_type, active) VALUES ($1, $2, 'online_store', 'Online Store', 'web', true)",
            )
            .bind(new_ch)
            .bind(store_uuid)
            .execute(pool)
            .await?;
            new_ch
        }
    };

    // 2. Register all 4 built-in theme presets & publish the chosen one live
    let preset_payloads = [
        ("dawn", PRESET_DAWN_JSON),
        ("atelier", PRESET_ATELIER_JSON),
        ("pulse", PRESET_PULSE_JSON),
        ("botanica", PRESET_BOTANICA_JSON),
    ];
    let mut chosen_theme_instance_id: Option<Uuid> = None;
    let mut themes_registered = 0usize;

    for (preset_key, raw_json) in preset_payloads {
        let env: PresetFileEnvelope =
            serde_json::from_str(raw_json).map_err(|e| DomainError::Validation {
                code: "DEMO_THEME_PRESET_INVALID",
                message: format!("Failed to parse embedded theme preset '{preset_key}': {e}"),
            })?;
        let assignment = PgThemeRepository::upsert_store_theme_draft(
            pool,
            scope,
            actor_user_id,
            request_id,
            &UpsertThemeDraftInput {
                channel_id: None,
                theme_id: env.theme_id,
                name: env.name,
                theme_version: env.theme_version,
                compatibility_version: env.compatibility_version,
                locale: env.locale,
                config: env.config,
                private_metadata: None,
            },
        )
        .await?;
        themes_registered += 1;
        if preset_key == chosen_preset {
            chosen_theme_instance_id = Some(assignment.id);
        }
    }

    if let Some(theme_uuid) = chosen_theme_instance_id {
        let _ =
            PgThemeRepository::publish_theme(pool, scope, theme_uuid, actor_user_id, request_id)
                .await?;
    }

    // Publish default Online Store 2.0 Home Page sections layout
    let layout_actor = actor_user_id.unwrap_or_else(|| UserId::from_uuid(Uuid::nil()));
    if actor_user_id.is_some() {
        let home_sections = serde_json::json!([
            { "id": "sec-hero", "type": "hero", "label": "Hero Banner", "enabled": true },
            { "id": "sec-categories", "type": "category_grid", "label": "Featured Collections", "enabled": true },
            { "id": "sec-featured", "type": "featured_products", "label": "Featured Products Grid", "enabled": true },
            { "id": "sec-editorial", "type": "editorial_banner", "label": "Editorial Story Banner", "enabled": true },
            { "id": "sec-trust", "type": "rich_text", "label": "Brand Values & Guarantees", "enabled": true }
        ]);
        let _ = PgThemeLayoutRepository::save_draft_layout(
            pool,
            scope,
            layout_actor,
            request_id,
            "home",
            &home_sections,
        )
        .await;
        let _ =
            PgThemeLayoutRepository::publish_layout(pool, scope, layout_actor, request_id, "home")
                .await;
    }

    // 3. Seed default warehouse, price list, shipping rates & tax rules in a single transaction
    let mut tx = pool.begin().await?;

    // Warehouse location
    let location_id: Uuid = match sqlx::query_as::<_, (Uuid,)>(
        "SELECT id FROM inventory_locations WHERE store_id = $1 AND code = 'wh-main'",
    )
    .bind(store_uuid)
    .fetch_optional(&mut *tx)
    .await?
    {
        Some((id,)) => id,
        None => {
            let id = Uuid::new_v4();
            sqlx::query(
                r#"
                INSERT INTO inventory_locations (id, store_id, code, name, country_code, region_code, postal_code, priority, active)
                VALUES ($1, $2, 'wh-main', 'KOVA Flagship Fulfillment Hub', 'US', 'CA', '94107', 10, true)
                "#,
            )
            .bind(id)
            .bind(store_uuid)
            .execute(&mut *tx)
            .await?;
            id
        }
    };

    // Default price list
    let price_list_id: Uuid = match sqlx::query_as::<_, (Uuid,)>(
        "SELECT id FROM price_lists WHERE store_id = $1 AND is_default = true LIMIT 1",
    )
    .bind(store_uuid)
    .fetch_optional(&mut *tx)
    .await?
    {
        Some((id,)) => id,
        None => {
            let id = Uuid::new_v4();
            sqlx::query_as::<_, (Uuid,)>(
                r#"
                INSERT INTO price_lists (id, store_id, channel_id, code, name, is_default, active)
                VALUES ($1, $2, $3, 'default-retail', 'Default Retail Pricing', true, true)
                ON CONFLICT (store_id, code) DO UPDATE SET is_default = true
                RETURNING id
                "#,
            )
            .bind(id)
            .bind(store_uuid)
            .bind(channel_id)
            .fetch_one(&mut *tx)
            .await?
            .0
        }
    };

    // Shipping zone, methods & rates (idempotent — covers major destinations + Rest of World fallback)
    let has_shipping: (i64,) =
        sqlx::query_as("SELECT COUNT(*)::bigint FROM shipping_rates WHERE store_id = $1")
            .bind(store_uuid)
            .fetch_one(&mut *tx)
            .await?;
    if has_shipping.0 == 0 {
        let zone_id = Uuid::new_v4();
        sqlx::query(
            r#"
            INSERT INTO shipping_zones (id, store_id, name, country_codes, priority, is_fallback, active)
            VALUES (
                $1, $2, 'North America, Europe & APAC Demo Zone',
                ARRAY['US','CA','VN','SG','GB','AU','NZ','JP','KR','HK','TW','TH','MY','ID','PH','DE','FR','IT','ES','NL','SE','CH','IN','AE','BR','MX']::char(2)[],
                10, false, true
            )
            "#,
        )
        .bind(zone_id)
        .bind(store_uuid)
        .execute(&mut *tx)
        .await?;

        let std_method = Uuid::new_v4();
        sqlx::query(
            r#"
            INSERT INTO shipping_methods (id, store_id, zone_id, code, name, carrier_code, estimated_days_min, estimated_days_max, tax_class, active)
            VALUES ($1, $2, $3, 'demo-standard', 'Standard Tracked Courier', 'kova_post', 3, 5, 'standard', true)
            ON CONFLICT (store_id, code) DO NOTHING
            "#,
        )
        .bind(std_method)
        .bind(store_uuid)
        .bind(zone_id)
        .execute(&mut *tx)
        .await?;

        sqlx::query(
            r#"
            INSERT INTO shipping_rates (id, store_id, method_id, currency, rate_type, min_subtotal_minor, amount_minor)
            VALUES ($1, $2, $3, $4, 'flat', 0, 900)
            "#,
        )
        .bind(Uuid::new_v4())
        .bind(store_uuid)
        .bind(std_method)
        .bind(&store_currency)
        .execute(&mut *tx)
        .await?;

        let exp_method = Uuid::new_v4();
        sqlx::query(
            r#"
            INSERT INTO shipping_methods (id, store_id, zone_id, code, name, carrier_code, estimated_days_min, estimated_days_max, tax_class, active)
            VALUES ($1, $2, $3, 'demo-express', 'Express Air (1–2 Days)', 'dhl_express', 1, 2, 'standard', true)
            ON CONFLICT (store_id, code) DO NOTHING
            "#,
        )
        .bind(exp_method)
        .bind(store_uuid)
        .bind(zone_id)
        .execute(&mut *tx)
        .await?;

        sqlx::query(
            r#"
            INSERT INTO shipping_rates (id, store_id, method_id, currency, rate_type, min_subtotal_minor, amount_minor)
            VALUES ($1, $2, $3, $4, 'flat', 0, 2200)
            "#,
        )
        .bind(Uuid::new_v4())
        .bind(store_uuid)
        .bind(exp_method)
        .bind(&store_currency)
        .execute(&mut *tx)
        .await?;
    }

    // Ensure Rest-of-World fallback shipping zone exists so any supported destination can check out
    let has_fallback_zone: (i64,) = sqlx::query_as(
        "SELECT COUNT(*)::bigint FROM shipping_zones WHERE store_id = $1 AND is_fallback = true AND active = true",
    )
    .bind(store_uuid)
    .fetch_one(&mut *tx)
    .await?;
    if has_fallback_zone.0 == 0 {
        let row_zone_id = Uuid::new_v4();
        sqlx::query(
            r#"
            INSERT INTO shipping_zones (id, store_id, name, country_codes, priority, is_fallback, active)
            VALUES ($1, $2, 'Rest of World International', ARRAY[]::char(2)[], 100, true, true)
            "#,
        )
        .bind(row_zone_id)
        .bind(store_uuid)
        .execute(&mut *tx)
        .await?;

        let intl_method = Uuid::new_v4();
        let inserted_method = sqlx::query_as::<_, (Uuid,)>(
            r#"
            INSERT INTO shipping_methods (id, store_id, zone_id, code, name, carrier_code, estimated_days_min, estimated_days_max, tax_class, active)
            VALUES ($1, $2, $3, 'demo-intl-standard', 'International Tracked Courier', 'dhl_global', 5, 10, 'standard', true)
            ON CONFLICT (store_id, code) DO UPDATE SET zone_id = EXCLUDED.zone_id, active = true
            RETURNING id
            "#,
        )
        .bind(intl_method)
        .bind(store_uuid)
        .bind(row_zone_id)
        .fetch_one(&mut *tx)
        .await?
        .0;

        let has_intl_rate: (i64,) = sqlx::query_as(
            "SELECT COUNT(*)::bigint FROM shipping_rates WHERE store_id = $1 AND method_id = $2",
        )
        .bind(store_uuid)
        .bind(inserted_method)
        .fetch_one(&mut *tx)
        .await?;
        if has_intl_rate.0 == 0 {
            sqlx::query(
                r#"
                INSERT INTO shipping_rates (id, store_id, method_id, currency, rate_type, min_subtotal_minor, amount_minor)
                VALUES ($1, $2, $3, $4, 'flat', 0, 1800)
                "#,
            )
            .bind(Uuid::new_v4())
            .bind(store_uuid)
            .bind(inserted_method)
            .bind(&store_currency)
            .execute(&mut *tx)
            .await?;
        }
    }

    // Tax zone & rule (idempotent)
    let has_tax: (i64,) = sqlx::query_as(
        "SELECT COUNT(*)::bigint FROM tax_rules WHERE store_id = $1 AND active = true",
    )
    .bind(store_uuid)
    .fetch_one(&mut *tx)
    .await?;
    if has_tax.0 == 0 {
        let tz_id = Uuid::new_v4();
        sqlx::query(
            "INSERT INTO tax_zones (id, store_id, name, country_code, tax_regime, active) VALUES ($1, $2, 'United States Standard', 'US', 'sales_tax', true)",
        )
        .bind(tz_id)
        .bind(store_uuid)
        .execute(&mut *tx)
        .await?;

        sqlx::query(
            "INSERT INTO tax_rules (id, store_id, tax_zone_id, name, tax_class, rate_bps, priority, compound, active) VALUES ($1, $2, $3, 'Standard Retail Tax (8.25%)', 'standard', 825, 10, false, true)",
        )
        .bind(Uuid::new_v4())
        .bind(store_uuid)
        .bind(tz_id)
        .execute(&mut *tx)
        .await?;
    }

    // 4. Seed 5 Categories
    let mut category_ids = std::collections::HashMap::<&str, Uuid>::new();
    for (pos, (handle, name, desc)) in DEMO_CATEGORIES.iter().enumerate() {
        let cat_id: Uuid = match sqlx::query_as::<_, (Uuid,)>(
            "SELECT id FROM categories WHERE store_id = $1 AND handle = $2",
        )
        .bind(store_uuid)
        .bind(*handle)
        .fetch_optional(&mut *tx)
        .await?
        {
            Some((id,)) => id,
            None => {
                let id = Uuid::new_v4();
                sqlx::query(
                    "INSERT INTO categories (id, store_id, handle, name, description, position, active) VALUES ($1, $2, $3, $4, $5, $6, true)",
                )
                .bind(id)
                .bind(store_uuid)
                .bind(*handle)
                .bind(*name)
                .bind(*desc)
                .bind(pos as i32)
                .execute(&mut *tx)
                .await?;
                id
            }
        };
        category_ids.insert(*handle, cat_id);
    }

    // 5. Seed 14 Products + Variants + Prices + Inventory + Media
    let mut products_seeded = 0usize;
    let mut variants_seeded = 0usize;
    let mut variant_lookup = Vec::<(Uuid, &'static str, &'static str, i64, bool)>::new();

    for prod in DEMO_PRODUCTS {
        let product_id: Uuid = match sqlx::query_as::<_, (Uuid,)>(
            "SELECT id FROM products WHERE store_id = $1 AND handle = $2",
        )
        .bind(store_uuid)
        .bind(prod.handle)
        .fetch_optional(&mut *tx)
        .await?
        {
            Some((id,)) => id,
            None => {
                let id = Uuid::new_v4();
                sqlx::query(
                    r#"
                    INSERT INTO products (
                        id, store_id, handle, title, subtitle, description_html, status, tax_class,
                        seo_title, seo_description, published_at
                    ) VALUES ($1, $2, $3, $4, $5, $6, 'active', $7, $8, $9, now())
                    "#,
                )
                .bind(id)
                .bind(store_uuid)
                .bind(prod.handle)
                .bind(prod.title)
                .bind(prod.subtitle)
                .bind(prod.description_html)
                .bind(prod.tax_class)
                .bind(prod.title)
                .bind(prod.subtitle)
                .execute(&mut *tx)
                .await?;
                id
            }
        };
        products_seeded += 1;

        if let Some(&cat_id) = category_ids.get(prod.category_handle) {
            sqlx::query(
                "INSERT INTO product_categories (store_id, product_id, category_id, position) VALUES ($1, $2, $3, 0) ON CONFLICT DO NOTHING",
            )
            .bind(store_uuid)
            .bind(product_id)
            .bind(cat_id)
            .execute(&mut *tx)
            .await?;
        }

        // Media (idempotent by storage_key)
        let has_media: (i64,) = sqlx::query_as(
            "SELECT COUNT(*)::bigint FROM product_media WHERE store_id = $1 AND product_id = $2",
        )
        .bind(store_uuid)
        .bind(product_id)
        .fetch_one(&mut *tx)
        .await?;
        if has_media.0 == 0 {
            sqlx::query(
                r#"
                INSERT INTO product_media (
                    id, store_id, product_id, storage_key, public_url, mime_type,
                    byte_size, width_px, height_px, alt_text, position, sha256_hex
                ) VALUES ($1, $2, $3, $4, $5, 'image/webp', 48000, 900, 1125, $6, 0, md5($5) || md5($4))
                "#,
            )
            .bind(Uuid::new_v4())
            .bind(store_uuid)
            .bind(product_id)
            .bind(format!("demo/{}", prod.handle))
            .bind(prod.media_url)
            .bind(prod.media_alt)
            .execute(&mut *tx)
            .await?;
        }

        for (v_pos, v) in prod.variants.iter().enumerate() {
            let variant_id: Uuid = match sqlx::query_as::<_, (Uuid,)>(
                "SELECT id FROM product_variants WHERE store_id = $1 AND sku = $2",
            )
            .bind(store_uuid)
            .bind(v.sku)
            .fetch_optional(&mut *tx)
            .await?
            {
                Some((id,)) => id,
                None => {
                    let id = Uuid::new_v4();
                    sqlx::query(
                        r#"
                        INSERT INTO product_variants (
                            id, store_id, product_id, sku, title, requires_shipping,
                            track_inventory, allow_backorder, weight_grams, position, active
                        ) VALUES ($1, $2, $3, $4, $5, $6, $7, false, $8, $9, true)
                        "#,
                    )
                    .bind(id)
                    .bind(store_uuid)
                    .bind(product_id)
                    .bind(v.sku)
                    .bind(v.title)
                    .bind(v.requires_shipping)
                    .bind(v.track_inventory)
                    .bind(v.weight_grams)
                    .bind(v_pos as i32)
                    .execute(&mut *tx)
                    .await?;
                    id
                }
            };
            variants_seeded += 1;
            variant_lookup.push((
                variant_id,
                v.sku,
                prod.title,
                v.price_minor,
                v.requires_shipping,
            ));

            // Price row
            sqlx::query(
                r#"
                INSERT INTO prices (id, store_id, price_list_id, variant_id, currency, amount_minor, compare_at_amount_minor, min_quantity)
                VALUES ($1, $2, $3, $4, $5, $6, $7, 1)
                ON CONFLICT (store_id, price_list_id, variant_id, currency, min_quantity) DO NOTHING
                "#,
            )
            .bind(Uuid::new_v4())
            .bind(store_uuid)
            .bind(price_list_id)
            .bind(variant_id)
            .bind(&store_currency)
            .bind(v.price_minor)
            .bind(v.compare_at_minor)
            .execute(&mut *tx)
            .await?;

            // Inventory item & balance
            let item_id: Uuid = match sqlx::query_as::<_, (Uuid,)>(
                "SELECT id FROM inventory_items WHERE store_id = $1 AND variant_id = $2",
            )
            .bind(store_uuid)
            .bind(variant_id)
            .fetch_optional(&mut *tx)
            .await?
            {
                Some((id,)) => id,
                None => {
                    let id = Uuid::new_v4();
                    sqlx::query(
                        "INSERT INTO inventory_items (id, store_id, variant_id, sku_snapshot, tracked) VALUES ($1, $2, $3, $4, $5)",
                    )
                    .bind(id)
                    .bind(store_uuid)
                    .bind(variant_id)
                    .bind(v.sku)
                    .bind(v.track_inventory)
                    .execute(&mut *tx)
                    .await?;
                    id
                }
            };

            if v.track_inventory {
                sqlx::query(
                    r#"
                    INSERT INTO inventory_balances (id, store_id, item_id, variant_id, location_id, on_hand, reserved, allocated, allow_backorder, low_stock_threshold)
                    VALUES ($1, $2, $3, $4, $5, $6, 0, 0, false, 5)
                    ON CONFLICT (store_id, variant_id, location_id) DO NOTHING
                    "#,
                )
                .bind(Uuid::new_v4())
                .bind(store_uuid)
                .bind(item_id)
                .bind(variant_id)
                .bind(location_id)
                .bind(v.on_hand)
                .execute(&mut *tx)
                .await?;
            }
        }
    }

    // 6. Seed 3 Active Promotions & Coupon Codes (WELCOME15, KOVA20, FREESHIP)
    let promo_specs = [
        (
            "WELCOME15",
            "Welcome 15% Off First Order",
            "percentage_bps",
            1500_i64,
            None::<&str>,
            0_i64,
        ),
        (
            "KOVA20",
            "Save $20 on Orders Over $150",
            "fixed_amount_minor",
            2000_i64,
            Some(store_currency.as_str()),
            15000_i64,
        ),
        (
            "FREESHIP",
            "Complimentary Standard Shipping",
            "free_shipping",
            0_i64,
            None::<&str>,
            5000_i64,
        ),
    ];
    let mut promotions_seeded = 0usize;
    for (code, name, dtype, dval, curr, min_sub) in promo_specs {
        let exists: (i64,) = sqlx::query_as(
            "SELECT COUNT(*)::bigint FROM coupon_codes WHERE store_id = $1 AND code = $2",
        )
        .bind(store_uuid)
        .bind(code)
        .fetch_one(&mut *tx)
        .await?;
        if exists.0 == 0 {
            let pid = Uuid::new_v4();
            sqlx::query(
                r#"
                INSERT INTO promotions (id, store_id, name, description, discount_type, discount_value, currency, min_subtotal_minor, active)
                VALUES ($1, $2, $3, $4, $5, $6, $7, $8, true)
                "#,
            )
            .bind(pid)
            .bind(store_uuid)
            .bind(name)
            .bind(format!("Demo storefront promotion code {code}"))
            .bind(dtype)
            .bind(dval)
            .bind(curr)
            .bind(min_sub)
            .execute(&mut *tx)
            .await?;

            sqlx::query(
                "INSERT INTO coupon_codes (id, store_id, promotion_id, code, max_uses, max_uses_per_customer, active) VALUES ($1, $2, $3, $4, 500, 3, true)",
            )
            .bind(Uuid::new_v4())
            .bind(store_uuid)
            .bind(pid)
            .bind(code)
            .execute(&mut *tx)
            .await?;
        }
        promotions_seeded += 1;
    }

    // 7. Seed 10 Realistic Customers
    let demo_customers = [
        ("claire.nguyen@example.com", "Claire", "Nguyen", "en-US"),
        ("marcus.chen@example.com", "Marcus", "Chen", "en-US"),
        ("minh.tran@example.vn", "Minh", "Tran", "vi-VN"),
        ("sofia.lindqvist@example.com", "Sofia", "Lindqvist", "en-US"),
        ("kenji.sato@example.com", "Kenji", "Sato", "en-US"),
        ("elena.rossi@example.com", "Elena", "Rossi", "en-US"),
        ("david.park@example.com", "David", "Park", "en-US"),
        ("linh.pham@example.vn", "Linh", "Pham", "vi-VN"),
        ("hannah.wright@example.com", "Hannah", "Wright", "en-US"),
        ("oliver.brooks@example.com", "Oliver", "Brooks", "en-US"),
    ];
    let demo_customer_pw_hash = ferqora_identity::hash_password("KovaCustomer!2026").ok();
    let mut customer_ids = Vec::<(Uuid, &'static str)>::new();
    for (email, first, last, locale) in demo_customers {
        let should_set_pw = email == "claire.nguyen@example.com" || email == "minh.tran@example.vn";
        let cid: Uuid = match sqlx::query_as::<_, (Uuid,)>(
            "SELECT id FROM customers WHERE store_id = $1 AND email = $2",
        )
        .bind(store_uuid)
        .bind(email)
        .fetch_optional(&mut *tx)
        .await?
        {
            Some((id,)) => {
                if should_set_pw {
                    if let Some(ref pw_hash) = demo_customer_pw_hash {
                        sqlx::query(
                            "UPDATE customers SET password_hash = COALESCE(password_hash, $1) WHERE store_id = $2 AND id = $3",
                        )
                        .bind(pw_hash)
                        .bind(store_uuid)
                        .bind(id)
                        .execute(&mut *tx)
                        .await?;
                    }
                }
                id
            }
            None => {
                let id = Uuid::new_v4();
                sqlx::query(
                    "INSERT INTO customers (id, store_id, email, password_hash, first_name, last_name, locale, status) VALUES ($1, $2, $3, $4, $5, $6, $7, 'active')",
                )
                .bind(id)
                .bind(store_uuid)
                .bind(email)
                .bind(if should_set_pw { demo_customer_pw_hash.as_deref() } else { None })
                .bind(first)
                .bind(last)
                .bind(locale)
                .execute(&mut *tx)
                .await?;
                id
            }
        };
        if should_set_pw {
            let addr_count: (i64,) = sqlx::query_as(
                "SELECT COUNT(*) FROM customer_addresses WHERE store_id = $1 AND customer_id = $2",
            )
            .bind(store_uuid)
            .bind(cid)
            .fetch_one(&mut *tx)
            .await?;
            if addr_count.0 == 0 {
                let (line1, city, region, postal, cc, phone) = if email.ends_with(".vn") {
                    (
                        "72 Le Thanh Ton, Ben Nghe, District 1",
                        "Ho Chi Minh City",
                        "SG",
                        "700000",
                        "VN",
                        "+84901234567",
                    )
                } else {
                    (
                        "548 Market St, Suite 400",
                        "San Francisco",
                        "CA",
                        "94104",
                        "US",
                        "+14155550199",
                    )
                };
                sqlx::query(
                    r#"
                    INSERT INTO customer_addresses (
                        id, store_id, customer_id, label, recipient_name, line1, city,
                        region_code, postal_code, country_code, phone, is_default_shipping, is_default_billing
                    ) VALUES ($1, $2, $3, 'Primary', $4, $5, $6, $7, $8, $9, $10, true, true)
                    "#,
                )
                .bind(Uuid::new_v4())
                .bind(store_uuid)
                .bind(cid)
                .bind(format!("{first} {last}"))
                .bind(line1)
                .bind(city)
                .bind(region)
                .bind(postal)
                .bind(cc)
                .bind(phone)
                .execute(&mut *tx)
                .await?;
            }
        }
        customer_ids.push((cid, email));
    }

    // Seed default customer group, collection, and CMS pages (idempotent)
    let _ = sqlx::query(
        "INSERT INTO customer_groups (id, store_id, code, name) VALUES ($1, $2, 'vip-members', 'VIP Members') ON CONFLICT (store_id, code) DO NOTHING",
    )
    .bind(Uuid::new_v4())
    .bind(store_uuid)
    .execute(&mut *tx)
    .await;

    let _ = sqlx::query(
        "INSERT INTO product_collections (id, store_id, handle, title, description) VALUES ($1, $2, 'studio-essentials', 'Studio Essentials', 'Core workspace and everyday carry pieces.') ON CONFLICT (store_id, handle) DO NOTHING",
    )
    .bind(Uuid::new_v4())
    .bind(store_uuid)
    .execute(&mut *tx)
    .await;

    for (handle, title, html) in [
        ("about", "About Us", "<p>Independent commerce crafted with transparent server-authoritative pricing and verified global fulfillment.</p>"),
        ("shipping-policy", "Shipping Policy", "<p>Orders dispatch within 1 to 2 business days with live carrier tracking across supported markets.</p>"),
        ("returns-policy", "Returns & Refunds", "<p>Unopened items may be returned within 30 days through your customer account portal.</p>"),
    ] {
        let _ = sqlx::query(
            "INSERT INTO pages (id, store_id, handle, title, body_sanitized_html, status, published_at) VALUES ($1, $2, $3, $4, $5, 'published', now()) ON CONFLICT (store_id, handle) DO NOTHING",
        )
        .bind(Uuid::new_v4())
        .bind(store_uuid)
        .bind(handle)
        .bind(title)
        .bind(html)
        .execute(&mut *tx)
        .await;
    }

    // 8. Seed 20 Realistic Orders distributed across the last 28 days for rich Admin Overview charts
    let mut orders_seeded = 0usize;
    if options.include_orders && !variant_lookup.is_empty() {
        let order_blueprints: &[(i64, &str, &str, &str, usize, i32)] = &[
            (27, "completed", "paid", "fulfilled", 0, 1),
            (25, "completed", "paid", "fulfilled", 3, 2),
            (23, "completed", "paid", "fulfilled", 6, 1),
            (21, "completed", "paid", "fulfilled", 1, 1),
            (19, "completed", "paid", "fulfilled", 9, 2),
            (17, "completed", "paid", "fulfilled", 2, 1),
            (15, "completed", "partially_refunded", "fulfilled", 4, 2),
            (14, "completed", "paid", "fulfilled", 5, 1),
            (12, "completed", "paid", "fulfilled", 7, 1),
            (10, "completed", "paid", "fulfilled", 11, 1),
            (9, "completed", "paid", "fulfilled", 12, 2),
            (8, "completed", "paid", "fulfilled", 0, 1),
            (7, "cancelled", "refunded", "cancelled", 8, 1),
            (6, "confirmed", "paid", "partially_fulfilled", 1, 2),
            (5, "completed", "paid", "fulfilled", 10, 2),
            (4, "confirmed", "paid", "unfulfilled", 2, 1),
            (3, "confirmed", "paid", "unfulfilled", 6, 1),
            (2, "placed", "pending", "unfulfilled", 3, 1),
            (1, "confirmed", "paid", "unfulfilled", 0, 2),
            (0, "confirmed", "paid", "unfulfilled", 9, 1),
        ];

        let now = Utc::now();
        for (idx, (days_ago, o_status, p_status, f_status, v_idx, qty)) in
            order_blueprints.iter().enumerate()
        {
            let order_number = format!("FQ-DEMO-{:04}", 1001 + idx);
            let exists: (i64,) = sqlx::query_as(
                "SELECT COUNT(*)::bigint FROM orders WHERE store_id = $1 AND order_number = $2",
            )
            .bind(store_uuid)
            .bind(&order_number)
            .fetch_one(&mut *tx)
            .await?;
            if exists.0 > 0 {
                orders_seeded += 1;
                continue;
            }

            let (cust_id, cust_email) = customer_ids[idx % customer_ids.len()];
            let (var_id, sku, name, unit_minor, req_ship) =
                variant_lookup[*v_idx % variant_lookup.len()];
            let subtotal = unit_minor * i64::from(*qty);
            let discount = if idx % 4 == 0 {
                (subtotal * 15) / 100
            } else {
                0
            };
            let shipping = if req_ship && subtotal < 12000 { 900 } else { 0 };
            let tax = ((subtotal - discount) * 825) / 10000;
            let total = subtotal + tax + shipping - discount;
            let placed_at = now - Duration::days(*days_ago) - Duration::hours((idx as i64) % 10);
            let order_id = Uuid::new_v4();

            sqlx::query(
                r#"
                INSERT INTO orders (
                    id, store_id, channel_id, customer_id, customer_email, order_number,
                    currency, tax_inclusive, subtotal_minor, discount_minor, shipping_minor,
                    tax_minor, total_minor, order_status, payment_status, fulfillment_status,
                    return_status, placed_at, confirmed_at
                ) VALUES (
                    $1, $2, $3, $4, $5, $6,
                    $7, false, $8, $9, $10,
                    $11, $12, $13, $14, $15,
                    'none', $16, $16
                )
                "#,
            )
            .bind(order_id)
            .bind(store_uuid)
            .bind(channel_id)
            .bind(cust_id)
            .bind(cust_email)
            .bind(&order_number)
            .bind(&store_currency)
            .bind(subtotal)
            .bind(discount)
            .bind(shipping)
            .bind(tax)
            .bind(total)
            .bind(*o_status)
            .bind(*p_status)
            .bind(*f_status)
            .bind(placed_at)
            .execute(&mut *tx)
            .await?;

            sqlx::query(
                r#"
                INSERT INTO order_lines (
                    id, store_id, order_id, variant_id, sku_snapshot, name_snapshot,
                    requires_shipping, quantity, unit_amount_minor, subtotal_amount_minor,
                    discount_amount_minor, tax_rate_bps, tax_amount_minor, total_amount_minor
                ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 825, $12, $13)
                "#,
            )
            .bind(Uuid::new_v4())
            .bind(store_uuid)
            .bind(order_id)
            .bind(var_id)
            .bind(sku)
            .bind(name)
            .bind(req_ship)
            .bind(*qty)
            .bind(unit_minor)
            .bind(subtotal)
            .bind(discount)
            .bind(tax)
            .bind(subtotal - discount + tax)
            .execute(&mut *tx)
            .await?;

            orders_seeded += 1;
        }
    }

    // Ensure demo store enables both English (en-US) and Vietnamese (vi-VN) with language switcher active
    sqlx::query(
        r#"
        INSERT INTO store_localization_settings (
            store_id, default_locale, fallback_locale, enabled_locales,
            show_language_switcher, default_timezone, currency_display_mode
        ) VALUES (
            $1, 'en-US', 'en-US', ARRAY['en-US', 'vi-VN']::text[], true, 'UTC', 'symbol_and_code'
        )
        ON CONFLICT (store_id) DO UPDATE SET
            enabled_locales = CASE
                WHEN 'vi-VN' = ANY(store_localization_settings.enabled_locales)
                THEN store_localization_settings.enabled_locales
                ELSE array_append(store_localization_settings.enabled_locales, 'vi-VN')
            END,
            show_language_switcher = true,
            updated_at = now()
        "#,
    )
    .bind(store_uuid)
    .execute(&mut *tx)
    .await?;

    PgAuditRepository::record_in_tx(
        &mut tx,
        &NewAuditEvent {
            store_id: Some(scope.store_id()),
            actor_type: if actor_user_id.is_some() {
                AuditActorType::Staff
            } else {
                AuditActorType::System
            },
            actor_id: actor_user_id
                .map(|u| u.to_string())
                .unwrap_or_else(|| "ferqora_cli_seed_demo".to_string()),
            action: "store.demo_seeded".to_string(),
            target_type: "store".to_string(),
            target_id: store_uuid.to_string(),
            request_id,
            ip_hash: None,
            metadata: serde_json::json!({
                "theme_preset": chosen_preset,
                "products_seeded": products_seeded,
                "variants_seeded": variants_seeded,
                "orders_seeded": orders_seeded,
                "themes_registered": themes_registered,
                "idempotent_replay": idempotent_replay,
            }),
        },
    )
    .await?;

    tx.commit().await?;

    Ok(SeedDemoReport {
        store_id: scope.store_id(),
        active_theme_preset: chosen_preset.to_string(),
        categories_seeded: DEMO_CATEGORIES.len(),
        products_seeded,
        variants_seeded,
        customers_seeded: customer_ids.len(),
        orders_seeded,
        promotions_seeded,
        themes_registered,
        idempotent_replay,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use ferqora_content::{validate_theme_configuration, ThemeDefinition};

    #[test]
    fn all_four_embedded_theme_presets_pass_strict_content_validation() {
        let presets = [
            ("dawn", PRESET_DAWN_JSON),
            ("atelier", PRESET_ATELIER_JSON),
            ("pulse", PRESET_PULSE_JSON),
            ("botanica", PRESET_BOTANICA_JSON),
        ];

        for (key, raw) in presets {
            let env: PresetFileEnvelope = serde_json::from_str(raw)
                .unwrap_or_else(|e| panic!("Preset {key} JSON failed: {e}"));
            let def = ThemeDefinition {
                theme_id: env.theme_id.clone(),
                name: env.name.clone(),
                theme_version: env.theme_version.clone(),
                compatibility_version: env.compatibility_version.clone(),
            };
            let report = validate_theme_configuration(&def, &env.config)
                .unwrap_or_else(|e| panic!("Preset {key} failed validation: {e}"));
            assert!(
                report.normalized_etag.is_some(),
                "Preset {key} must compute deterministic ETag"
            );
        }
    }

    #[test]
    fn normalize_theme_preset_accepts_four_presets_and_rejects_unknown() {
        assert_eq!(normalize_theme_preset("").unwrap(), "dawn");
        assert_eq!(normalize_theme_preset("ferqora-dawn").unwrap(), "dawn");
        assert_eq!(normalize_theme_preset("atelier").unwrap(), "atelier");
        assert_eq!(normalize_theme_preset("PULSE").unwrap(), "pulse");
        assert_eq!(normalize_theme_preset("botanica").unwrap(), "botanica");
        assert!(normalize_theme_preset("unknown-theme").is_err());
    }
}
