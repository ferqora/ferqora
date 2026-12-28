import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, Check, Cloud, Terminal } from 'lucide-react';
import { localizeRoute, SITE_CONFIG, VERIFIED_METRICS } from '../config/site';
import { COMMUNITY_VS_CLOUD_MATRIX, PLANNED_CLOUD_TIERS, type PlannedTierId } from '../config/pricing';
import { useDocumentMeta, useWebI18n } from '../i18n';
import { WaitlistForm } from '../components/WaitlistForm';

export const PricingPage: React.FC = () => {
  const { locale, dict, isVi } = useWebI18n();
  const [selectedTier, setSelectedTier] = useState<PlannedTierId>('growth');
  const to = (route: string) => localizeRoute(route, locale);

  useDocumentMeta(
    isVi ? 'Bảng giá & Gói Cloud (Sắp ra mắt) | FERQORA' : 'Pricing & Planned Cloud Tiers (Coming Soon) | FERQORA',
    isVi
      ? 'FERQORA Core mã nguồn mở miễn phí trọn đời ($0, Apache-2.0, 0% phí GMV). Các gói FERQORA Cloud quản trị sẵn đang ở trạng thái Coming Soon.'
      : 'FERQORA Core is free forever ($0, Apache-2.0, 0% GMV tax). Managed FERQORA Cloud plans (Starter, Growth, Scale, Enterprise) are Coming Soon.'
  );

  const faqs = [
    {
      q: isVi ? 'Khi nào FERQORA Cloud mở bán chính thức?' : 'When will FERQORA Cloud launch commercially?',
      a: isVi
        ? 'FERQORA Cloud chỉ kích hoạt sau khi hoàn tất toàn bộ cổng kiểm định độc lập M1.5 & M4.5 (cửa hàng pilot 30 ngày, pentest độc lập, pháp lý DPA/ToS và kiểm định PCI DSS v4.0.1 SAQ A). Đăng ký Waitlist để nhận thông báo mở Private Beta.'
        : 'FERQORA Cloud activates only after external M1.5 & M4.5 release gates complete (30-day pilot stores, independent penetration test, legal ToS/DPA, and PCI DSS v4.0.1 SAQ A QSA review). Join the waitlist for Private Beta access.',
    },
    {
      q: isVi ? 'Bản tự host miễn phí có bị khóa tính năng B2B, POS hay SSO không?' : 'Does the free self-hosted edition paywall B2B, POS, or SSO?',
      a: isVi
        ? 'Không. Quy tắc cốt lõi của FERQORA (ADR-009/ADR-010) là Zero Crippled Open-Source Core: toàn bộ 23 crates bao gồm B2B, POS, WASM, SSO/SCIM và bộ công cụ VN/SEA đều mở dưới giấy phép Apache-2.0.'
        : 'No. FERQORA enforces a strict Zero Crippled Core invariant (ADR-009/ADR-010): all 23 workspace crates including B2B, POS, WASM, SSO/SCIM, and the VN/SEA suite ship under Apache-2.0.',
    },
    {
      q: isVi ? 'FERQORA Cloud có thu % phí giao dịch (GMV tax) không?' : 'Will FERQORA Cloud charge a percentage GMV transaction fee?',
      a: isVi
        ? 'Không. Bạn kết nối trực tiếp tài khoản cổng thanh toán của riêng mình (BYO Stripe, VNPay, VietQR, MoMo, ZaloPay) và giữ 100% doanh thu. FERQORA Cloud dự kiến chỉ thu phí hạ tầng cell cố định.'
        : 'No. Every merchant remains Seller of Record using their own payment accounts (BYO Stripe, VNPay, VietQR, MoMo, ZaloPay). Planned FERQORA Cloud tiers carry 0% GMV tax.',
    },
    {
      q: isVi ? 'Nếu dùng Cloud sau này tôi có thể chuyển về tự host không?' : 'Can I migrate off FERQORA Cloud back to self-hosted later?',
      a: isVi
        ? 'Có. Lệnh ferqora cloud exit-export xuất toàn bộ snapshot PostgreSQL 16 kèm SHA-256 checksum và mẫu .env sạch để khởi chạy trên Docker Compose tự host bất cứ lúc nào.'
        : 'Yes. ferqora cloud exit-export generates a checksummed ferqora.community_exit.v1 snapshot and sanitized .env template so you can boot on self-hosted Docker Compose anytime.',
    },
  ];

  return (
    <>
      <section className="fq-section fq-section-canvas fq-grid-pattern">
        <div className="fq-container" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div className="fq-eyebrow">{isVi ? 'BẢNG GIÁ MINH BẠCH' : 'TRANSPARENT PRICING'}</div>
          <h1 className="fq-page-title" style={{ maxWidth: '22ch' }}>
            {isVi
              ? 'Mã nguồn mở $0 mãi mãi. Các gói Cloud sắp ra mắt.'
              : 'Open-source $0 forever. Managed Cloud plans coming soon.'}
          </h1>
          <p className="fq-lead">
            {isVi
              ? 'Triển khai toàn bộ nền tảng trên hạ tầng riêng ngay hôm nay miễn phí với 0% phí doanh thu. Các gói FERQORA Cloud quản trị trọn gói sẽ công bố giá chính thức khi mở Private Beta.'
              : 'Self-host the complete engine on your own infrastructure today for $0 with 0% GMV tax. Managed FERQORA Cloud tier pricing will be published when Private Beta opens.'}
          </p>
        </div>
      </section>

      {/* Open Source Live Card */}
      <section className="fq-section fq-section-surface">
        <div className="fq-container" style={{ display: 'flex', flexDirection: 'column', gap: 40 }}>
          <div
            className="fq-card fq-card-featured"
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
              gap: 28,
              alignItems: 'center',
            }}
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <span className="fq-pill fq-pill-emerald" style={{ width: 'fit-content' }}>
                <Terminal size={13} aria-hidden="true" />
                {dict.common.selfHostedAvailable} · {VERIFIED_METRICS.license}
              </span>
              <h2 style={{ fontSize: '1.5rem', fontWeight: 800 }}>FERQORA Core (Self-Hosted)</h2>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 10 }}>
                <span className="fq-mono" style={{ fontSize: '2.4rem', fontWeight: 800 }}>$0</span>
                <span style={{ color: 'var(--fq-text-secondary)', fontSize: '0.9rem' }}>
                  {isVi ? '/ mãi mãi · 0% phí GMV · không giới hạn SKU' : '/ forever · 0% GMV tax · zero SKU caps'}
                </span>
              </div>
              <p style={{ fontSize: '0.88rem', color: 'var(--fq-text-secondary)' }}>
                {isVi
                  ? 'Full mã nguồn 23 Rust crates, 32 migrations PostgreSQL 16, Admin SPA, Storefront SSR, CLI, SDKs và MCP server.'
                  : 'Full source access to all 23 Rust crates, 32 PostgreSQL 16 migrations, Admin SPA, Storefront SSR, CLI, SDKs, and MCP server.'}
              </p>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 6 }}>
                <a
                  href={SITE_CONFIG.githubUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="fq-btn fq-btn-primary"
                >
                  <span>{dict.common.viewOnGithub}</span>
                  <ArrowUpRight size={15} aria-hidden="true" />
                </a>
                <Link to={`${to('/')}#self-host`} className="fq-btn fq-btn-secondary">
                  <span>{isVi ? 'Xem hướng dẫn cài đặt' : 'Self-Host Quickstart'}</span>
                </Link>
              </div>
            </div>

            <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
              {[
                isVi ? 'Đầy đủ lõi thương mại: Catalog, Bundles, Multi-WH, Checkout ACID' : 'Full commerce core: Catalog, Bundles, Multi-WH, ACID Checkout',
                isVi ? 'Đầy đủ Enterprise v2.0: B2B Quotes, POS, WASM, SSO/SCIM, SIEM' : 'Full Enterprise v2.0: B2B Quotes, POS, WASM, SSO/SCIM, SIEM',
                isVi ? 'Đầy đủ VN/SEA: VietQR, VNPay/MoMo/ZaloPay, GHN/GHTK, NĐ 70' : 'Full VN/SEA suite: VietQR, VNPay/MoMo/ZaloPay, GHN/GHTK, Decree 70',
                isVi ? 'Sao lưu mã hóa AEAD envelope v2 & mirror Alpine bất biến' : 'AEAD encrypted backup envelope v2 & reproducible Alpine mirror',
              ].map((line) => (
                <li key={line} style={{ display: 'flex', alignItems: 'flex-start', gap: 9, fontSize: '0.88rem' }}>
                  <Check size={16} color="#047857" aria-hidden="true" style={{ flexShrink: 0, marginTop: 3 }} />
                  <span>{line}</span>
                </li>
              ))}
            </ul>
          </div>

          {/* 4 Planned Cloud Tiers (Coming Soon) */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
              <div>
                <div className="fq-eyebrow">FERQORA CLOUD · {dict.common.comingSoon.toUpperCase()}</div>
                <h2 className="fq-section-title">
                  {isVi ? 'Các gói Cloud quản trị dự kiến (0% GMV Tax)' : 'Planned Managed Cloud Tiers (0% GMV Tax)'}
                </h2>
              </div>
              <span className="fq-pill fq-pill-warn">
                <Cloud size={13} aria-hidden="true" />
                {isVi ? 'Chưa mở bán · Chỉ nhận đăng ký Waitlist' : 'Not yet commercially active · Waitlist only'}
              </span>
            </div>

            <div className="fq-hairline-grid fq-grid-4">
              {PLANNED_CLOUD_TIERS.map((tier) => (
                <div
                  key={tier.id}
                  className="fq-hairline-cell"
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    gap: 20,
                    background: tier.featured ? '#FAFDFB' : 'var(--fq-bg-surface)',
                  }}
                >
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                      <h3 style={{ fontSize: '1.1rem', fontWeight: 750 }}>{tier.name}</h3>
                      <span className="fq-soon-tag">{dict.common.comingSoon}</span>
                    </div>
                    <div className="fq-mono" style={{ fontSize: '1.15rem', fontWeight: 700, color: 'var(--fq-brand-primary)' }}>
                      {isVi ? 'Giá công bố khi ra mắt' : 'TBA at Launch'}
                    </div>
                    <div className="fq-mono" style={{ fontSize: '0.73rem', color: 'var(--fq-text-secondary)' }}>
                      {tier.gmvFee} GMV · {tier.isolation}
                    </div>
                    <p style={{ fontSize: '0.84rem', color: 'var(--fq-text-secondary)' }}>
                      {tier.summary[locale]}
                    </p>
                    <ul style={{ listStyle: 'none', padding: 0, margin: '4px 0 0', display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {tier.highlights[locale].map((h) => (
                        <li key={h} style={{ display: 'flex', alignItems: 'flex-start', gap: 7, fontSize: '0.82rem' }}>
                          <Check size={14} color="#047857" aria-hidden="true" style={{ flexShrink: 0, marginTop: 3 }} />
                          <span>{h}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <a
                    href="#pricing-waitlist"
                    onClick={() => setSelectedTier(tier.id)}
                    className={`fq-btn fq-btn-sm ${tier.featured ? 'fq-btn-primary' : 'fq-btn-secondary'}`}
                    style={{ width: '100%' }}
                  >
                    {isVi ? `Đăng ký chờ gói ${tier.name}` : `Notify me for ${tier.name}`}
                  </a>
                </div>
              ))}
            </div>
          </div>

          {/* Matrix */}
          <div className="fq-table-wrap">
            <table className="fq-table">
              <thead>
                <tr>
                  <th>{isVi ? 'So sánh nhanh' : 'Comparison'}</th>
                  <th>FERQORA Core ($0)</th>
                  <th>FERQORA Cloud ({dict.common.comingSoon})</th>
                </tr>
              </thead>
              <tbody>
                {COMMUNITY_VS_CLOUD_MATRIX.map((row) => (
                  <tr key={row.feature.en}>
                    <td style={{ fontWeight: 600 }}>{row.feature[locale]}</td>
                    <td>{row.community[locale]}</td>
                    <td style={{ color: 'var(--fq-text-secondary)' }}>{row.cloud[locale]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Waitlist & FAQ */}
      <section id="pricing-waitlist" className="fq-section fq-section-canvas">
        <div className="fq-container fq-split">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div className="fq-eyebrow">FAQ</div>
            <h2 className="fq-section-title">
              {isVi ? 'Câu hỏi thường gặp về Open Source & Cloud' : 'Frequently asked questions'}
            </h2>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 4 }}>
              {faqs.map((item) => (
                <div key={item.q} className="fq-card" style={{ padding: 18 }}>
                  <h3 style={{ fontSize: '0.95rem', fontWeight: 700 }}>{item.q}</h3>
                  <p style={{ fontSize: '0.85rem', color: 'var(--fq-text-secondary)', marginTop: 6 }}>{item.a}</p>
                </div>
              ))}
            </div>
          </div>

          <WaitlistForm key={selectedTier} defaultTier={selectedTier} />
        </div>
      </section>
    </>
  );
};
