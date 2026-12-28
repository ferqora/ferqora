import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, Bot, Code2, Cpu, Terminal } from 'lucide-react';
import { localizeRoute, SITE_CONFIG, VERIFIED_METRICS } from '../config/site';
import { REAL_MCP_TOOLS } from '../config/modules';
import { useDocumentMeta, useWebI18n } from '../i18n';
import { CodeWindow, type CodeTabItem } from '../components/CodeWindow';

const DEV_CODE_TABS: readonly CodeTabItem[] = [
  {
    id: 'graphql',
    label: 'GraphQL v2',
    filename: 'POST /api/v2/storefront/graphql: Bounded Read API (depth <= 8, complexity <= 64)',
    code: `query StorefrontCatalog($limit: Int = 12) {
  store {
    name
    defaultCurrency
  }
  products(limit: $limit) {
    id
    handle
    title
    variants {
      sku
      priceMinor
      currency
    }
  }
}`,
  },
  {
    id: 'wasm',
    label: 'WASM Policy Hook',
    filename: 'crates/ferqora-extension/src/wasm_sandbox.rs: Fuel-Bounded Sandboxed Policy',
    code: `// Registered via Admin Extensions API with SHA-256 verification:
// - Pure-Rust #![forbid(unsafe_code)] WASM MVP runtime
// - Strict fuel budget (aborts infinite loops deterministically)
// - Bounded linear memory <= 16 MiB
// - Zero host/WASI imports (fail-closed)
// - Structured JSON ABI: execute_wasm_policy_json(module, input)
//
// Example policy response returned to checkout / promotion evaluator:
{
  "allow": true,
  "reason_code": "B2B_TIER_VERIFIED",
  "discount_bps": 500
}`,
  },
  {
    id: 'webhook',
    label: 'HMAC Webhooks',
    filename: '@ferqora/extension-sdk: Verify Signed Out-of-Process Events',
    code: `import { verifyWebhookSignature } from '@ferqora/extension-sdk';

export async function handleOrderWebhook(req: Request) {
  const rawBody = await req.text();
  const signature = req.headers.get('x-ferqora-signature') ?? '';

  const valid = verifyWebhookSignature(
    rawBody,
    signature,
    process.env.FERQORA_WEBHOOK_SECRET!
  );
  if (!valid) return new Response('Invalid signature', { status: 401 });

  const event = JSON.parse(rawBody); // e.g. order.placed.v1
  return Response.json({ received: event.id });
}`,
  },
];

