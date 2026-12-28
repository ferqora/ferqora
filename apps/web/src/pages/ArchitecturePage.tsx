import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Database, Lock, ShieldCheck, Zap } from 'lucide-react';
import { localizeRoute, VERIFIED_METRICS } from '../config/site';
import { useDocumentMeta, useWebI18n } from '../i18n';

const LAYERS = [
  {
    layer: 'Apps & Binaries',
    crates: ['apps/api (Axum 0.8)', 'apps/worker (SKIP LOCKED)', 'apps/cli (ferqora)', 'apps/admin', 'apps/storefront'],
  },
  {
    layer: 'L4 · Orchestration',
    crates: ['ferqora-checkout (ACID commit, quote_fingerprint, FOR UPDATE locks)'],
  },
  {
    layer: 'L3 · Lifecycle & Control',
    crates: ['ferqora-orders', 'ferqora-cloud-control-plane', 'ferqora-migrator'],
  },
  {
    layer: 'L2 · Execution Engines',
    crates: ['ferqora-payment', 'ferqora-shipping', 'ferqora-tax', 'ferqora-promotion', 'ferqora-cart', 'ferqora-extension (WASM)'],
  },
  {
    layer: 'L1 · Core Domains',
    crates: ['ferqora-store', 'ferqora-identity', 'ferqora-customer', 'ferqora-catalog', 'ferqora-pricing', 'ferqora-inventory', 'ferqora-content'],
  },
  {
    layer: 'L0 · Invariant Kernel',
    crates: ['ferqora-foundation (Money i64, AEAD FQMF2, Migrations v1..v32)', 'ferqora-observability (Audit, SIEM, Analytics)'],
  },
] as const;

