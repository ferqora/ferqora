#!/usr/bin/env node
/**
 * FERQORA Local Development & Demo Seeding Launcher (`npm run dev`)
 *
 * - Ensures local PostgreSQL 16 database (`ferqora_cloud_demo`) is ready via Docker
 * - Runs migrations (`ferqora migrate`)
 * - Bootstraps local demo Owner account + Storefront publishable key (idempotent)
 * - Seeds KOVA Studio & Goods demo store + all 4 theme presets (idempotent)
 * - Writes `apps/storefront/public/storefront-config.json` automatically
 * - Starts API (8090), Admin Dashboard (5175), and Storefront (5176) concurrently
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const args = process.argv.slice(2);
const SEED_ONLY = args.includes('--seed-only');
const TOTP_ONLY = args.includes('--totp-only');
const FRONTEND_ONLY = args.includes('--frontend-only');
const themeArg = args.find((a) => a.startsWith('--theme='));
const THEME_PRESET = (themeArg ? themeArg.split('=')[1] : process.env.FERQORA_DEV_THEME) || 'dawn';

const PG_CONTAINER = process.env.FERQORA_DEV_PG_CONTAINER || 'ferqora-local-demo-pg16';
const PG_PORT = process.env.FERQORA_DEV_PG_PORT || '55432';
const PG_USER = process.env.FERQORA_DEV_PG_USER || 'ferqora';
const PG_PASS = process.env.FERQORA_DEV_PG_PASS || 'ferqora_dev_only';
const PG_DB = process.env.FERQORA_DEV_PG_DB || 'ferqora_cloud_demo';
if (!/^[a-zA-Z0-9_]+$/.test(PG_DB)) {
  throw new Error(`Invalid FERQORA_DEV_PG_DB identifier: '${PG_DB}'`);
}

const API_PORT = process.env.FERQORA_DEV_API_PORT || '8090';
const ADMIN_PORT = process.env.FERQORA_DEV_ADMIN_PORT || '5175';
const STOREFRONT_PORT = process.env.FERQORA_DEV_STOREFRONT_PORT || '5176';
const WEB_PORT = process.env.FERQORA_DEV_WEB_PORT || '5177';

const STORE_SLUG = 'kova-studio';
const STORE_NAME = 'KOVA Studio & Goods';
const OWNER_EMAIL = 'owner@kova.studio';
const OWNER_PASSWORD = process.env.FERQORA_BOOTSTRAP_ADMIN_PASSWORD || 'KovaDemoOwner!2026';

const CREDENTIALS_PATH = path.join(ROOT, '.ferqora-dev-credentials.json');
const STOREFRONT_CFG_PATH = path.join(ROOT, 'apps', 'storefront', 'public', 'storefront-config.json');

const SHARED_ENV = {
  ...process.env,
  FERQORA_ENV: 'development',
  FERQORA_GOVERNANCE_MODE: process.env.FERQORA_GOVERNANCE_MODE || 'self_hosted',
  FERQORA_PUBLIC_DEMO_MODE: process.env.FERQORA_PUBLIC_DEMO_MODE || 'true',
  FERQORA_DEMO_STORE_SLUG: STORE_SLUG,
  FERQORA_BIND_ADDR: `127.0.0.1:${API_PORT}`,
  DATABASE_URL: `postgres://${PG_USER}:${PG_PASS}@127.0.0.1:${PG_PORT}/${PG_DB}`,
  FERQORA_MASTER_KEY:
    process.env.FERQORA_MASTER_KEY || 'local_dev_master_key_with_at_least_32_characters!',
  FERQORA_SESSION_SECRET:
    process.env.FERQORA_SESSION_SECRET || 'local_dev_session_secret_with_32_chars_minimum!',
  FERQORA_STRIPE_WEBHOOK_SECRET:
    process.env.FERQORA_STRIPE_WEBHOOK_SECRET || 'whsec_local_dev_ferqora_only_000000000000',
  FERQORA_BOOTSTRAP_ADMIN_PASSWORD: OWNER_PASSWORD,
  FERQORA_CORS_ALLOWED_ORIGINS: `http://127.0.0.1:${ADMIN_PORT},http://localhost:${ADMIN_PORT},http://127.0.0.1:${STOREFRONT_PORT},http://localhost:${STOREFRONT_PORT},http://127.0.0.1:${WEB_PORT},http://localhost:${WEB_PORT}`,
  FERQORA_RUN_MIGRATIONS_ON_STARTUP: 'false',
};

function base32Decode(input) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const clean = input.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = '';
  for (const ch of clean) {
    bits += alphabet.indexOf(ch).toString(2).padStart(5, '0');
  }
  const bytes = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) {
    bytes.push(parseInt(bits.slice(i, i + 8), 2));
  }
  return Buffer.from(bytes);
}

function generateTotp(base32Secret, nowMs = Date.now()) {
  const key = base32Decode(base32Secret);
  const step = Math.floor(nowMs / 1000 / 30);
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(step));
  const hmac = crypto.createHmac('sha1', key).update(msg).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code =
    (((hmac[offset] & 0x7f) << 24) |
      ((hmac[offset + 1] & 0xff) << 16) |
      ((hmac[offset + 2] & 0xff) << 8) |
      (hmac[offset + 3] & 0xff)) %
    1_000_000;
  const remaining = 30 - (Math.floor(nowMs / 1000) % 30);
  return { code: String(code).padStart(6, '0'), remaining };
}

function runSync(cmd, cmdArgs, opts = {}) {
  const res = spawnSync(cmd, cmdArgs, {
    cwd: ROOT,
    env: SHARED_ENV,
    encoding: 'utf-8',
    ...opts,
  });
  return res;
}

function ensurePostgresReady() {
  const ps = runSync('docker', ['ps', '--filter', `name=^/${PG_CONTAINER}$`, '--format', '{{.Names}}']);
  if (ps.status !== 0) {
    throw new Error('Docker is required for local PostgreSQL. Please ensure Docker Desktop is running.');
  }
  if (!ps.stdout.trim()) {
    const exists = runSync('docker', ['ps', '-a', '--filter', `name=^/${PG_CONTAINER}$`, '--format', '{{.Names}}']);
    if (exists.stdout.trim()) {
      console.log(`[db] Starting existing PostgreSQL container '${PG_CONTAINER}'...`);
      runSync('docker', ['start', PG_CONTAINER], { stdio: 'inherit' });
    } else {
      console.log(`[db] Creating PostgreSQL 16 container '${PG_CONTAINER}' on 127.0.0.1:${PG_PORT}...`);
      const create = runSync(
        'docker',
        [
          'run',
          '-d',
          '--name',
          PG_CONTAINER,
          '-e',
          `POSTGRES_USER=${PG_USER}`,
          '-e',
          `POSTGRES_PASSWORD=${PG_PASS}`,
          '-e',
          `POSTGRES_DB=${PG_DB}`,
          '-p',
          `127.0.0.1:${PG_PORT}:5432`,
          'postgres:16-alpine',
        ],
        { stdio: 'inherit' }
      );
      if (create.status !== 0) throw new Error('Failed to start PostgreSQL container');
    }
  }

  // Wait for pg_isready
  for (let i = 0; i < 20; i++) {
    const ready = runSync('docker', ['exec', PG_CONTAINER, 'pg_isready', '-U', PG_USER]);
    if (ready.status === 0) break;
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 500);
  }

  // Ensure dedicated database `ferqora_cloud_demo` exists
  const checkDb = runSync('docker', [
    'exec',
    PG_CONTAINER,
    'psql',
    '-U',
    PG_USER,
    '-d',
    'postgres',
    '-tAc',
    `SELECT 1 FROM pg_database WHERE datname='${PG_DB}'`,
  ]);
  if (checkDb.stdout.trim() !== '1') {
    console.log(`[db] Creating isolated database '${PG_DB}'...`);
    const created = runSync('docker', [
      'exec',
      PG_CONTAINER,
      'psql',
      '-U',
      PG_USER,
      '-d',
      'postgres',
      '-c',
      `CREATE DATABASE ${PG_DB};`,
    ]);
    if (created.status !== 0) {
      throw new Error(`Failed to create database ${PG_DB}: ${created.stderr}`);
    }
  }
}

function resolveBin(name) {
  const debugBin = path.join(ROOT, 'target', 'debug', name);
  if (fs.existsSync(debugBin)) return { cmd: debugBin, prefixArgs: [] };
  return { cmd: 'cargo', prefixArgs: ['run', '--bin', name, '--'] };
}

function ensureRustBinariesBuilt() {
  const cliBin = path.join(ROOT, 'target', 'debug', 'ferqora');
  const apiBin = path.join(ROOT, 'target', 'debug', 'ferqora-api');
  if (!fs.existsSync(cliBin) || !fs.existsSync(apiBin)) {
    console.log('[rust] Building ferqora CLI & ferqora-api binaries (one-time debug build)...');
    const build = runSync('cargo', ['build', '--bin', 'ferqora', '--bin', 'ferqora-api'], {
      stdio: 'inherit',
    });
    if (build.status !== 0) {
      throw new Error('Failed to build ferqora / ferqora-api binaries');
    }
  }
}

function readSavedCredentials() {
  if (!fs.existsSync(CREDENTIALS_PATH)) return null;
  try {
    return JSON.parse(fs.readFileSync(CREDENTIALS_PATH, 'utf-8'));
  } catch {
    return null;
  }
}

function ensureBootstrappedAndSeeded() {
  ensurePostgresReady();
  ensureRustBinariesBuilt();
  const cli = resolveBin('ferqora');

  console.log('[setup] Applying database migrations (v1..v33)...');
  const mig = runSync(cli.cmd, [...cli.prefixArgs, 'migrate']);
  if (mig.status !== 0) {
    throw new Error(`Migration failed:\n${mig.stdout}\n${mig.stderr}`);
  }

  let creds = readSavedCredentials();

  // Verify whether store already exists in DB
  const storeCheck = runSync('docker', [
    'exec',
    PG_CONTAINER,
    'psql',
    '-U',
    PG_USER,
    '-d',
    PG_DB,
    '-tAc',
    `SELECT slug FROM stores WHERE slug='${STORE_SLUG}'`,
  ]);

  if (storeCheck.stdout.trim() !== STORE_SLUG) {
    console.log(`[setup] Bootstrapping demo Owner account (${OWNER_EMAIL}) & publishable key...`);
    const boot = runSync(cli.cmd, [
      ...cli.prefixArgs,
      'bootstrap-admin',
      '--store-slug',
      STORE_SLUG,
      '--store-name',
      STORE_NAME,
      '--email',
      OWNER_EMAIL,
      '--full-name',
      'KOVA Store Owner',
      '--currency',
      'USD',
      '--create-publishable-key',
    ]);
    if (boot.status !== 0) {
      throw new Error(`bootstrap-admin failed:\n${boot.stdout}\n${boot.stderr}`);
    }
    const parsed = JSON.parse(boot.stdout);
    creds = {
      store_slug: STORE_SLUG,
      store_name: STORE_NAME,
      email: OWNER_EMAIL,
      password: OWNER_PASSWORD,
      totp_secret_base32: parsed.totp_secret_base32,
      recovery_codes: parsed.recovery_codes ?? [],
      storefront_publishable_key: parsed.storefront_publishable_key,
    };
    fs.writeFileSync(CREDENTIALS_PATH, JSON.stringify(creds, null, 2), { mode: 0o600 });
  } else if (!creds || !creds.storefront_publishable_key) {
    console.log('[setup] Creating fresh storefront publishable key for existing demo store...');
    const keyRes = runSync(cli.cmd, [
      ...cli.prefixArgs,
      'storefront-key',
      'create',
      '--store-slug',
      STORE_SLUG,
      '--name',
      'Local Dev Storefront Key',
      '--json',
    ]);
    if (keyRes.status === 0) {
      const kp = JSON.parse(keyRes.stdout);
      creds = {
        ...(creds ?? {
          store_slug: STORE_SLUG,
          store_name: STORE_NAME,
          email: OWNER_EMAIL,
          password: OWNER_PASSWORD,
        }),
        storefront_publishable_key: kp.publishable_key,
      };
      fs.writeFileSync(CREDENTIALS_PATH, JSON.stringify(creds, null, 2), { mode: 0o600 });
    }
  }

  if (creds?.storefront_publishable_key) {
    const sfCfg = {
      apiBaseUrl: '/api/v1',
      publishableKey: creds.storefront_publishable_key,
      defaultCurrency: 'USD',
      defaultLocale: 'en-US',
      storeName: STORE_NAME,
    };
    fs.writeFileSync(STOREFRONT_CFG_PATH, JSON.stringify(sfCfg, null, 2));
  }

  console.log(`[seed] Seeding KOVA Studio demo catalog, orders, promos & 4 themes (active: ${THEME_PRESET})...`);
  const seed = runSync(cli.cmd, [
    ...cli.prefixArgs,
    'seed-demo',
    '--store-slug',
    STORE_SLUG,
    '--theme',
    THEME_PRESET,
    '--json',
  ]);
  if (seed.status !== 0) {
    throw new Error(`seed-demo failed:\n${seed.stdout}\n${seed.stderr}`);
  }
  const report = JSON.parse(seed.stdout);
  ensureLocalDemoCountriesReady(cli);
  return { creds, report };
}

function ensureLocalDemoCountriesReady(cli) {
  // Uses the official self-hosted `ferqora markets enable` CLI command against the local
  // disposable dev DB (`ferqora_cloud_demo`) so all 243 non-sanctioned countries have
  // supported readiness, active tax jurisdictions, baseline tax rules, and fallback shipping.
  if (PG_DB !== 'ferqora_cloud_demo' || (process.env.FERQORA_ENV ?? 'development') === 'production') {
    return;
  }

  const countCheck = runSync('docker', [
    'exec',
    PG_CONTAINER,
    'psql',
    '-U',
    PG_USER,
    '-d',
    PG_DB,
    '-tAc',
    "SELECT (SELECT COUNT(*) FROM platform_country_readiness WHERE readiness_state = 'supported'), (SELECT COUNT(*) FROM tax_jurisdiction_configs t JOIN stores s ON s.id = t.store_id WHERE s.slug = 'kova-studio' AND t.status IN ('test_only', 'active')), (SELECT COUNT(DISTINCT tz.country_code) FROM tax_zones tz JOIN tax_rules tr ON tr.tax_zone_id = tz.id JOIN stores s ON s.id = tz.store_id WHERE s.slug = 'kova-studio' AND tz.active = true AND tr.active = true)",
  ]);
  const [supportedStr, taxStr, taxRuleCountriesStr] = countCheck.stdout.trim().split('|');
  const supportedCount = Number.parseInt(supportedStr ?? '0', 10) || 0;
  const taxCount = Number.parseInt(taxStr ?? '0', 10) || 0;
  const taxRuleCountries = Number.parseInt(taxRuleCountriesStr ?? '0', 10) || 0;
  if (supportedCount >= 240 && taxCount >= 240 && taxRuleCountries >= 240) {
    return;
  }

  console.log('[seed] Enabling self-hosted demo markets via `ferqora markets enable --all`...');
  const res = runSync(cli.cmd, [
    ...cli.prefixArgs,
    'markets',
    'enable',
    '--store-slug',
    STORE_SLUG,
    '--all',
    '--acknowledge-compliance',
    '--tax-bps',
    '800',
    '--json',
  ]);
  if (res.status !== 0) {
    throw new Error(`markets enable failed:\n${res.stdout}\n${res.stderr}`);
  }
}

function hashRecoveryCodeForUser(userIdUuid, rawCode) {
  const normalized = String(rawCode || '')
    .trim()
    .replace(/\s+/g, '')
    .toUpperCase();
  const uuidBytes = Buffer.from(String(userIdUuid || '').replace(/-/g, ''), 'hex');
  if (uuidBytes.length !== 16) return null;
  return crypto
    .createHash('sha256')
    .update('ferqora-mfa-recovery-v1:')
    .update(uuidBytes)
    .update(':')
    .update(normalized)
    .digest('hex');
}

function findUnusedRecoveryCodes(creds) {
  const list = Array.isArray(creds?.recovery_codes) ? creds.recovery_codes : [];
  if (list.length === 0) return { available: [], dbChecked: false };

  const sql = `SELECT u.id::text || '|' || r.code_sha256 FROM mfa_recovery_codes r JOIN users u ON u.id = r.user_id WHERE lower(u.email) = lower('${String(creds.email || OWNER_EMAIL).replace(/'/g, "''")}') AND r.used_at IS NULL`;
  const res = runSync('docker', [
    'exec',
    PG_CONTAINER,
    'psql',
    '-U',
    PG_USER,
    '-d',
    PG_DB,
    '-tAc',
    sql,
  ]);
  if (res.status !== 0) {
    return { available: list, dbChecked: false };
  }
  const rows = res.stdout
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  if (rows.length === 0) {
    return { available: [], dbChecked: true };
  }
  const userId = rows[0].split('|')[0];
  const unusedHashes = new Set(rows.map((r) => r.split('|')[1]));
  const available = list.filter((code) => {
    const h = hashRecoveryCodeForUser(userId, code);
    return h !== null && unusedHashes.has(h);
  });
  return { available, dbChecked: true };
}

function printBanner(creds, report) {
  const totp = creds?.totp_secret_base32 ? generateTotp(creds.totp_secret_base32) : null;
  const recoveryInfo = creds ? findUnusedRecoveryCodes(creds) : { available: [], dbChecked: false };
  console.log('\n========================================================================');
  console.log('  FERQORA: Local Full-Stack Dev Environment Ready');
  console.log('========================================================================');
  console.log(`  Landing Page (Web):   http://127.0.0.1:${WEB_PORT}`);
  console.log(`    -> Live Demo Hub:   http://127.0.0.1:${WEB_PORT}/demo`);
  console.log(`  Storefront (Live):    http://127.0.0.1:${STOREFRONT_PORT}`);
  console.log(`    -> Customer Login:  http://127.0.0.1:${STOREFRONT_PORT}/login?demo=1`);
  console.log(`    -> Preview Dawn:    http://127.0.0.1:${STOREFRONT_PORT}/?preview_theme=dawn`);
  console.log(`    -> Preview Atelier: http://127.0.0.1:${STOREFRONT_PORT}/?preview_theme=atelier`);
  console.log(`    -> Preview Pulse:   http://127.0.0.1:${STOREFRONT_PORT}/?preview_theme=pulse`);
  console.log(`    -> Preview Botanica:http://127.0.0.1:${STOREFRONT_PORT}/?preview_theme=botanica`);
  console.log(`  Admin Dashboard:      http://127.0.0.1:${ADMIN_PORT}`);
  console.log(`    -> 1-Click Demo:    http://127.0.0.1:${ADMIN_PORT}/login?demo=1`);
  console.log(`  API Server:           http://127.0.0.1:${API_PORT}/readyz`);
  if (report) {
    console.log('------------------------------------------------------------------------');
    console.log(
      `  Seeded Demo Data:     ${report.categories_seeded} categories · ${report.products_seeded} products · ${report.variants_seeded} variants · ${report.orders_seeded} orders · ${report.promotions_seeded} promos · ${report.themes_registered} themes (live: ${report.active_theme_preset})`
    );
    console.log('  Demo Promo Codes:     WELCOME15 (15% off) · KOVA20 ($20 off $150+) · FREESHIP');
    console.log('  Demo Customer Login:  claire.nguyen@example.com / KovaCustomer!2026 (or minh.tran@example.vn)');
  }
  if (creds) {
    console.log('------------------------------------------------------------------------');
    console.log(`  Admin Email:          ${creds.email}`);
    console.log(`  Admin Password:       ${creds.password}`);
    if (totp) {
      console.log(`  Current TOTP Code:    ${totp.code} (valid ${totp.remaining}s, preferred; run \`npm run totp\` anytime)`);
    }
    if (recoveryInfo.available.length > 0) {
      console.log(
        `  Next Unused Recovery: ${recoveryInfo.available[0]} (${recoveryInfo.available.length} unused remaining)`
      );
    } else if (recoveryInfo.dbChecked) {
      console.log('  Recovery Codes:       All consumed (use Current TOTP Code above)');
    }
  }
  console.log('========================================================================\n');
}

function startPrefixed(label, colorCode, cmd, cmdArgs, extraEnv = {}) {
  const child = spawn(cmd, cmdArgs, {
    cwd: ROOT,
    env: { ...SHARED_ENV, ...extraEnv },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const prefix = `\x1b[${colorCode}m[${label}]\x1b[0m `;
  const forward = (stream, out) => {
    let buf = '';
    stream.on('data', (chunk) => {
      buf += chunk.toString();
      const lines = buf.split('\n');
      buf = lines.pop() ?? '';
      for (const line of lines) {
        if (line.trim()) out.write(`${prefix}${line}\n`);
      }
    });
  };
  forward(child.stdout, process.stdout);
  forward(child.stderr, process.stderr);
  return child;
}

async function main() {
  if (TOTP_ONLY) {
    const creds = readSavedCredentials();
    if (!creds?.totp_secret_base32) {
      console.error('No saved dev credentials found. Run `pnpm dev` or `pnpm seed:demo` first.');
      process.exit(1);
    }
    const { code, remaining } = generateTotp(creds.totp_secret_base32);
    const recoveryInfo = findUnusedRecoveryCodes(creds);
    console.log(`Admin Email:          ${creds.email}`);
    console.log(`Admin Password:       ${creds.password}`);
    console.log(`Current TOTP Code:    ${code} (expires in ${remaining}s — preferred)`);
    if (recoveryInfo.available.length > 0) {
      console.log(
        `Next Unused Recovery: ${recoveryInfo.available[0]} (${recoveryInfo.available.length} unused remaining)`
      );
    } else if (recoveryInfo.dbChecked) {
      console.log('Recovery Codes:       All consumed — use Current TOTP Code above');
    }
    return;
  }

  let creds = readSavedCredentials();
  let report = null;

  if (!FRONTEND_ONLY) {
    const res = ensureBootstrappedAndSeeded();
    creds = res.creds;
    report = res.report;
  }

  if (SEED_ONLY) {
    printBanner(creds, report);
    return;
  }

  // Ensure @ferqora/sdk dist exists
  if (!fs.existsSync(path.join(ROOT, 'packages', 'sdk-ts', 'dist', 'index.js'))) {
    runSync('npm', ['--prefix', 'packages/sdk-ts', 'run', 'build'], { stdio: 'inherit' });
  }

  const children = [];

  if (!FRONTEND_ONLY) {
    const api = resolveBin('ferqora-api');
    children.push(startPrefixed('api', '36', api.cmd, api.prefixArgs));
  }

  children.push(
    startPrefixed(
      'admin',
      '35',
      'npm',
      ['--prefix', 'apps/admin', 'run', 'dev', '--', '--port', ADMIN_PORT, '--strictPort'],
      {
        VITE_API_PROXY_TARGET: `http://127.0.0.1:${API_PORT}`,
        VITE_STOREFRONT_URL: `http://127.0.0.1:${STOREFRONT_PORT}`,
      }
    )
  );

  children.push(
    startPrefixed(
      'storefront',
      '32',
      'npm',
      ['--prefix', 'apps/storefront', 'run', 'dev', '--', '--port', STOREFRONT_PORT, '--strictPort'],
      {
        VITE_API_PROXY_TARGET: `http://127.0.0.1:${API_PORT}`,
      }
    )
  );

  children.push(
    startPrefixed(
      'web',
      '34',
      'npm',
      ['--prefix', 'apps/web', 'run', 'dev', '--', '--port', WEB_PORT, '--strictPort'],
      {
        VITE_DEMO_STOREFRONT_URL: `http://127.0.0.1:${STOREFRONT_PORT}`,
        VITE_DEMO_ADMIN_URL: `http://127.0.0.1:${ADMIN_PORT}`,
        VITE_DEMO_API_URL: `http://127.0.0.1:${API_PORT}/api/v1`,
      }
    )
  );

  printBanner(creds, report);

  const shutdown = () => {
    for (const c of children) {
      if (!c.killed) c.kill('SIGTERM');
    }
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('\n[ferqora-dev] ERROR:', err.message);
  process.exit(1);
});
