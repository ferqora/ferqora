export type PlannedTierId = 'starter' | 'growth' | 'scale' | 'enterprise';

export interface CloudTierSpec {
  readonly id: PlannedTierId;
  readonly name: string;
  readonly gmvFee: '0%';
  readonly isolation: string;
  readonly summary: { readonly en: string; readonly vi: string };
  readonly highlights: { readonly en: readonly string[]; readonly vi: readonly string[] };
  readonly featured?: boolean;
}

/**
 * Planned FERQORA Cloud tiers aligned directly with `ferqora cloud cell-plan --tier <starter|growth|scale|enterprise>`.
 * Commercial hosting is currently Coming Soon (external M4.5 legal/DPA/PCI QSA gates pending).
 */
export const PLANNED_CLOUD_TIERS: readonly CloudTierSpec[] = [
  {
    id: 'starter',
    name: 'Starter',
    gmvFee: '0%',
    isolation: 'Dedicated PG16 Schema / Isolated Cell',
    summary: {
      en: 'For new stores and dev teams launching on managed Rust commerce without DevOps overhead.',
      vi: 'Dành cho cửa hàng mới và nhóm phát triển muốn triển khai lõi Rust quản trị sẵn, không tốn công vận hành hạ tầng.',
    },
    highlights: {
      en: [
        'Managed Rust API + Worker + SSR Storefront',
        'Automated custom domain TLS & canary rollouts',
        'Encrypted daily R2 WORM backups (envelope v2)',
        '1-click Community Exit Export anytime',
      ],
      vi: [
        'Quản trị trọn gói Rust API + Worker + Storefront SSR',
        'Tự động cấp TLS tên miền riêng & cập nhật canary',
        'Sao lưu mã hóa R2 WORM hằng ngày (envelope v2)',
        'Xuất dữ liệu tự host 1 chạm bất cứ lúc nào',
      ],
    },
  },
  {
    id: 'growth',
    name: 'Growth',
    gmvFee: '0%',
    isolation: 'Dedicated Tenant Cell (PG16 + KMS + R2)',
    summary: {
      en: 'For scaling DTC and regional VN/SEA brands requiring multi-warehouse routing and omnichannel sync.',
      vi: 'Dành cho thương hiệu tăng trưởng đa kho, bán đa kênh (VN/SEA & quốc tế) cần tự động hóa vận hành.',
    },
    highlights: {
      en: [
        'Dedicated per-tenant KMS master key & R2 prefix',
        'Point-in-time recovery (target RPO ≤ 15m)',
        'Multi-warehouse routing, POS & marketplace sync',
        'Staging preview cells for theme & extension releases',
      ],
      vi: [
        'Khóa KMS riêng biệt & không gian lưu trữ R2 độc lập',
        'Khôi phục theo thời điểm PITR (mục tiêu RPO ≤ 15 phút)',
        'Định tuyến đa kho, POS & đồng bộ sàn TMĐT 2 chiều',
        'Môi trường staging preview cho theme & extension',
      ],
    },
    featured: true,
  },
  {
    id: 'scale',
    name: 'Scale',
    gmvFee: '0%',
    isolation: 'High-Throughput Dedicated Cell + Regional Read Replicas',
    summary: {
      en: 'For high-concurrency merchants running B2B portals, flash sales, and custom WASM policy hooks.',
      vi: 'Dành cho hệ thống lưu lượng cao, B2B chuyên sâu, flash sale và tùy biến logic nghiệp vụ bằng WASM.',
    },
    highlights: {
      en: [
        'B2B Organizations, Net terms, Quotes & Bundles',
        'OIDC/SAML Enterprise SSO + instant SCIM revocation',
        'SIEM FQMF2 NDJSON audit log streaming',
        'Priority engineering response & zero-impersonation grants',
      ],
      vi: [
        'Tổ chức B2B, công nợ Net 15/30/60, báo giá & Combo',
        'Đăng nhập SSO OIDC/SAML & thu hồi phiên SCIM tức thời',
        'Xuất nhật ký kiểm toán SIEM định dạng FQMF2 NDJSON',
        'Hỗ trợ kỹ thuật ưu tiên & cơ chế cấp quyền tối đa 4 giờ',
      ],
    },
  },
  {
    id: 'enterprise',
    name: 'Enterprise',
    gmvFee: '0%',
    isolation: 'Single-Tenant Region Cell or Bring-Your-Own-Cloud (BYOC)',
    summary: {
      en: 'For multi-market retail groups requiring custom data residency, formal DPA/SLA, and BYOC deployment.',
      vi: 'Dành cho tập đoàn bán lẻ đa thị trường yêu cầu lưu trú dữ liệu riêng, cam kết SLA/DPA và triển khai BYOC.',
    },
    highlights: {
      en: [
        'Choice of us-east, eu-central, ap-southeast, or BYOC',
        'Dedicated PostgreSQL 16 HA cluster & custom RTO/RPO',
        'Formal DPA, compliance evidence pack & quarterly DR drills',
        'Direct Rust core architecture & migration advisory',
      ],
      vi: [
        'Tùy chọn vùng us-east, eu-central, ap-southeast hoặc BYOC',
        'Cụm PostgreSQL 16 HA độc lập & cam kết RTO/RPO riêng',
        'Hồ sơ DPA, bằng chứng tuân thủ & diễn tập DR định kỳ',
        'Tư vấn trực tiếp kiến trúc lõi Rust & di trú hệ thống',
      ],
    },
  },
];

