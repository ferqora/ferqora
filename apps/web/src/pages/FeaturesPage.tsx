import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Layers, LayoutGrid, Store } from 'lucide-react';
import { localizeRoute, VERIFIED_METRICS } from '../config/site';
import { WORKSPACE_MODULES, type ModuleCategory } from '../config/modules';
import { useDocumentMeta, useWebI18n } from '../i18n';

const CATEGORIES: readonly { readonly id: 'all' | ModuleCategory; readonly label: { readonly en: string; readonly vi: string } }[] = [
  { id: 'all', label: { en: 'All Modules', vi: 'Tất cả Mô-đun' } },
  { id: 'core', label: { en: 'Core Commerce', vi: 'Thương mại Cốt lõi' } },
  { id: 'finance', label: { en: 'Financial & Pricing', vi: 'Tài chính & Định giá' } },
  { id: 'operations', label: { en: 'Inventory & Orders', vi: 'Tồn kho & Đơn hàng' } },
  { id: 'vn_sea', label: { en: 'Vietnam & SEA', vi: 'Việt Nam & ĐNA' } },
  { id: 'enterprise', label: { en: 'Enterprise & Cloud', vi: 'Doanh nghiệp & Cloud' } },
  { id: 'extensibility', label: { en: 'WASM & Migration', vi: 'WASM & Di trú' } },
];