export const ArchitecturePage: React.FC = () => {
  const { locale, isVi } = useWebI18n();
  const to = (route: string) => localizeRoute(route, locale);

  useDocumentMeta(
    isVi ? 'Kiến trúc Lõi Rust | FERQORA' : 'Rust Core Architecture & Financial Invariants | FERQORA',
    isVi
      ? 'Kiến trúc modular monolith 5 tầng không vòng lặp, tiền tệ số nguyên i64, khóa tồn kho tất định và số đo PG16 thực tế.'
      : 'Acyclic 5-layer Rust modular monolith, integer i64 accounting, deterministic inventory locking, and measured PG16 benchmarks.'
  );

  return (
    <>
      <section className="fq-section fq-section-canvas fq-grid-pattern">
        <div className="fq-container" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div className="fq-eyebrow">{isVi ? 'KIẾN TRÚC LÕI RUST' : 'CLEAN-ROOM RUST ARCHITECTURE'}</div>
          <h1 className="fq-page-title" style={{ maxWidth: '22ch' }}>
            {isVi
              ? 'Tài chính chuẩn xác trước tốc độ thô. An toàn bộ nhớ từ gốc.'
              : 'Financial correctness first. Memory safety by construction.'}
          </h1>
          <p className="fq-lead">
            {isVi
              ? `FERQORA áp dụng kiến trúc modular monolith biên dịch ra 2 binary Rust duy nhất (API + Worker) trên PostgreSQL 16 với #![forbid(unsafe_code)] toàn workspace (${VERIFIED_METRICS.unsafeBlocks} khối unsafe) và đồ thị phụ thuộc DAG được CI xác minh tự động.`
              : `FERQORA is a modular monolith compiling into a single Rust API binary and Rust background worker backed by PostgreSQL 16, enforcing #![forbid(unsafe_code)] workspace-wide (${VERIFIED_METRICS.unsafeBlocks} unsafe blocks) and CI-verified acyclic crate boundaries.`}
          </p>
        </div>
      </section>

      {/* Acyclic Crate DAG Visual */}
      <section className="fq-section fq-section-surface">
        <div className="fq-container" style={{ display: 'flex', flexDirection: 'column', gap: 28 }}>
          <div>
            <div className="fq-eyebrow">ACYCLIC WORKSPACE DAG (tests/contract/validate_dag.py)</div>
            <h2 className="fq-section-title">
              {isVi ? 'Sơ đồ phân tầng L0 → L4 → Apps (23 Workspace Crates)' : 'Layered Dependency Graph L0 → L4 → Apps (23 Workspace Crates)'}
            </h2>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {LAYERS.map((row, idx) => (
              <div
                key={row.layer}
                className="fq-card"
                style={{
                  padding: '18px 22px',
                  display: 'grid',
                  gridTemplateColumns: 'minmax(180px, 240px) minmax(0, 1fr)',
                  gap: 16,
                  alignItems: 'center',
                  background: idx === LAYERS.length - 1 ? 'var(--fq-bg-obsidian)' : 'var(--fq-bg-surface)',
                  color: idx === LAYERS.length - 1 ? 'var(--fq-text-on-dark)' : 'var(--fq-text-primary)',
                  borderColor: idx === LAYERS.length - 1 ? 'var(--fq-border-dark)' : 'var(--fq-border-subtle)',
                }}
              >
                <div
                  className="fq-mono"
                  style={{
                    fontSize: '0.78rem',
                    fontWeight: 700,
                    color: idx === LAYERS.length - 1 ? 'var(--fq-brand-mint)' : 'var(--fq-brand-primary)',
                  }}
                >
                  {row.layer}
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  {row.crates.map((c) => (
                    <span
                      key={c}
                      className="fq-mono"
                      style={{
                        fontSize: '0.76rem',
                        padding: '4px 10px',
                        borderRadius: 7,
                        background: idx === LAYERS.length - 1 ? '#162126' : 'var(--fq-bg-canvas)',
                        border: `1px solid ${idx === LAYERS.length - 1 ? '#2A3940' : 'var(--fq-border-subtle)'}`,
                      }}
                    >
                      {c}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Non-Negotiable Financial & Concurrency Invariants */}
      <section className="fq-section fq-section-canvas">
        <div className="fq-container" style={{ display: 'flex', flexDirection: 'column', gap: 28 }}>
          <div>
            <div className="fq-eyebrow">{isVi ? 'BẤT BIẾN KỸ THUẬT KHÔNG THỎA HIỆP' : 'NON-NEGOTIABLE INVARIANTS'}</div>
            <h2 className="fq-section-title">
              {isVi ? 'Được thực thi ở cả Rust Type System lẫn PostgreSQL Trigger.' : 'Enforced simultaneously in Rust types and PostgreSQL triggers.'}
            </h2>
          </div>

          <div className="fq-hairline-grid fq-grid-2">
            <div className="fq-hairline-cell" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <Database size={20} color="#047857" aria-hidden="true" />
              <h3 style={{ fontSize: '1.1rem', fontWeight: 700 }}>
                {isVi ? 'Tiền tệ Số nguyên i64 & Phân bổ i128' : 'Zero-Float i64 Money & i128 Pro-Ration'}
              </h3>
              <p style={{ fontSize: '0.88rem', color: 'var(--fq-text-secondary)' }}>
                {isVi
                  ? 'Cấm hoàn toàn f32/f64 cho tiền tệ. Mọi giá trị lưu bằng minor units theo bảng ISO 4217 đóng băng (0 thập phân với VND/JPY, 2 với USD/EUR, 3 với BHD/KWD).'
                  : 'Zero f32/f64 for monetary math. All amounts store integer minor units validated against a frozen ISO 4217 table (0 decimals for VND/JPY, 2 for USD/EUR, 3 for BHD/KWD).'}
              </p>
            </div>
            <div className="fq-hairline-cell" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <Lock size={20} color="#047857" aria-hidden="true" />
              <h3 style={{ fontSize: '1.1rem', fontWeight: 700 }}>
                {isVi ? 'Khóa Tồn kho Tất định & Chống Deadlock' : 'Deterministic Lock Ordering & Zero Oversells'}
              </h3>
              <p style={{ fontSize: '0.88rem', color: 'var(--fq-text-secondary)' }}>
                {isVi
                  ? 'Mọi giao dịch checkout khóa dòng inventory_balances theo đúng thứ tự ORDER BY variant_id ASC, location_id ASC FOR UPDATE, loại bỏ deadlock và bảo đảm 0 oversell dưới tải đồng thời.'
                  : 'Every checkout locks inventory_balances strictly in ORDER BY variant_id ASC, location_id ASC FOR UPDATE order, eliminating deadlocks and guaranteeing 0 oversells under contention.'}
              </p>
            </div>
            <div className="fq-hairline-cell" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <ShieldCheck size={20} color="#047857" aria-hidden="true" />
              <h3 style={{ fontSize: '1.1rem', fontWeight: 700 }}>
                {isVi ? 'Ảnh chụp Đơn hàng Bất biến & Trần Hoàn tiền' : 'Immutable Order Snapshots & Refund Ceilings'}
              </h3>
              <p style={{ fontSize: '0.88rem', color: 'var(--fq-text-secondary)' }}>
                {isVi
                  ? 'Trigger PostgreSQL chặn UPDATE/DELETE trên order_lines đã đặt và khóa payment_intents để tổng hoàn tiền cộng dồn không bao giờ vượt số tiền đã thu.'
                  : 'PostgreSQL triggers block UPDATE/DELETE on placed order_lines and enforce cumulative active refunds <= captured_amount_minor even under concurrent refund races.'}
              </p>
            </div>
            <div className="fq-hairline-cell" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <Zap size={20} color="#047857" aria-hidden="true" />
              <h3 style={{ fontSize: '1.1rem', fontWeight: 700 }}>
                {isVi ? 'Outbox Giao dịch & Cách ly Đa cửa hàng' : 'Transactional Outbox & Multi-Tenant FKs'}
              </h3>
              <p style={{ fontSize: '0.88rem', color: 'var(--fq-text-secondary)' }}>
                {isVi
                  ? 'Mọi khóa ngoại dùng cặp khóa phức hợp (store_id, id) ngăn truy cập chéo tenant ở tầng DB; Worker xử lý outbox & email bằng FOR UPDATE SKIP LOCKED.'
                  : 'Composite (store_id, id) foreign keys enforce tenant isolation directly in PostgreSQL; the background worker dispatches webhooks and email via FOR UPDATE SKIP LOCKED.'}
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Measured PG16 Benchmarks */}
      <section className="fq-section fq-section-obsidian">
        <div className="fq-container" style={{ display: 'flex', flexDirection: 'column', gap: 28 }}>
          <div>
            <div className="fq-eyebrow">MEASURED RELEASE BENCHMARKS (scripts/benchmark_v1_kpi.py)</div>
            <h2 className="fq-section-title">
              {isVi ? 'Số đo thực tế trên bản release PostgreSQL 16.' : 'Measured KPIs on live PostgreSQL 16 release binaries.'}
            </h2>
          </div>

          <div className="fq-table-wrap" style={{ background: 'var(--fq-bg-obsidian-surface)', borderColor: 'var(--fq-border-dark)' }}>
            <table className="fq-table" style={{ color: 'var(--fq-text-on-dark)' }}>
              <thead>
                <tr>
                  <th style={{ background: '#080E10', color: 'var(--fq-text-muted-dark)', borderColor: 'var(--fq-border-dark)' }}>Benchmark</th>
                  <th style={{ background: '#080E10', color: 'var(--fq-text-muted-dark)', borderColor: 'var(--fq-border-dark)' }}>Measured Result</th>
                  <th style={{ background: '#080E10', color: 'var(--fq-text-muted-dark)', borderColor: 'var(--fq-border-dark)' }}>Production Gate</th>
                  <th style={{ background: '#080E10', color: 'var(--fq-text-muted-dark)', borderColor: 'var(--fq-border-dark)' }}>Status</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td style={{ borderColor: 'var(--fq-border-dark)' }}>Storefront Catalog Read (p50 / p95)</td>
                  <td className="fq-mono" style={{ borderColor: 'var(--fq-border-dark)', color: 'var(--fq-brand-mint)' }}>{VERIFIED_METRICS.readP50Ms} / {VERIFIED_METRICS.readP95Ms}</td>
                  <td className="fq-mono" style={{ borderColor: 'var(--fq-border-dark)' }}>&le; 150 ms p95</td>
                  <td style={{ borderColor: 'var(--fq-border-dark)' }}><span className="fq-pill fq-pill-dark">PASS</span></td>
                </tr>
                <tr>
                  <td style={{ borderColor: 'var(--fq-border-dark)' }}>Checkout Confirm ACID Commit (p50 / p95)</td>
                  <td className="fq-mono" style={{ borderColor: 'var(--fq-border-dark)', color: 'var(--fq-brand-mint)' }}>{VERIFIED_METRICS.checkoutConfirmP50Ms} / {VERIFIED_METRICS.checkoutConfirmP95Ms}</td>
                  <td className="fq-mono" style={{ borderColor: 'var(--fq-border-dark)' }}>&le; 350 ms p95</td>
                  <td style={{ borderColor: 'var(--fq-border-dark)' }}><span className="fq-pill fq-pill-dark">PASS</span></td>
                </tr>
                <tr>
                  <td style={{ borderColor: 'var(--fq-border-dark)' }}>Concurrent Last-Stock Contention Drill</td>
                  <td className="fq-mono" style={{ borderColor: 'var(--fq-border-dark)', color: 'var(--fq-brand-mint)' }}>5/5 confirmed · 20/20 rejected · {VERIFIED_METRICS.oversellsInContentionDrill} oversells</td>
                  <td className="fq-mono" style={{ borderColor: 'var(--fq-border-dark)' }}>0 oversells</td>
                  <td style={{ borderColor: 'var(--fq-border-dark)' }}><span className="fq-pill fq-pill-dark">PASS</span></td>
                </tr>
                <tr>
                  <td style={{ borderColor: 'var(--fq-border-dark)' }}>Unsafe Rust &amp; Copyleft Dependency Scan</td>
                  <td className="fq-mono" style={{ borderColor: 'var(--fq-border-dark)', color: 'var(--fq-brand-mint)' }}>0 unsafe · 0 copyleft violations</td>
                  <td className="fq-mono" style={{ borderColor: 'var(--fq-border-dark)' }}>0 tolerance</td>
                  <td style={{ borderColor: 'var(--fq-border-dark)' }}><span className="fq-pill fq-pill-dark">PASS</span></td>
                </tr>
              </tbody>
            </table>
          </div>

          <div>
            <Link to={to('/security')} className="fq-btn fq-btn-dark-signal">
              <span>{isVi ? 'Xem Trung tâm Bảo mật & Tin cậy' : 'Inspect Security & Trust Center'}</span>
              <ArrowRight size={15} aria-hidden="true" />
            </Link>
          </div>
        </div>
      </section>
    </>
  );
};
