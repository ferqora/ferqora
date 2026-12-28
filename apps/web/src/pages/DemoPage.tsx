import React, { useEffect, useState } from 'react';
import {
  ArrowUpRight,
  Check,
  Copy,
  KeyRound,
  LayoutDashboard,
  Palette,
  RefreshCw,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Store,
  UserCheck,
} from 'lucide-react';
import { SITE_CONFIG, VERIFIED_METRICS } from '../config/site';
import { useDocumentMeta, useWebI18n } from '../i18n';
import { TerminalCopyBar } from '../components/CodeWindow';

export interface RuntimeDemoLinks {
  readonly storefrontUrl: string;
  readonly adminUrl: string;
  readonly apiUrl: string;
  readonly resetSchedule: string;
}

export function useRuntimeDemoLinks(): RuntimeDemoLinks {
  const [links, setLinks] = useState<RuntimeDemoLinks>({
    storefrontUrl: SITE_CONFIG.demoStorefrontUrl.replace(/\/+$/, ''),
    adminUrl: SITE_CONFIG.demoAdminUrl.replace(/\/+$/, ''),
    apiUrl: SITE_CONFIG.demoApiUrl.replace(/\/+$/, ''),
    resetSchedule: 'hourly',
  });

  useEffect(() => {
    let active = true;
    fetch('/demo-config.json', { headers: { Accept: 'application/json' } })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: Partial<RuntimeDemoLinks> | null) => {
        if (!active || !data) return;
        setLinks((prev) => ({
          storefrontUrl: (data.storefrontUrl || prev.storefrontUrl).replace(/\/+$/, ''),
          adminUrl: (data.adminUrl || prev.adminUrl).replace(/\/+$/, ''),
          apiUrl: (data.apiUrl || prev.apiUrl).replace(/\/+$/, ''),
          resetSchedule: data.resetSchedule || prev.resetSchedule,
        }));
      })
      .catch(() => {
        // Keep build-time / Vite env defaults when static /demo-config.json is absent
      });
    return () => {
      active = false;
    };
  }, []);

  return links;
}

const THEME_PRESETS = [
  { id: 'dawn', name: 'Dawn', tagEn: 'Editorial Minimal', tagVi: 'Tối giản hiện đại' },
  { id: 'atelier', name: 'Atelier', tagEn: 'Luxury Craft', tagVi: 'Thủ công cao cấp' },
  { id: 'pulse', name: 'Pulse', tagEn: 'Bold Streetwear', tagVi: 'Năng động trẻ trung' },
  { id: 'botanica', name: 'Botanica', tagEn: 'Organic Studio', tagVi: 'Tự nhiên tinh tế' },
] as const;