export const FeaturesPage: React.FC = () => {
  const { locale, isVi } = useWebI18n();
  const [filter, setFilter] = useState<'all' | ModuleCategory>('all');
  const to = (route: string) => localizeRoute(route, locale);

  useDocumentMeta(
    isVi ? 'Mô-đun Thương mại | FERQORA' : 'Commerce Modules & Features | FERQORA',
    isVi
      ? 'Khám phá toàn bộ 23 Rust workspace crates, Merchant Admin SPA và Storefront SSR của FERQORA.'
      : 'Explore all 23 Rust workspace crates, Merchant Admin SPA, and SSR Storefront built into FERQORA.'
  );

  const visible =
    filter === 'all'
      ? WORKSPACE_MODULES
      : WORKSPACE_MODULES.filter((m) => m.category === filter);

  return (
    <>
      <section className="fq-section fq-section-canvas fq-grid-pattern">
        <div className="fq-container" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div className="fq-eyebrow">{isVi ? 'NỀN TẢNG MÔ-ĐUN HÓA' : 'MODULAR PLATFORM'}</div>
          <h1 className="fq-page-title" style={{ maxWidth: '22ch' }}>
            {isVi
              ? 'Toàn bộ mô-đun thương mại. Một lõi Rust duy nhất.'
              : 'Every commerce module. One disciplined Rust core.'}
          </h1>
          <p className="fq-lead">
            {isVi
              ? `FERQORA bao gồm ${VERIFIED_METRICS.rustWorkspaceCrates} workspace crates (${VERIFIED_METRICS.domainLibraryCrates} thư viện domain + API, Worker, CLI) kèm Merchant Admin SPA và Storefront SSR, tất cả mở hoàn toàn dưới giấy phép Apache-2.0.`
              : `FERQORA ships ${VERIFIED_METRICS.rustWorkspaceCrates} Rust workspace crates (${VERIFIED_METRICS.domainLibraryCrates} domain libraries + API, Worker, CLI) paired with a React Merchant Admin SPA and SSR Storefront under Apache-2.0.`}
          </p>
        </div>
      </section>

      <section className="fq-section fq-section-surface">
        <div className="fq-container" style={{ display: 'flex', flexDirection: 'column', gap: 28 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }} role="tablist" aria-label="Module categories">
            {CATEGORIES.map((cat) => (
              <button
                key={cat.id}
                type="button"
                role="tab"
                aria-selected={filter === cat.id}
                onClick={() => setFilter(cat.id)}
                className={`fq-btn fq-btn-sm ${filter === cat.id ? 'fq-btn-obsidian' : 'fq-btn-secondary'}`}
              >
                {cat.label[locale]}
              </button>
            ))}
          </div>

          <div className="fq-hairline-grid fq-grid-3">
            {visible.map((mod) => (
              <article key={mod.crate} className="fq-hairline-cell" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 16 }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <span className="fq-mono" style={{ fontSize: '0.76rem', fontWeight: 700, color: 'var(--fq-brand-primary)' }}>
                      {mod.crate}
                    </span>
                    <span className="fq-pill fq-pill-neutral">{mod.layer}</span>
                  </div>
                  <h2 style={{ fontSize: '1.05rem', fontWeight: 700 }}>{mod.title[locale]}</h2>
                  <p style={{ fontSize: '0.87rem', color: 'var(--fq-text-secondary)' }}>
                    {mod.description[locale]}
                  </p>
                </div>
                <div className="fq-mono" style={{ fontSize: '0.75rem', paddingTop: 12, borderTop: '1px solid var(--fq-border-subtle)' }}>
                  ✓ {mod.guarantee[locale]}
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* First-Party Frontend Applications */}
      <section id="apps" className="fq-section fq-section-canvas">
        <div className="fq-container" style={{ display: 'flex', flexDirection: 'column', gap: 28 }}>
          <div>
            <div className="fq-eyebrow">{isVi ? 'ỨNG DỤNG GIAO DIỆN ĐỒNG BỘ' : 'FIRST-PARTY APPLICATIONS'}</div>
            <h2 className="fq-section-title">
              {isVi ? 'Admin Console & Storefront SSR sẵn sàng vận hành ngay.' : 'Production Admin Console & SSR Storefront out of the box.'}
            </h2>
          </div>

          <div className="fq-hairline-grid fq-grid-2">
            <div className="fq-hairline-cell" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <LayoutGrid size={22} color="#047857" aria-hidden="true" />
              <h3 style={{ fontSize: '1.2rem', fontWeight: 750 }}>FERQORA Admin (apps/admin)</h3>
              <p style={{ fontSize: '0.9rem', color: 'var(--fq-text-secondary)' }}>
                {isVi
                  ? 'Bảng điều khiển React + TypeScript mật độ cao: trình hướng dẫn 6 bước, quản lý đơn hàng/hoàn tiền có step-up MFA, POS Terminal, trung tâm vận hành VN/SEA, Trợ lý AI tuân thủ RBAC và trình sửa Theme kéo-thả.'
                  : 'High-density React + TypeScript operations console featuring a 6-step onboarding wizard, step-up MFA refund controls, POS Terminal, VN/SEA Hub, RBAC-bound AI Assistant, and visual drag-and-drop Theme Studio.'}
              </p>
              <div className="fq-mono" style={{ fontSize: '0.78rem', color: 'var(--fq-brand-primary)' }}>
                WCAG 2.2 AA/AAA · Self-Hosted EN/VI Fonts · Zero External CDN
              </div>
            </div>

            <div className="fq-hairline-cell" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <Store size={22} color="#047857" aria-hidden="true" />
              <h3 style={{ fontSize: '1.2rem', fontWeight: 750 }}>FERQORA Storefront SSR (apps/storefront)</h3>
              <p style={{ fontSize: '0.9rem', color: 'var(--fq-text-secondary)' }}>
                {isVi
                  ? 'Cửa hàng đa giao diện (Dawn, Atelier, Pulse, Botanica) kèm máy chủ SSR Node 24 tự động chèn SEO, OpenGraph, hreflang và JSON-LD, checkout 1 trang chống stale quote, hỗ trợ Stripe, VietQR, VNPay, MoMo, ZaloPay & SEA QR.'
                  : 'Multi-theme storefront (Dawn, Atelier, Pulse, Botanica) with a Node 24 SSR server injecting live SEO, OpenGraph, hreflang, and JSON-LD, plus single-page checkout supporting Stripe, VietQR, VNPay, MoMo, ZaloPay, and SEA QR.'}
              </p>
              <div className="fq-mono" style={{ fontSize: '0.78rem', color: 'var(--fq-brand-primary)' }}>
                4 Curated Presets · JSON-LD @graph · Deterministic Quote Hash
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
            <Link to={to('/architecture')} className="fq-btn fq-btn-primary">
              <Layers size={15} aria-hidden="true" />
              <span>{isVi ? 'Xem kiến trúc lõi Rust' : 'Inspect Rust Core Architecture'}</span>
              <ArrowRight size={15} aria-hidden="true" />
            </Link>
            <Link to={to('/developers')} className="fq-btn fq-btn-secondary">
              <span>{isVi ? 'Xem tài liệu SDK & MCP' : 'Explore SDKs & MCP Server'}</span>
            </Link>
          </div>
        </div>
      </section>
    </>
  );
};
