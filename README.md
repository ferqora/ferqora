<p align="left">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="packages/ui/brand/ferqora-lockup-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="packages/ui/brand/ferqora-lockup-light.svg" />
    <img alt="FERQORA" src="packages/ui/brand/ferqora-lockup-light.svg" height="44" />
  </picture>
</p>

# FERQORA: The Open Commerce Platform (Self-Hosted Community Edition)

- **Repository:** [github.com/ferqora/ferqora](https://github.com/ferqora/ferqora)
- **Website:** [ferqora.app](https://ferqora.app)
- **License:** Apache-2.0 (see [LICENSE](LICENSE) and [NOTICE](NOTICE))
- **Release Track:** Engineering Preview (`v2.0.0-preview.1`, **Source-Only / Unsigned**; external legal, QSA, pilot, and signing gates `M1.5` and `M4.5` remain `EXTERNAL_GATE_PENDING`)
- **Core Stack:** Rust (`MSRV 1.89.0`, `23` workspace crates, `#![forbid(unsafe_code)]`, Axum + Tokio + SQLx) · PostgreSQL 16 (Schema `v33`) · React + TypeScript Admin SPA, Storefront SSR & Web SSG · Typed TypeScript SDKs (`@ferqora/sdk`, `@ferqora/ui`, `@ferqora/theme-sdk`, `@ferqora/extension-sdk`, `@ferqora/mcp-server`)

> **Operating Model & Preview Notice:** FERQORA Self-Hosted Community Edition is open-source commerce software operated directly by each merchant or operator on their own infrastructure. Each merchant remains the sole Seller of Record and brings their own payment processor account (BYO Stripe, manual payment methods, or VN/SEA payment rails). This initial Community Preview is **source-only and unsigned**: pre-built public GHCR container images and cryptographically signed releases are not yet published.

---

## Quick Start (Self-Hosted & Local Development)

See the complete, step-by-step **[Self-Hosted Community Edition Guide](docs/38-self-hosted-community-edition-guide.md)**, **[Public Demo Deployment Guide](docs/43-public-demo-deployment-guide.md)**, and **[Developer Setup & Operations Guide](docs/13-developer-setup-and-operations.md)**.

### 1. Local Development (Rust + PostgreSQL 16 + Frontends)

```bash
# Clone the repository
git clone https://github.com/ferqora/ferqora.git
cd ./ferqora

# Start a local PostgreSQL 16 instance and apply all migrations (v1..v33)
export DATABASE_URL="postgres://postgres:postgres@127.0.0.1:5432/ferqora"
cargo run --locked --bin ferqora -- migrate

# Run the full Rust workspace test suite
cargo test --workspace -- --test-threads=1

# Build and test TypeScript packages and Frontends (Node.js >= 20; Node 22/24 recommended)
npm run build:frontend
npm run test:frontend
```

### 2. Reproducible Self-Hosted Container Build (Portable Immutable APK Mirror)

FERQORA production Dockerfiles intentionally block rolling upstream Alpine CDN fetches (`dl-cdn.alpinelinux.org`) and require an explicit, pinned `APK_REPOSITORY_BASE` verified against official Alpine RSA keys and [deploy/compose/apk-mirror-manifest.json](deploy/compose/apk-mirror-manifest.json).

Operators without an external mirror can bootstrap a verified local immutable mirror in two commands:

```bash
# Step 1: Bootstrap & cryptographically verify all 84 pinned dual-arch Alpine artifacts locally
python3 scripts/bootstrap_local_apk_mirror.py fetch-and-verify \
  --out-dir ./local-apk-mirror \
  --upstream-base https://dl-cdn.alpinelinux.org/alpine

# Step 2: Serve the verified read-only local mirror (fail-closed, manifest-allowlisted)
python3 scripts/bootstrap_local_apk_mirror.py serve \
  --mirror-dir ./local-apk-mirror \
  --host 127.0.0.1 --port 18080
```

Then build with `APK_REPOSITORY_BASE="http://host.docker.internal:18080"` (or supply your own operator-hosted immutable HTTPS mirror URL). Full instructions, TLS reverse proxy setup, encrypted backups (`ferqora.backup.envelope.v2`), restore, upgrade, and rollback runbooks are in [docs/38-self-hosted-community-edition-guide.md](docs/38-self-hosted-community-edition-guide.md).

---

## Feature Support Matrix & Known Limitations

| Area | Status Today (Self-Hosted Community Edition) | Notes / Known Limitations |
|---|---|---|
| Core Commerce Engine (`apps/api`, `apps/worker`) | **Supported (Local/Self-Hosted)** | `23` Rust crates (`0` `unsafe` blocks), `302` OpenAPI paths / `383` operations (`100%` route parity), read-only bounded GraphQL v2, `SKIP LOCKED` worker, integer-only `Money` (`i64`), multi-tenant `(store_id, id)` isolation, atomic multi-WH & bundle inventory, refund ceiling triggers |
| Customer Portal & Full Commerce Suite (`v33`) | **Supported (Local/Self-Hosted)** | Customer auth & Account Portal (orders, saved addresses, wishlist, store credit), Admin CRM & groups, Sales Channels & API Keys, Team/RBAC/Invites/Sessions, CMS Pages, Collections, Variant CRUD, Promotion Campaigns, Order Claims/Notes/Timeline, Atomic Inventory Transfers, Shipping Profiles |
| Vietnam & SEA Commerce Suite (`v29..v33`) | **Supported (Local/Self-Hosted)** | Full EN/VI Admin & Storefront, Draft Orders, Order Edits & Exchanges, VietQR & SEA QR, VNPay/MoMo/ZaloPay/PayPal adapters, GHN/GHTK/Viettel Post + K80/A5/A6 labels, COD reconciliation, Zalo ZNS, POS Terminal, Shopee/TikTok/Lazada sync, VN Decree 70 & Peppol UBL e-invoicing |
| Enterprise Commerce (`v2.0`, Migrations `0024..0033`) | **Supported (Local/Self-Hosted)** | B2B organizations, Net terms & quotes, composite bundles, sandboxed WASM policy hooks, POS register/offline sync, reconciled CSV/ERP `migrate-import`, OIDC/PKCE SSO + instant SCIM revocation, `FQMF2` SIEM NDJSON export |
| Cloud Cell Control Plane & Ecosystem (`v2.0` Waves 4-5) | **Tooling & Verification Supported; SaaS Commercial Gates Pending** | `ferqora-cloud-control-plane`, `deploy/cloud/` templates, `ferqora cloud` CLI (`cell-plan`, `verify-pitr`, `support-grant`, `exit-export`), Ed25519 registry pipeline & LTS audit scripts (`M4.5` legal/QSA/cohort activation `EXTERNAL_GATE_PENDING`) |
| Auth, Staff RBAC & TOTP MFA | **Supported (Local/Self-Hosted)** | Argon2id password hashing, TOTP MFA, session management, step-up MFA, audit logging (`ferqora-identity`) |
| Admin SPA, Storefront SSR, Web SSG & SDKs | **Supported (Local/Self-Hosted)** | React + Vite (`WCAG 2.2 AA/AAA` verified Sovereign Emerald tokens), Storefront SEO SSR (`apps/storefront/server.mjs`), `@ferqora/sdk`, `@ferqora/ui`, `@ferqora/theme-sdk`, `@ferqora/extension-sdk`, 14-tool `@ferqora/mcp-server` |
| Payments (Manual, BYO Stripe & Regional Rails) | **Test Mode Verified; Live Requires Operator Setup** | Stripe Test Mode verified; merchants operate their own processor accounts & PCI DSS v4.0.1 SAQ A compliance |
| Encrypted Backups & Restore | **Supported (Local CLI / Envelope v2)** | AEAD encrypted backup wrapper (`ferqora.backup.envelope.v2`), schema `v1..v33` up/down migrations |
| Public Pre-Built GHCR Images & Signed Releases | **Not Yet Published (Roadmap)** | Build locally from source; keyless Sigstore/Rekor signing & public GHCR publication await separate release governance |
| Hosted Multi-Tenant SaaS & Commercial Country Activation | **Not Active (Roadmap)** | All 249 ISO markets remain `pending_review` (`0` commercially activated) |

---

## Documentation & Architecture Map

| Path | Description |
|---|---|
| [docs/43-public-demo-deployment-guide.md](docs/43-public-demo-deployment-guide.md) | Public demo stack deployment (`docker-compose.demo.yml`), hourly reset loop & opt-in sandbox login |
| [docs/41-lts-lifecycle-and-ecosystem-registry.md](docs/41-lts-lifecycle-and-ecosystem-registry.md) | Wave 5 Ecosystem Ed25519 registry pipeline, `1.x`/`2.x` LTS lifecycle & 12-month `/api/v1/*` deprecation policy |
| [docs/40-cloud-legal-dpa-and-pci-readiness.md](docs/40-cloud-legal-dpa-and-pci-readiness.md) | Wave 4 FERQORA Cloud billing isolation, DPA/ToS checklist & PCI DSS v4.0.1 SAQ A gate ledger |
| [docs/39-master-production-roadmap.md](docs/39-master-production-roadmap.md) | Master 5-Wave Production Roadmap (`Community GA` -> `Community v1.1` -> `Enterprise v2.0` -> `FERQORA Cloud` -> `Ecosystem & LTS`) |
| [docs/38-self-hosted-community-edition-guide.md](docs/38-self-hosted-community-edition-guide.md) | Complete self-hosting, portable APK mirror, Docker Compose, TLS, backup/restore, upgrade/rollback & troubleshooting guide |
| [docs/13-developer-setup-and-operations.md](docs/13-developer-setup-and-operations.md) | Developer setup, environment variables, workspace DAG, migrations & worker runbook |
| [docs/00-gap-analysis-and-research.md](docs/00-gap-analysis-and-research.md) | Architecture gap analysis, comparative matrix & clean-room design ledger |
| [docs/01-product-prd.md](docs/01-product-prd.md) | Product requirements, personas, journeys & KPIs |
| [docs/02-architecture.md](docs/02-architecture.md) | Rust modular monolith topology, crate dependency DAG & checkout commit sequence |
| [docs/03-data-model.md](docs/03-data-model.md) | PostgreSQL 16 data model, composite `(store_id, id)` FKs, financial triggers & migrations |
| [docs/04-extensions-themes-ux.md](docs/04-extensions-themes-ux.md) | Out-of-process extension SDK contract, HMAC-SHA256 webhooks, SSRF guard & theme schemas |
| [docs/05-security-operations.md](docs/05-security-operations.md) | STRIDE threat model, OWASP ASVS controls, PCI boundary & PITR backup/restore runbook |
| [docs/06-saas-open-source.md](docs/06-saas-open-source.md) | Apache-2.0 + DCO 1.1 open-source governance model |
| [docs/07-testing-cicd.md](docs/07-testing-cicd.md) | 7-layer test pyramid & CI/CD security policy |
| [docs/08-decisions-and-open-questions.md](docs/08-decisions-and-open-questions.md) | Architecture Decision Records (`ADR-001` to `ADR-012`) |
| [docs/09-state-machines.md](docs/09-state-machines.md) | Formal state machines (`Checkout`, `InventoryReservation`, `PaymentIntent`, `Order`, `Refund`, `Fulfillment`, `Return`) |
| [docs/brand-guidelines.md](docs/brand-guidelines.md) | Sovereign Emerald brand identity guidelines, FQ Ledger Prism vector kit (`packages/ui/brand/`), WCAG 2.2 AA/AAA palette & EN/VI typography |
| [docs/10-design-system-and-wireframes.md](docs/10-design-system-and-wireframes.md) | 3-tier design tokens & WCAG 2.2 AA/AAA contrast verification |
| [docs/11-permissions-and-isolation.md](docs/11-permissions-and-isolation.md) | Staff RBAC permission matrix, step-up MFA & tenant isolation |
| [specs/openapi-v1.yaml](specs/openapi-v1.yaml) | OpenAPI 3.1.0 contract (302 paths, 383 operations) |
| [db/migrations/](db/migrations/) | Deterministic PostgreSQL 16 up/down migrations (`0001` to `0033`) |

---

## Community, Governance & Policies

- **License & Notices:** [LICENSE](LICENSE) · [NOTICE](NOTICE)
- **Contributing:** [CONTRIBUTING.md](CONTRIBUTING.md)
- **Code of Conduct:** [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)
- **Governance:** [GOVERNANCE.md](GOVERNANCE.md)
- **Security Policy:** [SECURITY.md](SECURITY.md)
- **Support & FAQ:** [SUPPORT.md](SUPPORT.md)
- **Changelog:** [CHANGELOG.md](CHANGELOG.md)
