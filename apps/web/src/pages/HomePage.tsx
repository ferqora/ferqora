import React from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  Cloud,
  Cpu,
  Globe2,
  Layers,
  LayoutDashboard,
  Lock,
  Server,
  ShieldCheck,
  Sparkles,
  Store,
  Terminal,
} from 'lucide-react';
import { localizeRoute, SITE_CONFIG, VERIFIED_METRICS } from '../config/site';
import { COMMUNITY_VS_CLOUD_MATRIX } from '../config/pricing';
import { WORKSPACE_MODULES } from '../config/modules';
import { useDocumentMeta, useWebI18n } from '../i18n';
import { CodeWindow, TerminalCopyBar, type CodeTabItem } from '../components/CodeWindow';
import { WaitlistForm } from '../components/WaitlistForm';
import { useRuntimeDemoLinks } from './DemoPage';

const HERO_TABS: readonly CodeTabItem[] = [
  {
    id: 'sdk',
    label: '@ferqora/sdk',
    filename: 'checkout.ts: Authoritative Quote & Idempotent Commit',
    code: `import { FerqoraClient } from '@ferqora/sdk';

const client = new FerqoraClient({
  baseUrl: 'https://api.your-store.example',
  publishableKey: process.env.FERQORA_PUBLISHABLE_KEY,
});

// 1. Server calculates i64 minor units & SHA-256 quote_fingerprint
const cart = await client.createCart('VND', 'vi-VN');
await client.addCartLine(cart.id, variantId, 2, cart.cart_token);

const session = await client.quoteCheckout({
  cart_id: cart.id,
  currency: 'VND',
  shipping_address: { country_code: 'VN', city: 'Ho Chi Minh City' },
}, cart.cart_token);

// 2. Atomic FOR UPDATE inventory lock + Idempotency-Key commit
const order = await client.confirmCheckout(
  session.id,
  { quote_fingerprint: session.quote_fingerprint, payment_method: 'vietqr' },
  crypto.randomUUID(),
  cart.cart_token
);`,
  },
  {
    id: 'rust',
    label: 'Rust Core',
    filename: 'crates/ferqora-foundation: Zero-Float Money & Invariants',
    code: `// Workspace-wide lint in Cargo.toml:
// [workspace.lints.rust]
// unsafe_code = "forbid"

// Integer-only Money (i64 minor units + i128 pro-rata distribution)
// - VND / JPY / KRW -> 0 decimals (minor_units = 0)
// - USD / EUR / GBP -> 2 decimals (minor_units = 2)
// - BHD / KWD / OMR -> 3 decimals (minor_units = 3)
//
// Deterministic row locking in ferqora-checkout:
//   SELECT on_hand, reserved, allocated
//   FROM inventory_balances
//   WHERE store_id = $1
//   ORDER BY variant_id ASC, location_id ASC
//   FOR UPDATE;
//
// Verified on PostgreSQL 16 (release build):
//   Catalog Read p95     : 34.69 ms  (gate <= 150 ms)
//   Checkout Confirm p95 : 259.91 ms (gate <= 350 ms)
//   50-way Contention    : 0 deadlocks, 0 oversells`,
  },
  {
    id: 'mcp',
    label: 'MCP AI Server',
    filename: 'packages/mcp-server: 14 Live RBAC-Enforced AI Tools',
    code: `{
  "mcpServers": {
    "ferqora": {
      "command": "node",
      "args": ["packages/mcp-server/src/server.mjs"],
      "env": {
        "FERQORA_API_URL": "http://127.0.0.1:8080/api/v1",
        "FERQORA_STAFF_TOKEN": "<scoped-staff-bearer-token>"
      }
    }
  }
}

// Exposed stdio JSON-RPC 2.0 tools (zero mock data):
// list_orders · get_order · create_draft_order · convert_draft_order
// generate_vietqr · list_cod_reconciliations · check_cod_risk
// list_products · push_marketplace_inventory · list_ui_widgets`,
  },
  {
    id: 'cli',
    label: 'CLI & Migrator',
    filename: 'apps/cli: Operations, Migration & Cloud Exit',
    code: `# Apply all 33 reversible PostgreSQL 16 migrations
ferqora migrate

# Verify live database, secrets entropy, and worker queues
ferqora doctor --api-url http://127.0.0.1:8080/readyz

# Financial-reconciled import from legacy CSV or ERP exports
ferqora migrate-import --platform standard_csv --store-slug flagship --input orders.csv

# Encrypted AEAD backup (ferqora.backup.envelope.v2)
ferqora backup --output ./backups/store.fqbak

# Portable exit from future FERQORA Cloud to self-hosted Docker Compose
ferqora cloud exit-export --store-slug flagship --region ap-southeast`,
  },
];