export const DevelopersPage: React.FC = () => {
  const { locale, isVi } = useWebI18n();
  const to = (route: string) => localizeRoute(route, locale);

  useDocumentMeta(
    isVi ? 'Hệ sinh thái Nhà phát triển | FERQORA' : 'Developer Ecosystem (APIs, SDKs, MCP & WASM) | FERQORA',
    isVi
      ? '297 OpenAPI 3.1 operations, GraphQL v2, TypeScript SDKs, 14 công cụ @ferqora/mcp-server và WASM sandbox thuần Rust.'
      : '297 OpenAPI 3.1 operations, bounded GraphQL v2, typed TypeScript SDKs, 14-tool @ferqora/mcp-server, and pure-Rust WASM hooks.'
  );

  return (
    <>
      <section className="fq-section fq-section-canvas fq-grid-pattern">
        <div className="fq-container" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div className="fq-eyebrow">{isVi ? 'HỆ SINH THÁI NHÀ PHÁT TRIỂN' : 'DEVELOPER ECOSYSTEM'}</div>
          <h1 className="fq-page-title" style={{ maxWidth: '22ch' }}>
            {isVi
              ? 'Hợp đồng API 100% đồng bộ. Mở rộng không phá vỡ lõi.'
              : '100% contract parity. Extend safely without forking core.'}
          </h1>
          <p className="fq-lead">
            {isVi
              ? `Toàn bộ ${VERIFIED_METRICS.openApiOperations} thao tác trên ${VERIFIED_METRICS.openApiPaths} đường dẫn OpenAPI 3.1 đều khớp 1:1 với bộ định tuyến Axum và @ferqora/sdk, được kiểm tra tự động trong CI.`
              : `Every one of ${VERIFIED_METRICS.openApiOperations} operations across ${VERIFIED_METRICS.openApiPaths} OpenAPI 3.1 paths is verified for 100% route parity across Axum and @ferqora/sdk in CI.`}
          </p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
            <a
              href={`${SITE_CONFIG.githubDocsBase}/specs/openapi-v1.yaml`}
              target="_blank"
              rel="noopener noreferrer"
              className="fq-btn fq-btn-primary"
            >
              <Code2 size={15} aria-hidden="true" />
              <span>OpenAPI 3.1 Contract ({VERIFIED_METRICS.openApiOperations} ops)</span>
              <ArrowUpRight size={14} aria-hidden="true" />
            </a>
            <Link to={to('/roadmap')} className="fq-btn fq-btn-secondary">
              <span>{isVi ? 'Xem chính sách LTS 12 tháng' : 'Read 12-Month Deprecation Policy'}</span>
            </Link>
          </div>
        </div>
      </section>

      {/* SDK Packages Grid */}
      <section className="fq-section fq-section-surface">
        <div className="fq-container" style={{ display: 'flex', flexDirection: 'column', gap: 28 }}>
          <div>
            <div className="fq-eyebrow">FIRST-PARTY PACKAGES (`packages/`)</div>
            <h2 className="fq-section-title">
              {isVi ? '5 gói TypeScript & UI sẵn sàng tích hợp.' : 'Five typed TypeScript & UI packages in the workspace.'}
            </h2>
          </div>

          <div className="fq-hairline-grid fq-grid-3">
            {[
              {
                name: '@ferqora/sdk',
                path: 'packages/sdk-ts',
                desc: isVi
                  ? 'Client đầy đủ kiểu cho Storefront, Admin, Integrations, bộ định dạng ISO 4217 và 4 preset giao diện.'
                  : 'Full Storefront, Admin, and Integrations TypeScript client with ISO 4217 currency registry and theme presets.',
              },
              {
                name: '@ferqora/ui',
                path: 'packages/ui',
                desc: isVi
                  ? 'Design Tokens Sovereign Emerald (Light & Dark), kiểm chứng WCAG 2.2 AA/AAA và bộ Master Vector Logo SVG.'
                  : 'Sovereign Emerald design tokens (Light & Dark), automated WCAG 2.2 AA/AAA verifier, and master vector SVG kit.',
              },
              {
                name: '@ferqora/theme-sdk',
                path: 'packages/theme-sdk',
                desc: isVi
                  ? 'JSON Schema xác thực manifest & cấu hình section cho trình chỉnh sửa giao diện kéo-thả.'
                  : 'Manifest & section JSON schemas powering visual drag-and-drop storefront theme packages.',
              },
              {
                name: '@ferqora/extension-sdk',
                path: 'packages/extension-sdk',
                desc: isVi
                  ? 'Xác thực chữ ký webhook HMAC-SHA256, manifest extension và client gọi API theo phạm vi quyền.'
                  : 'HMAC-SHA256 webhook verification, extension manifest validation, and scoped out-of-process API client.',
              },
              {
                name: '@ferqora/mcp-server',
                path: 'packages/mcp-server',
                desc: isVi
                  ? `Máy chủ Model Context Protocol (stdio JSON-RPC 2.0) gồm ${VERIFIED_METRICS.mcpTools} công cụ vận hành cửa hàng thật.`
                  : `Model Context Protocol server (stdio JSON-RPC 2.0) exposing ${VERIFIED_METRICS.mcpTools} live RBAC-enforced store tools.`,
              },
              {
                name: 'ferqora CLI',
                path: 'apps/cli',
                desc: isVi
                  ? 'Binary Rust vận hành migrate, doctor, backup/restore AEAD, migrate-import CSV/ERP và cloud exit-export.'
                  : 'Single Rust binary for migrate, doctor, AEAD backup/restore, legacy CSV/ERP import, and cloud exit-export.',
              },
            ].map((pkg) => (
              <div key={pkg.name} className="fq-hairline-cell" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <strong className="fq-mono" style={{ fontSize: '0.88rem', color: 'var(--fq-brand-primary)' }}>{pkg.name}</strong>
                  <span className="fq-mono" style={{ fontSize: '0.72rem', color: 'var(--fq-text-secondary)' }}>{pkg.path}</span>
                </div>
                <p style={{ fontSize: '0.86rem', color: 'var(--fq-text-secondary)' }}>{pkg.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* GraphQL, WASM & Webhooks */}
      <section id="extensibility" className="fq-section fq-section-canvas">
        <div className="fq-container fq-split">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div className="fq-eyebrow">{isVi ? 'MỞ RỘNG AN TOÀN' : 'SAFE EXTENSIBILITY'}</div>
            <h2 className="fq-section-title">
              {isVi ? 'GraphQL v2 giới hạn độ sâu, WASM không unsafe & Webhook chống SSRF.' : 'Bounded GraphQL v2, pure-Rust WASM, and SSRF-hardened webhooks.'}
            </h2>
            <p className="fq-lead">
              {isVi
                ? 'Không chạy mã plugin không tin cậy trực tiếp trong tiến trình API. Dùng Out-of-Process HMAC Webhooks cho tích hợp bất đồng bộ và WASM Sandbox giới hạn fuel cho quy tắc đồng bộ.'
                : 'Never run untrusted plugin code directly inside the commerce process. Combine out-of-process HMAC webhooks for async integrations with fuel-bounded WASM hooks for synchronous policy checks.'}
            </p>
            <div className="fq-card" style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: '0.9rem' }}>
                <Cpu size={17} color="#047857" aria-hidden="true" />
                <span>Ed25519 Signed Ecosystem Registry</span>
              </div>
              <p style={{ fontSize: '0.84rem', color: 'var(--fq-text-secondary)' }}>
                {isVi
                  ? 'Pipeline xác minh gói extension & theme kiểm tra SemVer, chống XSS, băm CONTENT_DIGEST.sha256 và chữ ký tách rời SIGNATURE.ed25519.'
                  : 'Automated verification pipeline enforcing SemVer 2.0.0, XSS guards, deterministic CONTENT_DIGEST.sha256, and detached SIGNATURE.ed25519 signatures.'}
              </p>
            </div>
          </div>

          <CodeWindow tabs={DEV_CODE_TABS} ariaLabel="GraphQL, WASM and Webhook examples" />
        </div>
      </section>

      {/* 14 Real MCP Server Tools */}
      <section className="fq-section fq-section-obsidian">
        <div className="fq-container" style={{ display: 'flex', flexDirection: 'column', gap: 28 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', justifyContent: 'space-between', gap: 16 }}>
            <div>
              <div className="fq-eyebrow">
                <Bot size={14} aria-hidden="true" style={{ display: 'inline', verticalAlign: '-2px', marginRight: 6 }} />
                @FERQORA/MCP-SERVER ({VERIFIED_METRICS.mcpTools} LIVE TOOLS)
              </div>
              <h2 className="fq-section-title">
                {isVi ? 'Kết nối AI Agent vào dữ liệu cửa hàng thật theo quyền RBAC.' : 'Connect AI agents to live store data with strict RBAC.'}
              </h2>
            </div>
            <span className="fq-pill fq-pill-dark">
              <Terminal size={13} aria-hidden="true" />
              MCP Protocol 2024-11-05 · Zero Mock Data
            </span>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 12 }}>
            {REAL_MCP_TOOLS.map((tool) => (
              <div key={tool.name} className="fq-card-dark" style={{ padding: 18 }}>
                <div className="fq-mono" style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--fq-brand-mint)' }}>
                  {tool.name}
                </div>
                <p style={{ fontSize: '0.8rem', color: 'var(--fq-text-muted-dark)', marginTop: 6 }}>
                  {tool.summary}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>
    </>
  );
};
