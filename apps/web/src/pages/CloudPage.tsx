import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Cloud, Download, Globe, KeyRound, ShieldCheck, Timer } from 'lucide-react';
import { localizeRoute, SITE_CONFIG } from '../config/site';
import { useDocumentMeta, useWebI18n } from '../i18n';
import { WaitlistForm } from '../components/WaitlistForm';

export const CloudPage: React.FC = () => {
  const { locale, dict, isVi } = useWebI18n();
  const to = (route: string) => localizeRoute(route, locale);

  useDocumentMeta(
    isVi ? 'FERQORA Cloud (Sắp ra mắt): Hạ tầng Cell Tách biệt' : 'FERQORA Cloud (Coming Soon): Isolated Commerce Cells',
    isVi
      ? 'FERQORA Cloud sắp ra mắt: mỗi cửa hàng một Cell PostgreSQL 16 + KMS + R2 riêng, 0% phí GMV, hỗ trợ ≤4h có duyệt và 1-click exit-export.'
      : 'FERQORA Cloud is Coming Soon: dedicated per-tenant PostgreSQL 16 + KMS + R2 cells, 0% GMV tax, <=4h approved support grants, and 1-click community exit.'
  );

  const pillars = [
    {
      icon: Cloud,
      title: isVi ? 'Cell Tách biệt Từng Khách hàng (M4.1)' : 'Per-Tenant Isolated Cells (M4.1)',
      desc: isVi
        ? 'Mỗi cửa hàng chạy trên PostgreSQL 16 riêng, khóa mã hóa KMS FERQORA_MASTER_KEY riêng và thư mục lưu trữ R2 độc lập (cells/<region>/<slug>/).'
        : 'Each merchant runs an isolated PostgreSQL 16 database, dedicated KMS FERQORA_MASTER_KEY envelope, and dedicated R2 prefix (cells/<region>/<slug>/).',
    },
    {
      icon: ShieldCheck,
      title: isVi ? 'Sống sót khi Control Plane Gián đoạn' : 'Control-Plane Outage Survival',
      desc: isVi
        ? 'Kiến trúc control_plane_required_for_runtime == false được kiểm chứng tự động: cửa hàng vẫn xử lý đơn hàng bình thường ngay cả khi control plane mất kết nối.'
        : 'Verified control_plane_required_for_runtime == false: merchant storefronts and checkout data planes continue processing orders even if the control plane is offline.',
    },
    {
      icon: Globe,
      title: isVi ? 'Auto-TLS Tên miền Riêng & Canary Rollback (M4.2)' : 'Custom Domain Auto-TLS & Canary Rollback (M4.2)',
      desc: isVi
        ? 'Tự động xác thực DNS/CNAME, cấp TLS và tự hoàn nguyên bản phát hành nếu tỷ lệ 5xx > 100 bps, p95 > 350 ms hoặc /readyz không đạt quorum.'
        : 'Automated FQDN/CNAME verification, TLS issuance, and deterministic canary auto-rollback when 5xx > 100 bps, p95 > 350 ms, or /readyz quorum degrades.',
    },
    {
      icon: Timer,
      title: isVi ? 'R2 WORM PITR & Quyền Hỗ trợ ≤ 4 Giờ (M4.3)' : 'R2 WORM PITR & <= 4h Support Grants (M4.3)',
      desc: isVi
        ? 'Sao lưu bất biến R2 WORM mục tiêu RPO ≤ 15 phút / RTO ≤ 60 phút. Nhân viên vận hành bị chặn truy cập mặc định trừ khi chủ cửa hàng cấp mã phê duyệt tối đa 4 giờ.'
        : 'Immutable R2 WORM backups targeting RPO <= 15m / RTO <= 60m. Zero default impersonation: operator access fails closed without an owner approval ref and <= 4h TTL.',
    },
    {
      icon: KeyRound,
      title: isVi ? 'Tách biệt Dòng tiền SaaS & Doanh thu Cửa hàng (M4.4)' : 'Strict Billing & Merchant-of-Record Isolation (M4.4)',
      desc: isVi
        ? 'Doanh thu bán hàng đi thẳng vào tài khoản thanh toán của bạn (BYO Stripe/VNPay/VietQR). Phí SaaS tách biệt hoàn toàn với 0% GMV tax.'
        : 'Storefront sales funds flow strictly into your own payment accounts (BYO Stripe/VNPay/VietQR). Platform SaaS subscriptions remain isolated with 0% GMV tax.',
    },
    {
      icon: Download,
      title: isVi ? 'Xuất Tự Host 1 Chạm, Không Khóa Vendor' : '1-Click Community Exit Export, Zero Lock-In',
      desc: isVi
        ? 'Lệnh ferqora cloud exit-export đóng gói bản sao dữ liệu kèm SHA-256 checksum và mẫu .env sạch để chạy ngay trên Docker Compose tự host bất cứ lúc nào.'
        : 'Run ferqora cloud exit-export anytime to generate a SHA-256 checksummed ferqora.community_exit.v1 bundle ready for self-hosted Docker Compose.',
    },
  ];

  return (
    <>
      <section className="fq-section fq-section-obsidian fq-grid-pattern-dark">
        <div className="fq-container fq-split" style={{ alignItems: 'center' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            <span className="fq-pill fq-pill-dark" style={{ width: 'fit-content' }}>
              <Cloud size={13} aria-hidden="true" />
              FERQORA CLOUD · {dict.common.comingSoon.toUpperCase()}
            </span>
            <h1 className="fq-page-title">
              {isVi
                ? 'Hạ tầng Cloud cách ly cho lõi Rust. 0% phí doanh thu.'
                : 'Managed isolated cells for Rust commerce. 0% GMV tax.'}
            </h1>
            <p className="fq-lead">
              {isVi
                ? 'FERQORA Cloud hiện chưa mở bán thương mại. Bộ công cụ Control Plane (M4.1–M4.4) đã hoàn thiện trong mã nguồn, đang chờ hoàn tất các cổng pháp lý/DPA và kiểm định PCI QSA (M4.5).'
                : 'Commercial hosting is not active yet. Control-plane cell orchestration (M4.1–M4.4) is implemented in source while external legal/DPA and PCI QSA gates (M4.5) are finalized.'}
            </p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
              {SITE_CONFIG.plannedCloudRegions.map((r) => (
                <span key={r.id} className="fq-mono" style={{ fontSize: '0.75rem', padding: '5px 10px', borderRadius: 7, background: '#10181B', border: '1px solid var(--fq-border-dark)', color: '#A7F3D0' }}>
                  ● {r.id}
                </span>
              ))}
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, marginTop: 4 }}>
              <Link to={to('/pricing')} className="fq-btn fq-btn-dark-outline">
                <span>{isVi ? 'Xem cấu trúc gói dự kiến' : 'Preview Planned Tiers'}</span>
                <ArrowRight size={15} aria-hidden="true" />
              </Link>
              <Link to={`${to('/')}#self-host`} className="fq-btn fq-btn-dark-signal">
                <span>{isVi ? 'Tự Host miễn phí ngay hôm nay' : 'Self-Host Free Today'}</span>
              </Link>
            </div>
          </div>

          <WaitlistForm dark defaultTier="growth" />
        </div>
      </section>

      {/* Cell Architecture Pillars */}
      <section className="fq-section fq-section-surface">
        <div className="fq-container" style={{ display: 'flex', flexDirection: 'column', gap: 32 }}>
          <div>
            <div className="fq-eyebrow">CLOUD CELL ARCHITECTURE (crates/ferqora-cloud-control-plane)</div>
            <h2 className="fq-section-title">
              {isVi ? 'Kiến trúc sẵn sàng cho Cloud, thiết kế minh bạch ngay từ đầu.' : 'Cloud-ready architecture, designed for sovereignty from day one.'}
            </h2>
          </div>

          <div className="fq-hairline-grid fq-grid-3">
            {pillars.map((p) => {
              const Icon = p.icon;
              return (
                <div key={p.title} className="fq-hairline-cell" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <Icon size={20} color="#047857" aria-hidden="true" />
                  <h3 style={{ fontSize: '1.05rem', fontWeight: 700 }}>{p.title}</h3>
                  <p style={{ fontSize: '0.86rem', color: 'var(--fq-text-secondary)' }}>{p.desc}</p>
                </div>
              );
            })}
          </div>
        </div>
      </section>
    </>
  );
};
