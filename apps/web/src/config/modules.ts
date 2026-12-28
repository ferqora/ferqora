export type ModuleCategory = 'core' | 'finance' | 'operations' | 'extensibility' | 'vn_sea' | 'enterprise';

export interface DomainModuleSpec {
  readonly crate: string;
  readonly layer: 'L0' | 'L1' | 'L2' | 'L3' | 'L4' | 'App';
  readonly category: ModuleCategory;
  readonly title: { readonly en: string; readonly vi: string };
  readonly description: { readonly en: string; readonly vi: string };
  readonly guarantee: { readonly en: string; readonly vi: string };
}

/**
 * Real workspace crates directly mirroring `Cargo.toml` (`[workspace] members`).
 */
export const WORKSPACE_MODULES: readonly DomainModuleSpec[] = [
  {
    crate: 'ferqora-foundation',
    layer: 'L0',
    category: 'finance',
    title: { en: 'Foundation & Integer Money', vi: 'Nền tảng & Tiền tệ Số nguyên (i64)' },
    description: {
      en: 'Zero-float Money(i64) minor units, i128 pro-rata remainder distribution, ISO 4217 0/2/3-decimal metadata, and FQMF2 ChaCha20-Poly1305 AEAD envelope encryption.',
      vi: 'Tính toán tiền tệ hoàn toàn bằng số nguyên i64 minor units, phân bổ số dư i128, chuẩn ISO 4217 (0/2/3 số thập phân) và mã hóa AEAD FQMF2.',
    },
    guarantee: { en: '0 floating-point rounding drift', vi: '0 sai số dấu phẩy động' },
  },
  {
    crate: 'ferqora-catalog',
    layer: 'L1',
    category: 'core',
    title: { en: 'Catalog, Variants & Composite Bundles', vi: 'Danh mục, Biến thể & Combo Hợp nhất' },
    description: {
      en: 'Products, up to 3 option axes, unique per-store SKU/handle constraints, categories, custom attributes, direct media upload, and composite bundle components.',
      vi: 'Quản lý sản phẩm, tối đa 3 trục thuộc tính, SKU/handle duy nhất theo cửa hàng, danh mục, tải ảnh trực tiếp và sản phẩm combo.',
    },
    guarantee: { en: 'Composite (store_id, id) tenant FKs', vi: 'Cách ly đa cửa hàng ngay ở khóa ngoại DB' },
  },
  {
    crate: 'ferqora-pricing',
    layer: 'L1',
    category: 'finance',
    title: { en: 'Pricing, Price Lists & B2B Contracts', vi: 'Định giá, Bảng giá & Hợp đồng B2B' },
    description: {
      en: 'Multi-currency minor-unit pricing, customer-group price lists, tiered volume discounts, and tax-inclusive or tax-exclusive catalog price evaluation.',
      vi: 'Định giá đa tiền tệ theo minor units, bảng giá theo nhóm khách hàng/B2B, giá bậc thang và chế độ giá gồm/chưa gồm thuế.',
    },
    guarantee: { en: 'Deterministic server-side quote calculation', vi: 'Tính giá tập trung, tất định tại máy chủ' },
  },
  {
    crate: 'ferqora-inventory',
    layer: 'L1',
    category: 'operations',
    title: { en: 'Multi-Warehouse Inventory & Reservations', vi: 'Tồn kho Đa kho & Giữ chỗ Nguyên tử' },
    description: {
      en: 'Per-location on_hand, reserved, and allocated balances, append-only movement ledger, atomic bundle reservations, and intelligent fewest-split routing.',
      vi: 'Theo dõi on_hand/reserved/allocated từng kho, sổ cái biến động bất biến, giữ chỗ combo nguyên tử và định tuyến ít tách đơn nhất.',
    },
    guarantee: { en: '0 oversells under 50-way contention', vi: '0 oversell dưới kiểm thử đồng thời 50 luồng' },
  },
  {
    crate: 'ferqora-checkout',
    layer: 'L4',
    category: 'core',
    title: { en: 'Server-Authoritative Checkout', vi: 'Thanh toán Xác thực Máy chủ & Chống Trùng' },
    description: {
      en: 'SHA-256 quote_fingerprint stale detection (409 QUOTE_STALE), deterministic FOR UPDATE inventory locking, 15m TTL reservations, and strict Idempotency-Key commit.',
      vi: 'Kiểm tra dấu vân tay báo giá SHA-256 (409 QUOTE_STALE), khóa FOR UPDATE theo thứ tự cố định, giữ tồn kho 15 phút và Idempotency-Key.',
    },
    guarantee: { en: '259.91 ms p95 ACID commit on PG16', vi: '259.91 ms p95 giao dịch ACID trên PG16' },
  },
  {
    crate: 'ferqora-orders',
    layer: 'L3',
    category: 'operations',
    title: { en: 'Immutable Orders, Drafts, Edits & Exchanges', vi: 'Đơn hàng Bất biến, Đơn nháp, Chỉnh sửa & Đổi trả' },
    description: {
      en: 'Orthogonal order/payment/fulfillment/return state machines, immutable placed order_lines enforced by DB triggers, draft orders, order edits, and exchanges.',
      vi: '4 trục trạng thái độc lập, trigger DB bảo vệ dòng đơn hàng đã chốt, hỗ trợ đơn nháp chat/Zalo, chỉnh sửa đơn và đổi hàng.',
    },
    guarantee: { en: 'DB triggers block line tampering', vi: 'Trigger PostgreSQL chặn sửa dòng đơn đã chốt' },
  },
  {
    crate: 'ferqora-payment',
    layer: 'L2',
    category: 'vn_sea',
    title: { en: 'Global & VN/SEA Payment Adapters', vi: 'Cổng thanh toán Quốc tế & Việt Nam/ĐNA' },
    description: {
      en: 'Stripe PaymentIntents (3DS2/SCA, SAQ A), Manual/COD with reconciliation & risk scoring, VietQR + SEA QR (PayNow/PromptPay/QRIS/DuitNow), VNPay, MoMo, ZaloPay, and PayPal.',
      vi: 'Stripe PaymentIntents (3DS2/SCA), COD kèm đối soát & chấm điểm rủi ro, VietQR + SEA QR, VNPay, MoMo, ZaloPay và PayPal.',
    },
    guarantee: { en: 'DB refund ceiling prevents over-refund', vi: 'Trigger DB chặn hoàn tiền vượt mức thu' },
  },
  {
    crate: 'ferqora-shipping',
    layer: 'L2',
    category: 'vn_sea',
    title: { en: 'Shipping Zones, VN Carriers & K80/A6 Labels', vi: 'Vận chuyển, Nhà vận chuyển VN & Tem K80/A6' },
    description: {
      en: 'Flat, weight-tiered, subtotal-tiered, and free-shipping rules; live GHN, GHTK, and Viettel Post connectors with thermal K80/A5/A6 labels and auto-restock webhooks.',
      vi: 'Biểu phí theo vùng/trọng lượng/giá trị đơn; kết nối GHN, GHTK, Viettel Post, in tem nhiệt K80/A5/A6 và tự hoàn kho khi giao thất bại.',
    },
    guarantee: { en: 'HMAC-verified carrier webhook sync', vi: 'Đồng bộ webhook vận chuyển xác thực HMAC' },
  },
  {
    crate: 'ferqora-tax',
    layer: 'L2',
    category: 'enterprise',
    title: { en: 'Tax Engine & Statutory E-Invoicing', vi: 'Động cơ Thuế & Hóa đơn Điện tử' },
    description: {
      en: 'Zone & product-class deterministic tax rules, Stripe Tax adapter port, VN Decree 70/2025 XML (MISA, Viettel, VNPT) and EU Peppol UBL 2.1 invoice generation.',
      vi: 'Quy tắc thuế theo vùng/nhóm hàng, adapter Stripe Tax, xuất XML Hóa đơn điện tử Nghị định 70/2025 (MISA/Viettel/VNPT) & EU Peppol UBL 2.1.',
    },
    guarantee: { en: 'Frozen tax snapshot per placed order', vi: 'Đóng băng dòng thuế tại thời điểm đặt hàng' },
  },
  {
    crate: 'ferqora-promotion',
    layer: 'L2',
    category: 'finance',
    title: { en: 'Promotions, Coupons, Gift Cards & Store Credit', vi: 'Khuyến mãi, Mã giảm giá, Thẻ quà tặng & Tín dụng' },
    description: {
      en: 'Rule-based coupon engine with atomic redemption ceilings plus double-entry append-only gift card and customer store credit ledgers.',
      vi: 'Động cơ khuyến mãi có giới hạn lượt dùng nguyên tử kèm sổ cái ghi sổ kép bất biến cho thẻ quà tặng và điểm tín dụng cửa hàng.',
    },
    guarantee: { en: 'Zero race-condition double redemption', vi: 'Chống dùng trùng mã khi gửi đồng thời' },
  },
  {
    crate: 'ferqora-identity',
    layer: 'L1',
    category: 'enterprise',
    title: { en: 'Staff RBAC, TOTP MFA, OIDC/SAML SSO & SCIM', vi: 'Phân quyền RBAC, MFA TOTP, SSO & SCIM' },
    description: {
      en: 'Argon2id password hashing, mandatory Owner TOTP MFA, step-up MFA on sensitive actions, PKCE OIDC/SAML SSO, and instant SCIM session revocation.',
      vi: 'Băm mật khẩu Argon2id, bắt buộc MFA TOTP, xác thực tăng cường (step-up MFA), SSO OIDC/SAML có PKCE và thu hồi phiên SCIM tức thì.',
    },
    guarantee: { en: 'Instant SCIM session kill-switch', vi: 'Vô hiệu hóa phiên đăng nhập tức thì qua SCIM' },
  },
  {
    crate: 'ferqora-extension',
    layer: 'L2',
    category: 'extensibility',
    title: { en: 'WASM Sandbox, Webhooks, Marketplace & Search', vi: 'WASM Sandbox, Webhooks, Sàn TMĐT & Tìm kiếm' },
    description: {
      en: 'Pure-Rust fuel-bounded WASM MVP interpreter (0 unsafe, 0 WASI), SSRF-hardened HMAC-SHA256 webhooks, Shopee/TikTok/Lazada 2-way sync, Zalo ZNS, and Meilisearch.',
      vi: 'Máy ảo WASM thuần Rust giới hạn fuel (0 unsafe, 0 WASI), webhook HMAC chống SSRF, đồng bộ Shopee/TikTok/Lazada 2 chiều, Zalo ZNS & Meilisearch.',
    },
    guarantee: { en: 'Zero host/WASI escape vectors', vi: 'Cách ly hoàn toàn, chặn vòng lặp vô hạn bằng fuel' },
  },
  {
    crate: 'ferqora-content',
    layer: 'L1',
    category: 'core',
    title: { en: 'Visual Theme Engine & Declarative UI Widgets', vi: 'Hệ thống Theme Kéo-Thả & Widget Giao diện' },
    description: {
      en: '4 storefront theme presets (Dawn, Atelier, Pulse, Botanica), drag-and-drop section revisions with ETag cache invalidation, and declarative admin UI widgets.',
      vi: '4 bộ giao diện Storefront dựng sẵn, chỉnh sửa bố cục kéo thả có lưu phiên bản & ETag, cùng hệ thống UI Widget mở rộng trong Admin.',
    },
    guarantee: { en: '1-click revision rollback + XSS sanitization', vi: 'Khôi phục phiên bản 1 chạm & lọc XSS phía server' },
  },
  {
    crate: 'ferqora-cloud-control-plane',
    layer: 'L3',
    category: 'enterprise',
    title: { en: 'Cell Control Plane & 1-Click Exit Export', vi: 'Điều phối Cloud Cell & Xuất Dữ liệu 1 Chạm' },
    description: {
      en: 'Per-tenant isolated cell planner, DNS/TLS verifier, canary rollback evaluator, R2 WORM PITR check, <=4h support grants, and community exit export.',
      vi: 'Lập kế hoạch Cloud Cell độc lập, xác thực DNS/TLS, tự hoàn nguyên canary, kiểm tra R2 PITR, cấp quyền hỗ trợ ≤4h và xuất bản tự host.',
    },
    guarantee: { en: 'Data plane survives control-plane outage', vi: 'Cửa hàng vẫn chạy ổn định khi control plane gián đoạn' },
  },
  {
    crate: 'ferqora-migrator',
    layer: 'L3',
    category: 'extensibility',
    title: { en: 'Financial-Reconciled CSV & ERP Migrator', vi: 'Công cụ Di trú CSV & ERP Chuẩn Đối soát' },
    description: {
      en: 'Idempotent SHA-256 CSV import for products, customers, and historical orders with exact minor-unit financial reconciliation (`source_total == db_total`).',
      vi: 'Nhập dữ liệu sản phẩm, khách hàng và đơn hàng lịch sử từ hệ thống cũ (CSV/ERP) chống trùng SHA-256 và đối soát chính xác từng đơn vị tiền.',
    },
    guarantee: { en: '100% minor-unit reconciliation verified', vi: 'Đối soát khớp 100% tổng giá trị sổ cái' },
  },
  {
    crate: 'ferqora-observability',
    layer: 'L0',
    category: 'operations',
    title: { en: 'Audit Log, Analytics & SIEM FQMF2 Export', vi: 'Nhật ký Kiểm toán, Phân tích & Xuất SIEM' },
    description: {
      en: 'Immutable audit_events trail, pre-aggregated daily/cohort/funnel analytics without locking orders, and FQMF2 SIEM NDJSON streaming export.',
      vi: 'Nhật ký kiểm toán bất biến, bảng phân tích doanh thu/tỷ lệ giữ chân không khóa bảng đơn hàng và xuất SIEM NDJSON chuẩn FQMF2.',
    },
    guarantee: { en: 'Analytics queries < 100 ms non-blocking', vi: 'Truy vấn phân tích < 100 ms không khóa đơn hàng' },
  },
];

