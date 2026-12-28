# Public Live Demo Deployment Guide (Storefront + Merchant Admin + Landing Page)

This guide deploys a complete, production-grade **FERQORA Public Demo** environment so prospective users visiting the landing page (`https://ferqora.app`) can immediately open and interact with:

1. **Landing Page & Demo Hub:** `https://ferqora.app` and `https://ferqora.app/demo` (`/vi/demo`)
2. **Live Storefront Demo (SSR + Customer Portal):** `https://demo.ferqora.app`
3. **Live Merchant Admin Demo (1-Click Sandbox Login):** `https://demo.ferqora.app/admin/login?demo=1`

Every interaction runs against a real PostgreSQL 16 database, Rust API, Rust background worker, SSR Storefront server, and Merchant Admin SPA (zero mock data).

---

## 1. Architecture & Security Isolation

- **Opt-In Sandbox Auth:** 1-click Admin demo login (`POST /api/v1/admin/auth/demo-login`) is **disabled by default** (`FERQORA_PUBLIC_DEMO_MODE=false`, returning `HTTP 404`) on all standard production stores. It is enabled **exclusively** on the dedicated demo API container via `FERQORA_PUBLIC_DEMO_MODE=true`.
- **Edge Rate Limiting:** `deploy/demo/nginx-demo.conf` enforces Nginx rate limits on `/api/v1/admin/auth/` (`12 req/min` per IP) and guest order lookup (`40 req/min`).
- **Hourly Automated Refresh:** The `demo-reset` sidecar re-runs `ferqora seed-demo` every `3600` seconds (configurable via `FERQORA_DEMO_RESET_INTERVAL_SECS`) so demo visitors always have seeded products, customers, saved addresses, collections, and CMS pages.
- **Runtime Demo Links (Zero Image Rebuilds):** `apps/web/server.mjs` serves `GET /demo-config.json` dynamically from `FERQORA_DEMO_STOREFRONT_URL`, `FERQORA_DEMO_ADMIN_URL`, and `FERQORA_DEMO_API_URL`.

---

## 2. DNS & TLS Setup

Point two DNS records to your VPS or Load Balancer:

| Hostname | Target Upstream Port | Service |
|---|---|---|
| `ferqora.app` | `127.0.0.1:8089` | Landing Page + `/demo` + `/api/waitlist` |
| `demo.ferqora.app` | `127.0.0.1:8088` | Storefront SSR (`/`), Admin (`/admin/`), API (`/api/`) |

Terminate HTTPS via Cloudflare Tunnel, Caddy, or Nginx Certbot in front of ports `8088` and `8089`.

Example Caddyfile:

```caddyfile
ferqora.app {
  reverse_proxy 127.0.0.1:8089
}

demo.ferqora.app {
  reverse_proxy 127.0.0.1:8088
}
```

---

## 3. Deploy with One Command

```bash
cp .env.example .env
chmod 600 .env
```

Set the required production secrets and domains in `.env`:

```env
POSTGRES_PASSWORD=<strong-32-char-password>
FERQORA_MASTER_KEY=<strong-48-char-secret>
FERQORA_SESSION_SECRET=<strong-48-char-secret>
FERQORA_STRIPE_WEBHOOK_SECRET=whsec_demo_sandbox_secret_min_32_chars
FERQORA_BOOTSTRAP_ADMIN_PASSWORD=<strong-24-char-password>
APK_REPOSITORY_BASE=https://dl-cdn.alpinelinux.org/alpine/v3.21

FERQORA_WEB_SITE_URL=https://ferqora.app
FERQORA_DEMO_ORIGIN=https://demo.ferqora.app
```

Launch the entire stack:

```bash
docker compose -f docker-compose.demo.yml up -d --build
```

Verify health:

```bash
curl -sf http://127.0.0.1:8089/healthz
curl -sf http://127.0.0.1:8089/demo-config.json
curl -sf http://127.0.0.1:8088/readyz
curl -sf http://127.0.0.1:8088/api/v1/admin/auth/demo-status
```

---

## 4. Local Full-Stack Preview (Including Landing Page + Live Demo Links)

On a local workstation, `npm run dev` starts all 4 services automatically:

- **Landing Page + Demo Hub:** `http://127.0.0.1:5177` (`http://127.0.0.1:5177/demo`)
- **Storefront Demo:** `http://127.0.0.1:5176`
- **Merchant Admin Demo (1-Click):** `http://127.0.0.1:5175/login?demo=1`
- **Rust API:** `http://127.0.0.1:8090/readyz`
