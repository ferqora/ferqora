# FERQORA Brand Identity Guidelines — Sovereign Emerald (v2.0)

- **Document ID:** `FERQORA-BRAND-01`
- **Status:** `PRODUCTION APPROVED`
- **Selected Direction:** **Option 01 — Sovereign Emerald (`FQ Ledger Prism`)**
- **Single Source of Truth:** `docs/brand-guidelines.md` → `packages/ui/tokens.json` → `packages/ui/src/tokens.ts` → `apps/admin` & `apps/storefront`

---

## 1. Brand Essence & Positioning

> **Tagline:** *Effortless to launch. Engineered for scale. Built with Rust. Open by default.*

- **Archetype:** *The Precision Architect* × *The Sovereign Engineer*.
- **Core Pillars:**
  1. **Financial Rigor:** Integer minor-unit accounting (`i64`), immutable snapshots, deterministic inventory locking.
  2. **Rust-Forged Speed:** Memory-safe, low-latency, crisp engineering restraint.
  3. **Open Sovereignty:** Apache-2.0 open core with zero mandatory cloud lock-in or third-party CDN leaks.
  4. **Global + SEA Fluency:** Native bilingual `en-US` and `vi-VN` typography, multi-currency (`USD`, `EUR`, `VND`), VietQR/VNPay/Stripe, and statutory e-invoicing.

---

## 2. Sub-Brand Architecture (Branded House)

| Surface | Canonical Name | Badge / Lockup |
|---|---|---|
| Parent Brand | **FERQORA** | Primary `FQ Ledger Prism` + `FERQORA` wordmark |
| Open-Source Core | **FERQORA Core** | Primary lockup + `CORE` mono pill |
| Managed SaaS | **FERQORA Cloud** | Primary lockup + `CLOUD` emerald pill |
| Merchant Console | **FERQORA Admin** | Primary lockup + `ADMIN` subtle pill |
| Reference Storefront | **FERQORA Storefront** | Merchant store brand takes front stage; *"Powered by FERQORA"* footer & checkout mark |
| CLI & SDKs | **FERQORA CLI** · `@ferqora/sdk` · `@ferqora/ui` · `@ferqora/mcp-server` | Dark-first developer precision |

---

## 3. Logo System — `FQ Ledger Prism`

### 3.1 Geometry & Symbolism
The **FQ Ledger Prism** (`viewBox="0 0 64 64"`) interlocks a 45° chamfered octagonal `Q` vessel around a cantilevered geometric `F` monolith, sealed at the bottom-right by a diagonal emerald ledger key. It represents atomic commits, sealed financial ledgers, and modular commerce crates.

### 3.2 Master Asset Inventory (`packages/ui/brand/`)
| File | Usage |
|---|---|
| `ferqora-mark.svg` | Light surfaces (docs, print, white headers) — `#0B1215` + `#047857` |
| `ferqora-mark-reversed.svg` | Dark surfaces (Admin topbar, CLI, dark mode) — `#FFFFFF` + `#10B981` |
| `ferqora-mark-mono.svg` | 1-bit monochrome (K80 thermal receipts, GHN/GHTK shipping labels, trademark filings) — `#000000` |
| `ferqora-lockup-light.svg` | Horizontal wordmark for light backgrounds (README light mode, docs) |
| `ferqora-lockup-dark.svg` | Horizontal wordmark for dark backgrounds (README dark mode, dark headers) |
| `ferqora-cloud-lockup-dark.svg` | Horizontal **FERQORA CLOUD** lockup for Cloud Control Plane & Enterprise decks |
| `favicon.svg` | Browser tab icon (`16px`–`64px`), rounded Ledger Obsidian `#0B1215` container |
| `og-card.svg` | `1200×630` OpenGraph & GitHub repository social preview card (vector) |
| `png/og-card.png` | `1200×630` Raster OpenGraph card for Facebook, Zalo, LinkedIn, X & GitHub |
| `png/app-icon-1024.png` · `png/app-icon-512.png` | High-resolution square app icons & organization avatars (`1024×1024`, `512×512`) |
| `png/apple-touch-icon.png` · `png/favicon-32x32.png` | iOS home screen icon (`180×180`) & raster browser favicon (`32×32`) |
| `png/ferqora-mark*-512.png` | Transparent `512×512` marks (`light`, `reversed`, `mono`) |
| `png/ferqora-*lockup*-2x.png` | Transparent retina horizontal lockups (`1056×224`, Cloud `1392×224`) |

### 3.3 Usage Rules
- **Minimum Size:** `16px × 16px` for icon mark (`favicon.svg`); `110px` width for horizontal lockup.
- **Clearspace:** Maintain at least `0.5×` icon height on all four sides.
- **Forbidden Modifications:** Never stretch/skew, never apply drop-shadows or rainbow gradients to the mark, never recolor the ledger seal with low-contrast pastels, and never place the dark mark on a dark background.