export const REAL_MCP_TOOLS: readonly { readonly name: string; readonly summary: string }[] = [
  { name: 'list_orders', summary: 'Query recent store orders with orthogonal payment, fulfillment, and return statuses' },
  { name: 'get_order', summary: 'Retrieve full immutable order snapshot & ledger by UUID' },
  { name: 'list_draft_orders', summary: 'List chat, Zalo, Facebook, phone, and B2B draft orders' },
  { name: 'create_draft_order', summary: 'Create live draft orders in VND/USD/SEA currencies with COD/VietQR/VNPay' },
  { name: 'convert_draft_order', summary: 'Atomically convert an open draft order into a live order & payment intent' },
  { name: 'generate_vietqr', summary: 'Generate NAPAS 247 VietQR payment payload for an order' },
  { name: 'list_cod_reconciliations', summary: 'Inspect COD collection batches and carrier remittance status' },
  { name: 'check_cod_risk', summary: 'Evaluate customer COD return/refusal risk score before dispatch' },
  { name: 'list_products', summary: 'Browse active catalog products, variants, SKUs, and pricing' },
  { name: 'list_workflows', summary: 'Inspect background automation and transactional workflow runs' },
  { name: 'get_vn_sea_catalog', summary: 'Read supported Vietnam & SEA payment, carrier, and tax adapters' },
  { name: 'list_marketplace_channels', summary: 'Check connected Shopee, TikTok Shop, and Lazada channels' },
  { name: 'push_marketplace_inventory', summary: 'Trigger 2-way stock synchronization to connected marketplaces' },
  { name: 'list_ui_widgets', summary: 'Inspect registered declarative Admin UI extension widgets' },
];