export interface ComparisonRow {
  readonly feature: { readonly en: string; readonly vi: string };
  readonly community: { readonly en: string; readonly vi: string };
  readonly cloud: { readonly en: string; readonly vi: string };
}

export const COMMUNITY_VS_CLOUD_MATRIX: readonly ComparisonRow[] = [
  {
    feature: { en: 'License & Core Engine (23 Rust Crates)', vi: 'Giấy phép & Lõi thương mại (23 Rust Crates)' },
    community: { en: 'Apache-2.0 · Full source', vi: 'Apache-2.0 · Toàn bộ mã nguồn' },
    cloud: { en: 'Same open-source core (Coming Soon)', vi: 'Cùng lõi mã nguồn mở (Sắp ra mắt)' },
  },
  {
    feature: { en: 'GMV / Transaction Tax', vi: 'Phí phần trăm doanh thu (GMV Tax)' },
    community: { en: '0% forever', vi: '0% mãi mãi' },
    cloud: { en: '0% planned across all tiers', vi: '0% trên mọi gói dịch vụ dự kiến' },
  },
  {
    feature: { en: 'SKU, Order & Staff Limits', vi: 'Giới hạn SKU, Đơn hàng & Nhân viên' },
    community: { en: 'None (hardware-bound)', vi: 'Không giới hạn nhân tạo' },
    cloud: { en: 'Sized per dedicated cell tier', vi: 'Cấu hình theo dung lượng cell' },
  },
  {
    feature: { en: 'B2B, POS, WASM, SSO/SCIM & VN/SEA Suite', vi: 'B2B, POS, WASM, SSO/SCIM & Bộ công cụ VN/SEA' },
    community: { en: 'Included (zero crippled core)', vi: 'Đầy đủ sẵn (không khóa tính năng)' },
    cloud: { en: 'Included + managed operations', vi: 'Đầy đủ + vận hành tự động' },
  },
  {
    feature: { en: 'PostgreSQL 16, Backups & TLS Operations', vi: 'Vận hành PostgreSQL 16, Backup & TLS' },
    community: { en: 'Self-managed via CLI & Compose', vi: 'Tự vận hành qua CLI & Docker Compose' },
    cloud: { en: 'Managed Cell + R2 WORM PITR + Auto-TLS', vi: 'Quản trị tự động Cell + R2 PITR + Auto-TLS' },
  },
  {
    feature: { en: 'Exit & Data Portability', vi: 'Khả năng di trú & không khóa vendor' },
    community: { en: '100% self-owned infrastructure', vi: '100% hạ tầng tự chủ' },
    cloud: { en: '1-click ferqora cloud exit-export', vi: 'Xuất trọn bộ 1 lệnh ferqora cloud exit-export' },
  },
];