export const DemoPage: React.FC = () => {
  const { isVi } = useWebI18n();
  const links = useRuntimeDemoLinks();
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useDocumentMeta(
    isVi ? 'Xem Live Demo Storefront & Admin | FERQORA' : 'Live Production Demo: Storefront & Admin | FERQORA',
    isVi
      ? 'Trải nghiệm trực tiếp Storefront SSR, cổng tài khoản khách hàng và bảng điều khiển Merchant Admin của FERQORA trên PostgreSQL 16 thật.'
      : 'Experience the live FERQORA SSR Storefront, Customer Account Portal, and Merchant Admin Dashboard running on real PostgreSQL 16.'
  );

  const copyText = (key: string, value: string) => {
    void navigator.clipboard?.writeText(value);
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey(null), 1800);
  };

  const storefrontDemoUrl = links.storefrontUrl;
  const customerLoginDemoUrl = `${links.storefrontUrl}/login?demo=1`;
  const adminInstantDemoUrl = `${links.adminUrl}/login?demo=1`;

  return (
    <div data-testid="demo-hub-page">
      {/* Hero */}
      <section className="fq-section fq-section-canvas fq-grid-pattern" style={{ paddingTop: 56, paddingBottom: 60 }}>
        <div className="fq-container" style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
            <span className="fq-pill fq-pill-emerald">
              <Sparkles size={13} aria-hidden="true" />
              <span>{isVi ? 'LIVE SANDBOX · POSTGRESQL 16 THẬT' : 'LIVE SANDBOX · REAL POSTGRESQL 16'}</span>
            </span>
            <span className="fq-pill fq-pill-neutral">
              <RefreshCw size={12} aria-hidden="true" />
              <span>{isVi ? 'Tự làm mới dữ liệu mỗi giờ' : 'Auto-resets hourly'}</span>
            </span>
          </div>

          <h1 className="fq-hero-title" style={{ maxWidth: '22ch' }}>
            {isVi ? 'Trải nghiệm thực tế ' : 'Experience '}
            <span style={{ color: 'var(--fq-brand-primary)' }}>
              {isVi ? 'Storefront & Merchant Admin' : 'Storefront & Merchant Admin'}
            </span>
          </h1>

          <p className="fq-lead" style={{ maxWidth: '64ch' }}>
            {isVi
              ? 'Toàn bộ bản demo chạy trên Rust API, PostgreSQL 16, Storefront SSR và Merchant Admin chuẩn production (không mock data). Bạn có thể đặt hàng thử, đăng nhập tài khoản khách hàng, quản lý kho đa chi nhánh, POS tại quầy và xuất bản trang CMS ngay lập tức.'
              : 'Every demo interaction runs against the live Rust API, PostgreSQL 16 database, SSR Storefront, and Merchant Admin SPA with zero mock data. Test checkout, customer accounts, multi-warehouse inventory, POS counter, sales channels, and CMS publishing immediately.'}
          </p>
        </div>
      </section>

      {/* Main 2-Card Launchpad */}
      <section className="fq-section fq-section-surface" style={{ paddingTop: 44, paddingBottom: 56 }}>
        <div className="fq-container">
          <div className="fq-hairline-grid fq-grid-2">
            {/* Storefront Card */}
            <article
              className="fq-hairline-cell"
              data-testid="demo-storefront-card"
              style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 24 }}
            >
              <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                  <span className="fq-pill fq-pill-emerald">
                    <Store size={13} aria-hidden="true" />
                    <span>{isVi ? 'KÊNH MUA SẮM (STOREFRONT SSR)' : 'LIVE STOREFRONT (SSR)'}</span>
                  </span>
                  <span className="fq-mono" style={{ fontSize: '0.74rem', color: 'var(--fq-text-secondary)' }}>
                    {storefrontDemoUrl}
                  </span>
                </div>

                <h2 style={{ fontSize: '1.45rem', fontWeight: 800 }}>
                  {isVi ? 'Cửa hàng Trực tuyến & Cổng Khách hàng' : 'Online Storefront & Customer Portal'}
                </h2>

                <p style={{ fontSize: '0.92rem', color: 'var(--fq-text-secondary)', lineHeight: 1.65 }}>
                  {isVi
                    ? 'Khám phá danh mục sản phẩm đa biến thể, giỏ hàng tính phí giao hàng theo quốc gia, mã giảm giá, thanh toán đa cổng (Stripe / VietQR / VNPay / COD) và trang tài khoản khách hàng đầy đủ.'
                    : 'Browse multi-option product variants, live shipping estimator, server-evaluated promo codes, multi-rail checkout, CMS policy pages, and the complete Customer Account Portal (orders, saved addresses, wishlist, store credit).'}
                </p>

                {/* Customer Demo Credentials */}
                <div
                  className="fq-card"
                  style={{ padding: 16, background: 'var(--fq-bg-canvas)', display: 'flex', flexDirection: 'column', gap: 10 }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.84rem', fontWeight: 700 }}>
                    <UserCheck size={15} color="#047857" aria-hidden="true" />
                    <span>{isVi ? 'Tài khoản Khách hàng Demo (sẵn đơn hàng & sổ địa chỉ)' : 'Pre-Seeded Customer Account (with orders & addresses)'}</span>
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                    <code className="fq-mono" style={{ fontSize: '0.8rem' }}>claire.nguyen@example.com</code>
                    <button
                      type="button"
                      className="fq-btn fq-btn-secondary fq-btn-sm"
                      onClick={() => copyText('cust-email', 'claire.nguyen@example.com')}
                    >
                      {copiedKey === 'cust-email' ? <Check size={12} /> : <Copy size={12} />}
                      <span>{copiedKey === 'cust-email' ? (isVi ? 'Đã chép' : 'Copied') : 'Email'}</span>
                    </button>
                    <code className="fq-mono" style={{ fontSize: '0.8rem' }}>KovaCustomer!2026</code>
                    <button
                      type="button"
                      className="fq-btn fq-btn-secondary fq-btn-sm"
                      onClick={() => copyText('cust-pass', 'KovaCustomer!2026')}
                    >
                      {copiedKey === 'cust-pass' ? <Check size={12} /> : <Copy size={12} />}
                      <span>{copiedKey === 'cust-pass' ? (isVi ? 'Đã chép' : 'Copied') : (isVi ? 'Mật khẩu' : 'Password')}</span>
                    </button>
                  </div>
                  <div className="fq-mono" style={{ fontSize: '0.75rem', color: 'var(--fq-text-secondary)' }}>
                    {isVi ? 'Mã giảm giá thử nghiệm:' : 'Promo codes:'} WELCOME15 · KOVA20 · FREESHIP
                  </div>
                </div>

                {/* 4 Theme Presets */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.82rem', fontWeight: 700 }}>
                    <Palette size={14} color="#047857" aria-hidden="true" />
                    <span>{isVi ? 'Xem thử nhanh 4 giao diện Storefront dựng sẵn:' : 'Preview all 4 built-in Storefront theme presets:'}</span>
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                    {THEME_PRESETS.map((preset) => (
                      <a
                        key={preset.id}
                        href={`${storefrontDemoUrl}/?preview_theme=${preset.id}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="fq-btn fq-btn-secondary fq-btn-sm"
                      >
                        <span>{preset.name}</span>
                        <span style={{ opacity: 0.7, fontSize: '0.74rem' }}>
                          ({isVi ? preset.tagVi : preset.tagEn})
                        </span>
                        <ArrowUpRight size={13} aria-hidden="true" />
                      </a>
                    ))}
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                <a
                  href={storefrontDemoUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="fq-btn fq-btn-primary"
                  data-testid="launch-storefront-demo-btn"
                >
                  <ShoppingBag size={16} aria-hidden="true" />
                  <span>{isVi ? 'Mở Storefront Demo' : 'Open Storefront Demo'}</span>
                  <ArrowUpRight size={15} aria-hidden="true" />
                </a>
                <a
                  href={customerLoginDemoUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="fq-btn fq-btn-secondary"
                  data-testid="launch-customer-login-demo-btn"
                >
                  <UserCheck size={16} aria-hidden="true" />
                  <span>{isVi ? 'Đăng nhập Khách hàng' : 'Customer Account Login'}</span>
                  <ArrowUpRight size={15} aria-hidden="true" />
                </a>
              </div>
            </article>

            {/* Admin Card */}
            <article
              className="fq-hairline-cell"
              data-testid="demo-admin-card"
              style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 24 }}
            >
              <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                  <span className="fq-pill fq-pill-neutral">
                    <LayoutDashboard size={13} aria-hidden="true" />
                    <span>{isVi ? 'QUẢN TRỊ (MERCHANT ADMIN)' : 'MERCHANT ADMIN SPA'}</span>
                  </span>
                  <span className="fq-mono" style={{ fontSize: '0.74rem', color: 'var(--fq-text-secondary)' }}>
                    {links.adminUrl}
                  </span>
                </div>

                <h2 style={{ fontSize: '1.45rem', fontWeight: 800 }}>
                  {isVi ? 'Bảng điều khiển Quản trị Thương mại' : 'Merchant Admin Control Plane'}
                </h2>

                <p style={{ fontSize: '0.92rem', color: 'var(--fq-text-secondary)', lineHeight: 1.65 }}>
                  {isVi
                    ? 'Vào thẳng giao diện quản trị chỉ với 1 nút bấm (không cần cài ứng dụng TOTP trên môi trường sandbox công khai). Đầy đủ quản lý Đơn hàng, Sản phẩm/Biến thể, Kho đa điểm & Luân chuyển kho, Khách hàng & Nhóm, Kênh bán & API Keys, Nhân sự RBAC, CMS và POS tại quầy.'
                    : 'Enter the full merchant dashboard in 1 click (sandbox demo mode issues a scoped PostgreSQL session automatically without requiring an authenticator app). Manage Orders, Claims, Catalog Variants, Multi-Warehouse Transfers, Customer CRM & Groups, Sales Channels, API Keys, Team RBAC, CMS Pages, and Counter POS.'}
                </p>

                {/* Sandbox Security Note */}
                <div
                  className="fq-card"
                  style={{ padding: 16, background: 'var(--fq-bg-canvas)', display: 'flex', flexDirection: 'column', gap: 8 }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.84rem', fontWeight: 700 }}>
                    <ShieldCheck size={15} color="#047857" aria-hidden="true" />
                    <span>{isVi ? 'Bảo mật tách biệt giữa Demo và Production' : 'Strict Demo vs Production Isolation'}</span>
                  </div>
                  <p style={{ fontSize: '0.8rem', color: 'var(--fq-text-secondary)', margin: 0, lineHeight: 1.55 }}>
                    {isVi
                      ? 'Đăng nhập nhanh 1 chạm chỉ được kích hoạt khi biến môi trường FERQORA_PUBLIC_DEMO_MODE=true trên server sandbox. Mọi cửa hàng tự host mặc định tắt hoàn toàn tính năng này và bắt buộc Argon2id + TOTP MFA.'
                      : '1-click sandbox access is strictly opt-in via FERQORA_PUBLIC_DEMO_MODE=true on dedicated demo servers. Every self-hosted production store defaults to false and enforces full Argon2id + TOTP MFA.'}
                  </p>
                </div>

                {/* Highlighted Admin Modules */}
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {[
                    isVi ? 'Đơn hàng, Claims & Timeline' : 'Orders, Claims & Timeline',
                    isVi ? 'CRM Khách hàng & Store Credit' : 'Customer CRM & Store Credit',
                    isVi ? 'Luân chuyển kho nguyên tử' : 'Atomic Stock Transfers',
                    isVi ? 'Kênh bán & API Keys' : 'Sales Channels & API Keys',
                    isVi ? 'Nhân sự & Phân quyền RBAC' : 'Team & RBAC Roles',
                    isVi ? 'Trang nội dung CMS' : 'CMS Pages',
                    isVi ? 'Bán tại quầy POS + K80' : 'POS Terminal + K80',
                    isVi ? 'VN/SEA (VietQR, COD, GHN)' : 'VN/SEA (VietQR, COD, GHN)',
                  ].map((label) => (
                    <span key={label} className="fq-pill fq-pill-neutral">
                      {label}
                    </span>
                  ))}
                </div>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                <a
                  href={adminInstantDemoUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="fq-btn fq-btn-obsidian"
                  data-testid="launch-admin-demo-btn"
                >
                  <Sparkles size={16} aria-hidden="true" />
                  <span>{isVi ? 'Vào Admin Demo ngay (1 chạm)' : 'Launch Admin Demo (1-Click)'}</span>
                  <ArrowUpRight size={15} aria-hidden="true" />
                </a>
                <a
                  href={`${links.adminUrl}/login`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="fq-btn fq-btn-secondary"
                >
                  <KeyRound size={15} aria-hidden="true" />
                  <span>{isVi ? 'Trang đăng nhập Admin' : 'Admin Login Page'}</span>
                  <ArrowUpRight size={14} aria-hidden="true" />
                </a>
              </div>
            </article>
          </div>
        </div>
      </section>

      {/* Guided Interactive Flows */}
      <section className="fq-section fq-section-canvas">
        <div className="fq-container" style={{ display: 'flex', flexDirection: 'column', gap: 28 }}>
          <div>
            <div className="fq-eyebrow">{isVi ? 'KỊCH BẢN TRẢI NGHIỆM ĐỀ XUẤT' : 'RECOMMENDED WALKTHROUGH'}</div>
            <h2 className="fq-section-title">
              {isVi ? '6 luồng nghiệp vụ thật bạn nên thử ngay' : '6 live end-to-end flows worth trying'}
            </h2>
          </div>

          <div className="fq-hairline-grid fq-grid-3">
            {[
              {
                num: '01',
                title: isVi ? 'Đăng nhập Khách hàng & Tự đồng bộ Giỏ' : 'Customer Portal & Cart Transfer',
                desc: isVi
                  ? 'Thêm sản phẩm vào giỏ ở chế độ khách, sau đó đăng nhập bằng claire.nguyen@example.com để xem giỏ hàng tự gộp, sổ địa chỉ và lịch sử đơn.'
                  : 'Add an item as a guest, then sign in as claire.nguyen@example.com to watch your cart transfer, view orders, saved addresses, and store credit.',
              },
              {
                num: '02',
                title: isVi ? 'Thanh toán & Tính phí giao hàng thực' : 'Authoritative Quote & Checkout',
                desc: isVi
                  ? 'Thử nhập mã WELCOME15 trong giỏ hàng, ước tính phí giao hàng theo quốc gia (US / VN / SG) và xác nhận đơn với khóa tồn kho nguyên tử.'
                  : 'Apply WELCOME15 in Cart, estimate shipping across countries (US / VN / SG), and confirm checkout with atomic PostgreSQL row locks.',
              },
              {
                num: '03',
                title: isVi ? 'Quản trị Khách hàng & Cấp Store Credit' : 'Admin CRM & Store Credit Ledger',
                desc: isVi
                  ? 'Mở mục Customers trong Admin, cấp thêm Store Credit cho Claire Nguyen rồi quay lại tab Store Credit trên Storefront để thấy số dư cập nhật tức thì.'
                  : 'Open Customers in Admin, grant Store Credit to Claire Nguyen, and refresh Storefront /account to see the live ledger balance update instantly.',
              },
              {
                num: '04',
                title: isVi ? 'Xuất bản Trang CMS & Bộ sưu tập' : 'Live CMS Pages & Collections',
                desc: isVi
                  ? 'Tạo hoặc sửa trang chính sách trong mục Content Pages (CMS) của Admin rồi bấm Preview để xem trang render trực tiếp tại /pages/:handle.'
                  : 'Create or edit a policy page inside Admin Content Pages (CMS) and click Preview to open the live published route at /pages/:handle.',
              },
              {
                num: '05',
                title: isVi ? 'Luân chuyển tồn kho & Xử lý đơn hàng' : 'Stock Transfers, Claims & Timeline',
                desc: isVi
                  ? 'Chuyển tồn kho nguyên tử giữa 2 kho trong Inventory > Transfers, tạo Order Claim, thêm Internal Note và xem Unified Timeline trong chi tiết đơn.'
                  : 'Execute an atomic warehouse stock transfer in Inventory > Transfers, then open any Order to file a Claim, add Notes, and inspect the Timeline.',
              },
              {
                num: '06',
                title: isVi ? 'Kênh bán hàng, API Keys & POS K80' : 'Sales Channels, API Keys & Counter POS',
                desc: isVi
                  ? 'Tạo Sales Channel mới và cấp Publishable API Key tại Settings > Sales Channels, hoặc quét mã SKU thanh toán tại POS Counter.'
                  : 'Create a Sales Channel and issue a scoped Publishable Key in Settings > Sales Channels, or ring up a counter order with K80 receipt in POS.',
              },
            ].map((flow) => (
              <div key={flow.num} className="fq-hairline-cell" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <span className="fq-mono" style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--fq-brand-primary)' }}>
                  FLOW {flow.num}
                </span>
                <h3 style={{ fontSize: '1.02rem', fontWeight: 700 }}>{flow.title}</h3>
                <p style={{ fontSize: '0.86rem', color: 'var(--fq-text-secondary)', lineHeight: 1.6 }}>
                  {flow.desc}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Self-Host Demo Stack CTA */}
      <section className="fq-section fq-section-obsidian fq-grid-pattern-dark">
        <div className="fq-container" style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          <span className="fq-pill fq-pill-dark" style={{ width: 'fit-content' }}>
            {VERIFIED_METRICS.openApiOperations} OpenAPI 3.1 OPS · {VERIFIED_METRICS.pgMigrations} PG16 MIGRATIONS
          </span>
          <h2 className="fq-section-title">
            {isVi ? 'Tự triển khai cụm Demo riêng trên VPS chỉ với 1 lệnh' : 'Deploy your own public demo stack in 1 command'}
          </h2>
          <p className="fq-lead" style={{ maxWidth: '60ch' }}>
            {isVi
              ? 'Toàn bộ cấu hình production cho cụm Demo công khai (PostgreSQL 16 + tự seed dữ liệu mẫu + tự reset mỗi giờ + Storefront SSR + Admin + Landing Page + Nginx) đã đóng gói sẵn trong docker-compose.demo.yml.'
              : 'The complete production public demo stack (PostgreSQL 16, auto-seeding, hourly reset loop, SSR Storefront, Merchant Admin, Landing Page, and Nginx reverse proxy) ships ready to run in docker-compose.demo.yml.'}
          </p>
          <TerminalCopyBar command="cp .env.example .env && docker compose -f docker-compose.demo.yml up -d --build" />
        </div>
      </section>
    </div>
  );
};
