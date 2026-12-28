#!/bin/sh
set -eu

STORE_SLUG="${FERQORA_DEMO_STORE_SLUG:-kova-studio}"
STORE_NAME="${FERQORA_DEMO_STORE_NAME:-KOVA Studio & Goods}"
THEME="${FERQORA_DEMO_THEME:-dawn}"
KEY_FILE="/run/ferqora-demo/publishable.key"

echo "[demo-init] Running PostgreSQL 16 migrations (v1..v33)..."
/usr/local/bin/ferqora migrate

if [ ! -f "$KEY_FILE" ]; then
  echo "[demo-init] Bootstrapping demo store (${STORE_SLUG}) and publishable key..."
  BOOT_JSON="$(/usr/local/bin/ferqora bootstrap-admin \
    --store-slug "$STORE_SLUG" \
    --store-name "$STORE_NAME" \
    --email "owner@${STORE_SLUG}.demo" \
    --full-name "FERQORA Demo Owner" \
    --currency USD \
    --create-publishable-key 2>/dev/null || true)"

  PK="$(printf '%s' "$BOOT_JSON" | sed -n 's/.*"storefront_publishable_key"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p')"
  if [ -z "$PK" ]; then
    echo "[demo-init] Store already exists; creating fresh storefront publishable key..."
    KEY_JSON="$(/usr/local/bin/ferqora storefront-key create --store-slug "$STORE_SLUG" --name "Public Demo Key" --json)"
    PK="$(printf '%s' "$KEY_JSON" | sed -n 's/.*"publishable_key"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p')"
  fi

  if [ -z "$PK" ]; then
    echo "[demo-init] ERROR: failed to obtain storefront publishable key" >&2
    exit 1
  fi
  umask 077
  printf '%s' "$PK" > "$KEY_FILE"
  chmod 644 "$KEY_FILE"
fi

echo "[demo-init] Seeding demo catalog, customers, saved addresses, CMS pages & 4 themes (${THEME})..."
/usr/local/bin/ferqora seed-demo --store-slug "$STORE_SLUG" --theme "$THEME" --json

echo "[demo-init] Enabling self-hosted demo markets across supported countries..."
/usr/local/bin/ferqora markets enable \
  --store-slug "$STORE_SLUG" \
  --all \
  --acknowledge-compliance \
  --tax-bps 800 \
  --json >/dev/null || true

echo "[demo-init] Public demo database ready."