---

## 4. Verified Color Palette (WCAG 2.2 AA/AAA)

All token names strictly use the `--fq-*` namespace (zero third-party/competitor naming).

### 4.1 Light Mode Tokens (`:root`)
| Token | Name | Hex | Paired Against | Measured Contrast | Standard |
|---|---|---|---|---|---|
| `--fq-brand-primary` | Sovereign Emerald | `#047857` | `#FFFFFF` (`--fq-text-on-brand`) | **5.48 : 1** | WCAG AA |
| `--fq-brand-primary-hover` | Deep Vault Hover | `#065F46` | `#FFFFFF` (`--fq-text-on-brand`) | **7.68 : 1** | WCAG AAA |
| `--fq-text-primary` | Ledger Obsidian | `#0B1215` | `#FFFFFF` (`--fq-bg-surface`) | **18.89 : 1** | WCAG AAA |
| `--fq-bg-canvas` | Alabaster Canvas | `#F6F8F7` | `#0B1215` (`--fq-text-primary`) | **17.71 : 1** | WCAG AAA |
| `--fq-bg-sidebar` | Mist Rail | `#EDF1EF` | `#0B1215` (`--fq-text-primary`) | **16.58 : 1** | WCAG AAA |
| `--fq-bg-topbar` | Ledger Obsidian | `#0B1215` | `#E7EFEA` | **16.13 : 1** | WCAG AAA |
| `--fq-text-secondary` | Slate Ink Muted | `#4B5563` | `#FFFFFF` (`--fq-bg-surface`) | **7.56 : 1** | WCAG AAA |
| `--fq-border-subtle` | Hairline Sage | `#DCE4E0` | UI hairline / card boundary | — | Structural |
| `--fq-accent-amber` | Telemetry Amber | `#B45309` | `#FFFFFF` | **5.02 : 1** | WCAG AA |

### 4.2 Dark Mode Tokens (`[data-theme="dark"]`)
| Token | Name | Hex | Paired Against | Measured Contrast | Standard |
|---|---|---|---|---|---|
| `--fq-bg-canvas` | Obsidian Night | `#080D0F` | `#F1F5F3` (`--fq-text-primary`) | **17.77 : 1** | WCAG AAA |
| `--fq-bg-surface` | Vault Slate | `#10181B` | `#F1F5F3` (`--fq-text-primary`) | **16.34 : 1** | WCAG AAA |
| `--fq-brand-primary` | Emerald Signal | `#10B981` | `#052E16` (`--fq-text-on-brand`) | **5.88 : 1** | WCAG AA |
| `--fq-brand-accent` | Mint Signal | `#34D399` | `#0B1215` (`--fq-bg-sidebar`) | **9.83 : 1** | WCAG AAA |
| `--fq-text-secondary` | Muted Sage | `#94A39D` | `#10181B` (`--fq-bg-surface`) | **6.83 : 1** | WCAG AA |

### 4.3 Semantic Status Tokens (Light)
- **Success:** Background `#ECFDF5` / Text `#065F46` (**7.25 : 1 AAA**)
- **Warning:** Background `#FFFBEB` / Text `#92400E` (**6.65 : 1 AA**)
- **Danger:** Background `#FEF2F2` / Text `#991B1B` (**7.73 : 1 AAA**) · Solid `#B91C1C` on `#FFFFFF` (**6.47 : 1 AA**)

---

## 5. Typography System (Self-Hosted · Bilingual EN/VI)

FERQORA bundles self-hosted variable fonts (`latin` + `vietnamese` subsets via `@fontsource-variable/*`) so zero external font CDNs are contacted at runtime:

- **Display (`--fq-font-display`):** `'Plus Jakarta Sans Variable', 'Plus Jakarta Sans', 'Inter Variable', 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif`
- **UI & Body (`--fq-font-sans`):** `'Inter Variable', 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif`
- **Financial & Code (`--fq-font-mono`):** `'JetBrains Mono Variable', 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace`
- **Mandatory Financial Rule:** `font-variant-numeric: tabular-nums` on every price, tax line, inventory quantity, order ID (`#FQ-*`), and cryptographic `quote_hash`.

---

## 6. Voice & Tone Summary

- **Attributes:** Clear · Authoritative · Calm · Pragmatic.
- **Do:** State concrete facts, amounts, durations, and request IDs (*"Inventory locked for 15 minutes · Total ₫3.490.000"*).
- **Don't:** Use hype adjectives, decorative emojis in financial or error states, or reference third-party competitor design systems.
