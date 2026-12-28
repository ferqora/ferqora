import React from 'react';
import { CheckCircle2, Clock } from 'lucide-react';
import { SITE_CONFIG } from '../config/site';
import { useDocumentMeta, useWebI18n } from '../i18n';

export const RoadmapPage: React.FC = () => {
  const { isVi } = useWebI18n();

  useDocumentMeta(
    isVi ? 'Lộ trình Phát triển & Vòng đời LTS | FERQORA' : 'Master Production Roadmap & LTS Lifecycle | FERQORA',
    isVi
      ? 'Theo dõi 5 Wave phát triển của FERQORA (Community GA → v1.1 → Enterprise v2.0 → Cloud → Ecosystem & LTS) trực tiếp từ docs/39-master-production-roadmap.md.'
      : 'Track all 5 FERQORA waves (Community GA → v1.1 → Enterprise v2.0 → FERQORA Cloud → Ecosystem & LTS) synchronized with docs/39-master-production-roadmap.md.'
  );

  const waves = [
    {
      wave: 'Wave 1',
      title: isVi ? 'FERQORA Community Core & GA Readiness' : 'FERQORA Community Core & GA Readiness',
      status: 'CODE_COMPLETE_EXTERNAL_PENDING' as const,
      summary: isVi
        ? 'M1.1–M1.4 hoàn thành (Email giao dịch AEAD, Onboarding 6 bước, SEO JSON-LD, KPI benchmark PG16, CLI doctor & DR drill). M1.5 (GHCR ký số, 3 cửa hàng pilot 30 ngày, pentest độc lập) đang chờ cổng bên ngoài.'
        : 'M1.1–M1.4 complete (AEAD transactional email, 6-step onboarding, SEO JSON-LD, PG16 KPI benchmark, CLI doctor & DR drill). M1.5 external signed GHCR, 30-day pilot stores & pentest pending.',
    },
    {
      wave: 'Wave 2',
      title: isVi ? 'Community v1.1: Theme Studio, Đa kho & Phân tích' : 'Community v1.1: Theme Studio, Multi-WH & Analytics',
      status: 'DONE' as const,
      summary: isVi
        ? 'Trình chỉnh sửa section kéo-thả có rollback, định tuyến tồn kho đa kho chống deadlock, sổ cái Gift Card & Store Credit ghi sổ kép, nhập/xuất CSV 50k SKU và phân tích cohort/funnel.'
        : 'Drag-and-drop visual theme section editor with rollback, deadlock-free multi-warehouse routing, double-entry Gift Card & Store Credit ledgers, async bulk CSV, and cohort/funnel analytics.',
    },
    {
      wave: 'Wave 3',
      title: isVi ? 'Enterprise v2.0 & Bộ Công cụ Việt Nam / ĐNA' : 'Enterprise v2.0 & Vietnam / SEA Production Suite',
      status: 'DONE' as const,
      summary: isVi
        ? 'Tổ chức B2B/Net/Quotes, Combo nguyên tử, WASM sandbox thuần Rust, POS offline, GraphQL v2, công cụ di trú CSV/ERP đối soát, OIDC/SAML SSO + SCIM, VietQR/VNPay/MoMo/ZaloPay, GHN/GHTK, NĐ 70/Peppol, Shopee/TikTok & 14-tool MCP.'
        : 'B2B Organizations/Net/Quotes, atomic bundles, pure-Rust WASM sandbox, offline POS, bounded GraphQL v2, reconciled CSV/ERP migrator, OIDC/SAML SSO + SCIM, VN/SEA payments/carriers/Decree 70, and 14-tool MCP server.',
    },
    {
      wave: 'Wave 4',
      title: isVi ? 'FERQORA Cloud: Isolated Cell Control Plane (Coming Soon)' : 'FERQORA Cloud: Isolated Cell Control Plane (Coming Soon)',
      status: 'CODE_COMPLETE_EXTERNAL_PENDING' as const,
      summary: isVi
        ? 'M4.1–M4.4 hoàn thành trong mã nguồn (Cell planner, Auto-TLS, Canary auto-rollback, R2 WORM PITR, Support Grants ≤4h, 1-click exit-export). M4.5 (DPA/ToS pháp lý, PCI SAQ A QSA & kích hoạt quốc gia) đang chờ trước khi mở bán.'
        : 'M4.1–M4.4 implemented in code (cell planner, auto-TLS, canary auto-rollback, R2 WORM PITR, <=4h support grants, 1-click exit-export). M4.5 legal DPA/ToS, PCI QSA & country cohort activation pending.',
    },
    {
      wave: 'Wave 5',
      title: isVi ? 'Hệ sinh thái Ký số Ed25519 & Chính sách LTS 1.x / 2.x' : 'Ed25519 Ecosystem Registry & 1.x / 2.x LTS Policy',
      status: 'DONE' as const,
      summary: isVi
        ? 'Pipeline xác minh chữ ký Ed25519 cho extension/theme, kiểm tra tự động chính sách LTS và cam kết không phá vỡ /api/v1/* trong tối thiểu 12 tháng trước khi ngừng hỗ trợ.'
        : 'Automated Ed25519 package signing & verification pipeline, LTS branch lifecycle enforcement, and a 12-month /api/v1/* deprecation guarantee.',
    },
  ];

  return (
    <>
      <section className="fq-section fq-section-canvas fq-grid-pattern">
        <div className="fq-container" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div className="fq-eyebrow">{isVi ? 'LỘ TRÌNH & QUẢN TRỊ MÃ NGUỒN MỞ' : 'ROADMAP & OPEN GOVERNANCE'}</div>
          <h1 className="fq-page-title" style={{ maxWidth: '22ch' }}>
            {isVi
              ? 'Lộ trình 5 giai đoạn chuẩn Production & Cam kết LTS.'
              : '5-Wave Production Roadmap & 12-Month API Stability.'}
          </h1>
          <p className="fq-lead">
            {isVi
              ? 'Đồng bộ trực tiếp với tài liệu docs/39-master-production-roadmap.md và docs/41-lts-lifecycle-and-ecosystem-registry.md.'
              : 'Synchronized directly with docs/39-master-production-roadmap.md and docs/41-lts-lifecycle-and-ecosystem-registry.md.'}
          </p>
        </div>
      </section>

      <section className="fq-section fq-section-surface">
        <div className="fq-container" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          {waves.map((w) => (
            <article key={w.wave} className="fq-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <span className="fq-mono" style={{ fontWeight: 700, fontSize: '0.82rem', color: 'var(--fq-brand-primary)' }}>
                    {w.wave}
                  </span>
                  <h2 style={{ fontSize: '1.1rem', fontWeight: 750 }}>{w.title}</h2>
                </div>
                {w.status === 'DONE' ? (
                  <span className="fq-pill fq-pill-emerald">
                    <CheckCircle2 size={13} aria-hidden="true" />
                    DONE
                  </span>
                ) : (
                  <span className="fq-pill fq-pill-warn">
                    <Clock size={13} aria-hidden="true" />
                    {isVi ? 'CODE XONG · CHỜ CỔNG NGOÀI' : 'CODE COMPLETE · EXTERNAL GATES PENDING'}
                  </span>
                )}
              </div>
              <p style={{ fontSize: '0.88rem', color: 'var(--fq-text-secondary)' }}>{w.summary}</p>
            </article>
          ))}

          <div style={{ marginTop: 12 }}>
            <a
              href={`${SITE_CONFIG.githubDocsBase}/docs/39-master-production-roadmap.md`}
              target="_blank"
              rel="noopener noreferrer"
              className="fq-btn fq-btn-secondary"
            >
              {isVi ? 'Đọc toàn văn Roadmap trên GitHub ↗' : 'Read full Master Roadmap on GitHub ↗'}
            </a>
          </div>
        </div>
      </section>
    </>
  );
};