export const HomePage: React.FC = () => {
  const { locale, dict, isVi } = useWebI18n();
  const demoLinks = useRuntimeDemoLinks();
  const to = (route: string) => localizeRoute(route, locale);

  useDocumentMeta(dict.meta.siteTitle, dict.meta.defaultDescription);

  const featuredModules = WORKSPACE_MODULES.slice(0, 6);

  return (
    <>
      {/* 1. EDITORIAL HERO */}
      <section className="fq-section fq-section-canvas fq-grid-pattern" style={{ paddingTop: 64, paddingBottom: 76 }}>
        <div className="fq-container">
          <div className="fq-hero-grid">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
              <div>
                <Link to={to('/cloud')} className="fq-pill fq-pill-emerald">
                  <span
                    style={{
                      width: 7,
                      height: 7,
                      borderRadius: '50%',
                      background: 'var(--fq-brand-primary)',
                    }}
                  />
                  <span>{dict.home.announcement}</span>
                  <ArrowRight size={13} aria-hidden="true" />
                </Link>
              </div>

              <h1 className="fq-hero-title">
                {dict.home.heroTitle}{' '}
                <span style={{ color: 'var(--fq-brand-primary)' }}>{dict.home.heroTitleAccent}</span>
              </h1>

              <p className="fq-lead">{dict.home.heroLead}</p>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
                <Link
                  to={to('/demo')}
                  className="fq-btn fq-btn-primary"
                  data-testid="hero-live-demo-cta"
                >
                  <Sparkles size={16} aria-hidden="true" />
                  <span>{dict.common.viewDemo}</span>
                </Link>
                <a href="#self-host" className="fq-btn fq-btn-obsidian">
                  <Terminal size={16} aria-hidden="true" />
                  <span>{dict.home.heroPrimaryCta}</span>
                </a>
                <Link to={to('/cloud')} className="fq-btn fq-btn-secondary">
                  <Cloud size={16} aria-hidden="true" />
                  <span>{dict.home.heroSecondaryCta}</span>
                </Link>
                <a
                  href={SITE_CONFIG.githubUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="fq-btn fq-btn-secondary"
                >
                  <span>{dict.common.viewOnGithub}</span>
                  <ArrowUpRight size={15} aria-hidden="true" />
                </a>
              </div>

              <TerminalCopyBar command="git clone https://github.com/ferqora/ferqora.git && docker compose -f docker-compose.quickstart.yml up -d" />

              <p className="fq-mono" style={{ fontSize: '0.75rem', color: 'var(--fq-text-secondary)' }}>
                {dict.home.heroCaption}
              </p>
            </div>

            <div>
              <CodeWindow tabs={HERO_TABS} ariaLabel="FERQORA core technical examples" />
            </div>
          </div>
        </div>
      </section>

      {/* 2. VERIFIED ENGINEERING PROOF STRIP */}
      <section className="fq-section fq-section-surface" style={{ padding: '44px 0' }}>
        <div className="fq-container">
          <div className="fq-hairline-grid fq-grid-4">
            <div className="fq-hairline-cell">
              <div className="fq-mono" style={{ fontSize: '1.85rem', fontWeight: 800, color: 'var(--fq-text-primary)' }}>
                {VERIFIED_METRICS.rustWorkspaceCrates}
              </div>
              <div style={{ fontWeight: 650, fontSize: '0.9rem', marginTop: 4 }}>{dict.home.proof.cratesLabel}</div>
              <div style={{ fontSize: '0.8rem', color: 'var(--fq-text-secondary)', marginTop: 4 }}>{dict.home.proof.cratesSub}</div>
            </div>
            <div className="fq-hairline-cell">
              <div className="fq-mono" style={{ fontSize: '1.85rem', fontWeight: 800, color: 'var(--fq-text-primary)' }}>
                {VERIFIED_METRICS.openApiOperations}
              </div>
              <div style={{ fontWeight: 650, fontSize: '0.9rem', marginTop: 4 }}>{dict.home.proof.apiLabel}</div>
              <div style={{ fontSize: '0.8rem', color: 'var(--fq-text-secondary)', marginTop: 4 }}>{dict.home.proof.apiSub}</div>
            </div>
            <div className="fq-hairline-cell">
              <div className="fq-mono" style={{ fontSize: '1.85rem', fontWeight: 800, color: 'var(--fq-brand-primary)' }}>
                {VERIFIED_METRICS.readP95Ms}
              </div>
              <div style={{ fontWeight: 650, fontSize: '0.9rem', marginTop: 4 }}>{dict.home.proof.latencyLabel}</div>
              <div style={{ fontSize: '0.8rem', color: 'var(--fq-text-secondary)', marginTop: 4 }}>{dict.home.proof.latencySub}</div>
            </div>
            <div className="fq-hairline-cell">
              <div className="fq-mono" style={{ fontSize: '1.85rem', fontWeight: 800, color: 'var(--fq-text-primary)' }}>
                {VERIFIED_METRICS.license}
              </div>
              <div style={{ fontWeight: 650, fontSize: '0.9rem', marginTop: 4 }}>{dict.home.proof.licenseLabel}</div>
              <div style={{ fontSize: '0.8rem', color: 'var(--fq-text-secondary)', marginTop: 4 }}>{dict.home.proof.licenseSub}</div>
            </div>
          </div>
        </div>
      </section>

      {/* 2B. INTERACTIVE LIVE DEMO BANNER (STOREFRONT + ADMIN) */}
      <section className="fq-section fq-section-canvas" style={{ padding: '44px 0' }} data-testid="home-demo-strip">
        <div className="fq-container">
          <div
            className="fq-card"
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 20,
              padding: 28,
            }}
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxWidth: '58ch' }}>
              <span className="fq-pill fq-pill-emerald" style={{ width: 'fit-content' }}>
                <Sparkles size={13} aria-hidden="true" />
                <span>{isVi ? 'LIVE DEMO · POSTGRESQL 16 THẬT' : 'LIVE SANDBOX · REAL POSTGRESQL 16'}</span>
              </span>
              <h2 style={{ fontSize: '1.35rem', fontWeight: 800 }}>
                {isVi
                  ? 'Trải nghiệm trực tiếp Storefront & Merchant Admin chuẩn production'
                  : 'Explore the live production Storefront & Merchant Admin'}
              </h2>
              <p style={{ fontSize: '0.88rem', color: 'var(--fq-text-secondary)', margin: 0 }}>
                {isVi
                  ? 'Thử đặt hàng, đăng nhập tài khoản khách hàng, chuyển đổi 4 giao diện hoặc vào bảng điều khiển Admin chỉ với 1 chạm (dữ liệu thật, không mock).'
                  : 'Test real checkout, the Customer Account Portal, 4 storefront theme presets, or launch the Merchant Admin dashboard in 1 click (zero mock data).'}
              </p>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
              <a
                href={demoLinks.storefrontUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="fq-btn fq-btn-primary fq-btn-sm"
              >
                <Store size={15} aria-hidden="true" />
                <span>{isVi ? 'Storefront Demo' : 'Storefront Demo'}</span>
                <ArrowUpRight size={14} aria-hidden="true" />
              </a>
              <a
                href={`${demoLinks.adminUrl}/login?demo=1`}
                target="_blank"
                rel="noopener noreferrer"
                className="fq-btn fq-btn-obsidian fq-btn-sm"
              >
                <LayoutDashboard size={15} aria-hidden="true" />
                <span>{isVi ? 'Admin Demo (1 chạm)' : 'Admin Demo (1-Click)'}</span>
                <ArrowUpRight size={14} aria-hidden="true" />
              </a>
              <Link to={to('/demo')} className="fq-btn fq-btn-secondary fq-btn-sm">
                <span>{isVi ? 'Hướng dẫn & Tài khoản Demo' : 'Credentials & Guide'}</span>
                <ArrowRight size={14} aria-hidden="true" />
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* 3. MODULAR COMMERCE CORE BENTO GRID */}
      <section className="fq-section fq-section-surface">
        <div className="fq-container" style={{ display: 'flex', flexDirection: 'column', gap: 36 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', justifyContent: 'space-between', gap: 16 }}>
            <div>
              <div className="fq-eyebrow">{dict.home.modulesEyebrow}</div>
              <h2 className="fq-section-title">{dict.home.modulesTitle}</h2>
              <p className="fq-lead" style={{ marginTop: 12 }}>{dict.home.modulesLead}</p>
            </div>
            <Link to={to('/features')} className="fq-btn fq-btn-secondary">
              <span>{dict.home.modulesCta}</span>
              <ArrowRight size={15} aria-hidden="true" />
            </Link>
          </div>

          <div className="fq-hairline-grid fq-grid-3">
            {featuredModules.map((mod) => (
              <div key={mod.crate} className="fq-hairline-cell" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 16 }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <span className="fq-mono" style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--fq-brand-primary)' }}>
                      {mod.crate}
                    </span>
                    <span className="fq-pill fq-pill-neutral">{mod.layer}</span>
                  </div>
                  <h3 style={{ fontSize: '1.05rem', fontWeight: 700 }}>{mod.title[locale]}</h3>
                  <p style={{ fontSize: '0.875rem', color: 'var(--fq-text-secondary)', lineHeight: 1.6 }}>
                    {mod.description[locale]}
                  </p>
                </div>
                <div
                  className="fq-mono"
                  style={{
                    fontSize: '0.75rem',
                    paddingTop: 12,
                    borderTop: '1px solid var(--fq-border-subtle)',
                    color: 'var(--fq-text-primary)',
                  }}
                >
                  ✓ {mod.guarantee[locale]}
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 4. DEVELOPER-FIRST SPLIT */}
      <section className="fq-section fq-section-canvas">
        <div className="fq-container fq-split">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            <div className="fq-eyebrow">{dict.home.devEyebrow}</div>
            <h2 className="fq-section-title">{dict.home.devTitle}</h2>
            <p className="fq-lead">{dict.home.devLead}</p>
            <ul style={{ listStyle: 'none', padding: 0, margin: '8px 0 0', display: 'flex', flexDirection: 'column', gap: 12 }}>
              {dict.home.devBullets.map((item) => (
                <li key={item} style={{ display: 'flex', alignItems: 'flex-start', gap: 10, fontSize: '0.9rem' }}>
                  <Check size={17} color="#047857" aria-hidden="true" style={{ flexShrink: 0, marginTop: 3 }} />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, marginTop: 8 }}>
              <Link to={to('/developers')} className="fq-btn fq-btn-primary">
                <span>{dict.home.devCta}</span>
                <ArrowRight size={15} aria-hidden="true" />
              </Link>
              <Link to={to('/architecture')} className="fq-btn fq-btn-secondary">
                <Layers size={15} aria-hidden="true" />
                <span>{dict.common.exploreArchitecture}</span>
              </Link>
            </div>
          </div>

          <div className="fq-card" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span className="fq-mono" style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--fq-brand-primary)' }}>
                CONTRACT-FIRST ECOSYSTEM
              </span>
              <span className="fq-pill fq-pill-emerald">100% Parity</span>
            </div>
            <div className="fq-hairline-grid fq-grid-2">
              <div className="fq-hairline-cell" style={{ padding: 18 }}>
                <Cpu size={18} color="#047857" aria-hidden="true" />
                <div style={{ fontWeight: 700, marginTop: 8 }}>@ferqora/sdk</div>
                <p style={{ fontSize: '0.8rem', color: 'var(--fq-text-secondary)', marginTop: 4 }}>
                  {isVi ? 'SDK TypeScript đầy đủ kiểu khớp 383 OpenAPI ops & ISO 4217.' : 'Strict TypeScript SDK covering 383 OpenAPI ops & ISO 4217.'}
                </p>
              </div>
              <div className="fq-hairline-cell" style={{ padding: 18 }}>
                <Terminal size={18} color="#047857" aria-hidden="true" />
                <div style={{ fontWeight: 700, marginTop: 8 }}>@ferqora/mcp-server</div>
                <p style={{ fontSize: '0.8rem', color: 'var(--fq-text-secondary)', marginTop: 4 }}>
                  {isVi ? '14 công cụ AI JSON-RPC 2.0 kết nối trực tiếp API RBAC.' : '14 live JSON-RPC 2.0 AI tools bound to staff RBAC tokens.'}
                </p>
              </div>
              <div className="fq-hairline-cell" style={{ padding: 18 }}>
                <ShieldCheck size={18} color="#047857" aria-hidden="true" />
                <div style={{ fontWeight: 700, marginTop: 8 }}>WASM Policy Hooks</div>
                <p style={{ fontSize: '0.8rem', color: 'var(--fq-text-secondary)', marginTop: 4 }}>
                  {isVi ? 'Máy ảo WASM thuần Rust giới hạn fuel, bộ nhớ ≤ 16 MiB.' : 'Pure-Rust fuel-bounded WASM MVP interpreter, <= 16 MiB RAM.'}
                </p>
              </div>
              <div className="fq-hairline-cell" style={{ padding: 18 }}>
                <Server size={18} color="#047857" aria-hidden="true" />
                <div style={{ fontWeight: 700, marginTop: 8 }}>@ferqora/ui &amp; Themes</div>
                <p style={{ fontSize: '0.8rem', color: 'var(--fq-text-secondary)', marginTop: 4 }}>
                  {isVi ? 'WCAG 2.2 AA/AAA token Sovereign Emerald & 4 preset Storefront.' : 'WCAG 2.2 AA/AAA Sovereign Emerald tokens & 4 Storefront presets.'}
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 5. GLOBAL ENTERPRISE × VIETNAM & SEA */}
      <section className="fq-section fq-section-surface">
        <div className="fq-container" style={{ display: 'flex', flexDirection: 'column', gap: 36 }}>
          <div>
            <div className="fq-eyebrow">{dict.home.regionalEyebrow}</div>
            <h2 className="fq-section-title">{dict.home.regionalTitle}</h2>
            <p className="fq-lead" style={{ marginTop: 12 }}>{dict.home.regionalLead}</p>
          </div>

          <div className="fq-hairline-grid fq-grid-2">
            <div className="fq-hairline-cell" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 20 }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <Globe2 size={20} color="#047857" aria-hidden="true" />
                  <h3 style={{ fontSize: '1.2rem', fontWeight: 750 }}>{dict.home.globalCardTitle}</h3>
                </div>
                <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {dict.home.globalCardBullets.map((b) => (
                    <li key={b} style={{ display: 'flex', alignItems: 'flex-start', gap: 9, fontSize: '0.88rem', color: 'var(--fq-text-secondary)' }}>
                      <Check size={16} color="#047857" aria-hidden="true" style={{ flexShrink: 0, marginTop: 3 }} />
                      <span>{b}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <div>
                <Link to={to('/solutions/enterprise')} className="fq-btn fq-btn-secondary fq-btn-sm">
                  <span>{dict.nav.solutionItems.enterpriseTitle}</span>
                  <ArrowRight size={14} aria-hidden="true" />
                </Link>
              </div>
            </div>

            <div className="fq-hairline-cell" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 20 }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <Lock size={20} color="#047857" aria-hidden="true" />
                  <h3 style={{ fontSize: '1.2rem', fontWeight: 750 }}>{dict.home.vnSeaCardTitle}</h3>
                </div>
                <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {dict.home.vnSeaCardBullets.map((b) => (
                    <li key={b} style={{ display: 'flex', alignItems: 'flex-start', gap: 9, fontSize: '0.88rem', color: 'var(--fq-text-secondary)' }}>
                      <Check size={16} color="#047857" aria-hidden="true" style={{ flexShrink: 0, marginTop: 3 }} />
                      <span>{b}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <div>
                <Link to={to('/solutions/vn-sea')} className="fq-btn fq-btn-secondary fq-btn-sm">
                  <span>{dict.nav.solutionItems.vnSeaTitle}</span>
                  <ArrowRight size={14} aria-hidden="true" />
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 6. SELF-HOST IN MINUTES (DARK LEDGER OBSIDIAN BAND) */}
      <section id="self-host" className="fq-section fq-section-obsidian fq-grid-pattern-dark">
        <div className="fq-container" style={{ display: 'flex', flexDirection: 'column', gap: 36 }}>
          <div>
            <div className="fq-eyebrow">{dict.home.selfHostEyebrow}</div>
            <h2 className="fq-section-title">{dict.home.selfHostTitle}</h2>
            <p className="fq-lead" style={{ marginTop: 12 }}>{dict.home.selfHostLead}</p>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 18 }}>
            {dict.home.selfHostSteps.map((s) => (
              <div key={s.step} className="fq-card-dark" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 16 }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <span className="fq-pill fq-pill-dark" style={{ width: 'fit-content' }}>STEP {s.step}</span>
                  <h3 style={{ fontSize: '1.08rem', fontWeight: 700 }}>{s.title}</h3>
                  <p style={{ fontSize: '0.85rem', color: 'var(--fq-text-muted-dark)' }}>{s.detail}</p>
                </div>
                <pre
                  className="fq-mono"
                  style={{
                    margin: 0,
                    padding: '12px 14px',
                    borderRadius: 10,
                    background: '#060A0C',
                    border: '1px solid var(--fq-border-dark)',
                    fontSize: '0.74rem',
                    color: '#A7F3D0',
                    overflowX: 'auto',
                  }}
                >
                  <code>{s.cmd}</code>
                </pre>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 7. FERQORA CLOUD HORIZON (COMING SOON + REAL WAITLIST) */}
      <section className="fq-section fq-section-canvas">
        <div className="fq-container fq-split">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            <div className="fq-eyebrow">{dict.home.cloudEyebrow}</div>
            <h2 className="fq-section-title">{dict.home.cloudTitle}</h2>
            <p className="fq-lead">{dict.home.cloudLead}</p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 6 }}>
              {dict.home.cloudPillars.map((p) => (
                <div key={p.title} className="fq-card" style={{ padding: 18 }}>
                  <div style={{ fontWeight: 700, fontSize: '0.95rem' }}>{p.title}</div>
                  <p style={{ fontSize: '0.84rem', color: 'var(--fq-text-secondary)', marginTop: 4 }}>{p.desc}</p>
                </div>
              ))}
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, marginTop: 4 }}>
              <Link to={to('/cloud')} className="fq-btn fq-btn-secondary">
                <span>{dict.common.exploreCloud}</span>
                <ArrowRight size={15} aria-hidden="true" />
              </Link>
              <Link to={to('/pricing')} className="fq-btn fq-btn-secondary">
                <span>{dict.common.viewPricing}</span>
              </Link>
            </div>
          </div>

          <div>
            <WaitlistForm defaultTier="growth" />
          </div>
        </div>
      </section>

      {/* 8. COMMUNITY VS CLOUD TRANSPARENT MATRIX */}
      <section className="fq-section fq-section-surface">
        <div className="fq-container" style={{ display: 'flex', flexDirection: 'column', gap: 28 }}>
          <div>
            <div className="fq-eyebrow">{dict.home.compareEyebrow}</div>
            <h2 className="fq-section-title">{dict.home.compareTitle}</h2>
            <p className="fq-lead" style={{ marginTop: 10 }}>{dict.home.compareLead}</p>
          </div>

          <div className="fq-table-wrap">
            <table className="fq-table">
              <thead>
                <tr>
                  <th>{isVi ? 'Hạng mục' : 'Capability'}</th>
                  <th>FERQORA Core ({dict.common.selfHostedAvailable})</th>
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

      {/* 9. FINAL CTA */}
      <section className="fq-section fq-section-obsidian">
        <div className="fq-container" style={{ textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 18 }}>
          <span className="fq-pill fq-pill-dark">{VERIFIED_METRICS.license} · {VERIFIED_METRICS.releaseTrack}</span>
          <h2 className="fq-section-title" style={{ maxWidth: '24ch' }}>{dict.home.finalTitle}</h2>
          <p className="fq-lead" style={{ maxWidth: '52ch' }}>{dict.home.finalLead}</p>
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 12, marginTop: 6 }}>
            <a
              href={SITE_CONFIG.githubUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="fq-btn fq-btn-dark-signal"
            >
              <span>{dict.common.viewOnGithub}</span>
              <ArrowUpRight size={15} aria-hidden="true" />
            </a>
            <Link to={to('/architecture')} className="fq-btn fq-btn-dark-outline">
              <span>{dict.common.exploreArchitecture}</span>
            </Link>
            <Link to={to('/cloud')} className="fq-btn fq-btn-dark-outline">
              <span>{dict.common.joinWaitlist}</span>
            </Link>
          </div>
        </div>
      </section>
    </>
  );
};
