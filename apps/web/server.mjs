#!/usr/bin/env node
/**
 * FERQORA Production Web & Waitlist Server (`apps/web/server.mjs`)
 *
 * - Serves prerendered static HTML (EN default `/` and VI `/vi/*`) + immutable Vite assets
 * - Enforces strict security headers (CSP, X-Content-Type-Options, X-Frame-Options, Referrer-Policy)
 * - Implements real `POST /api/waitlist` with schema validation, honeypot guard, bounded IP rate
 *   limiting, deduplicated in-memory + JSONL persistence (0600 permissions), and optional webhook.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_DIST_DIR = path.resolve(__dirname, 'dist');
const DEFAULT_WAITLIST_FILE = path.resolve(__dirname, 'data/cloud-waitlist.jsonl');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

const COMPRESSIBLE_EXTS = new Set(['.html', '.js', '.mjs', '.css', '.json', '.xml', '.txt', '.svg']);
const VALID_REGIONS = new Set(['ap-southeast', 'us-east', 'eu-central']);
const VALID_TIERS = new Set(['starter', 'growth', 'scale', 'enterprise']);
const VALID_LOCALES = new Set(['en', 'vi']);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const MAX_BODY_BYTES = 16 * 1024;
const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const RATE_LIMIT_MAX_REQUESTS = 10;
const RATE_LIMIT_MAX_BUCKETS = 10_000;

function securityHeaders(isHttps) {
  const headers = {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    'Content-Security-Policy':
      "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'",
  };
  if (isHttps) {
    headers['Strict-Transport-Security'] = 'max-age=63072000; includeSubDomains; preload';
  }
  return headers;
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        reject(Object.assign(new Error('Payload too large'), { statusCode: 413, code: 'PAYLOAD_TOO_LARGE' }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(Object.assign(new Error('Invalid JSON request body'), { statusCode: 400, code: 'INVALID_JSON' }));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, statusCode, payload, secHeaders) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    ...secHeaders,
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function loadExistingEmailHashes(storePath) {
  const map = new Map();
  if (!fs.existsSync(storePath)) return map;
  const lines = fs.readFileSync(storePath, 'utf8').split('\n').filter(Boolean);
  for (const line of lines) {
    try {
      const rec = JSON.parse(line);
      if (typeof rec.email_sha256 === 'string' && typeof rec.reference_id === 'string') {
        map.set(rec.email_sha256, rec);
      }
    } catch {
      // ignore malformed trailing line
    }
  }
  return map;
}

export function createWebServer(options = {}) {
  const distDir = path.resolve(options.distDir || process.env.FERQORA_WEB_DIST_DIR || DEFAULT_DIST_DIR);
  const distDirWithSep = distDir.endsWith(path.sep) ? distDir : `${distDir}${path.sep}`;
  const waitlistStorePath = path.resolve(
    options.waitlistStorePath || process.env.FERQORA_WAITLIST_STORE_PATH || DEFAULT_WAITLIST_FILE
  );
  const webhookUrl = options.webhookUrl ?? process.env.FERQORA_WAITLIST_WEBHOOK_URL ?? '';
  const trustProxyHeaders =
    options.trustProxyHeaders ??
    ['1', 'true', 'yes'].includes(
      String(process.env.FERQORA_TRUST_PROXY_HEADERS || '').toLowerCase()
    );
  const isHttps =
    options.isHttps ??
    String(process.env.FERQORA_WEB_SITE_URL || '').startsWith('https://');
  const demoStorefrontUrl = (
    options.demoStorefrontUrl ??
    process.env.FERQORA_DEMO_STOREFRONT_URL ??
    'https://demo.ferqora.app'
  ).replace(/\/+$/, '');
  const demoAdminUrl = (
    options.demoAdminUrl ??
    process.env.FERQORA_DEMO_ADMIN_URL ??
    'https://demo.ferqora.app/admin'
  ).replace(/\/+$/, '');
  const demoApiUrl = (
    options.demoApiUrl ??
    process.env.FERQORA_DEMO_API_URL ??
    'https://demo.ferqora.app/api/v1'
  ).replace(/\/+$/, '');
  const secHeaders = securityHeaders(isHttps);

  // In-memory index synced on startup and on append (avoids O(N) sync disk reads per POST)
  const emailIndex = loadExistingEmailHashes(waitlistStorePath);
  const rateBuckets = new Map();

  function isRateLimited(ip) {
    const now = Date.now();
    if (rateBuckets.size >= RATE_LIMIT_MAX_BUCKETS) {
      for (const [key, timestamps] of rateBuckets.entries()) {
        const fresh = timestamps.filter((ts) => now - ts < RATE_LIMIT_WINDOW_MS);
        if (fresh.length === 0) {
          rateBuckets.delete(key);
        } else {
          rateBuckets.set(key, fresh);
        }
      }
      if (rateBuckets.size >= RATE_LIMIT_MAX_BUCKETS) {
        const oldestKey = rateBuckets.keys().next().value;
        if (oldestKey !== undefined) rateBuckets.delete(oldestKey);
      }
    }
    const history = (rateBuckets.get(ip) || []).filter((ts) => now - ts < RATE_LIMIT_WINDOW_MS);
    if (history.length >= RATE_LIMIT_MAX_REQUESTS) {
      rateBuckets.set(ip, history);
      return true;
    }
    history.push(now);
    rateBuckets.set(ip, history);
    return false;
  }

  return http.createServer(async (req, res) => {
    try {
      const method = req.method || 'GET';
      let pathname;
      try {
        const url = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);
        pathname = decodeURIComponent(url.pathname);
      } catch {
        res.writeHead(400, { ...secHeaders, 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Bad Request');
        return;
      }

      if (pathname === '/healthz' || pathname === '/readyz') {
        const distReady = fs.existsSync(path.join(distDir, 'index.html'));
        return sendJson(
          res,
          distReady ? 200 : 503,
          {
            status: distReady ? 'ok' : 'not_ready',
            service: 'ferqora-web',
            cloud_stage: 'coming_soon',
          },
          secHeaders
        );
      }

      if (pathname === '/demo-config.json') {
        if (method !== 'GET' && method !== 'HEAD') {
          return sendJson(
            res,
            405,
            { code: 'METHOD_NOT_ALLOWED', message: 'Use GET /demo-config.json' },
            secHeaders
          );
        }
        return sendJson(
          res,
          200,
          {
            storefrontUrl: demoStorefrontUrl,
            adminUrl: demoAdminUrl,
            apiUrl: demoApiUrl,
            resetSchedule: 'hourly',
          },
          secHeaders
        );
      }

      if (pathname === '/api/waitlist') {
        if (method !== 'POST') {
          return sendJson(
            res,
            405,
            { code: 'METHOD_NOT_ALLOWED', message: 'Use POST /api/waitlist' },
            secHeaders
          );
        }

        const forwardedIp = trustProxyHeaders
          ? (req.headers['x-forwarded-for'] || '').toString().split(',')[0].trim()
          : '';
        const clientIp = forwardedIp || req.socket.remoteAddress || 'unknown';

        if (isRateLimited(clientIp)) {
          return sendJson(
            res,
            429,
            {
              code: 'RATE_LIMITED',
              message: 'Too many waitlist submissions. Please try again later.',
            },
            secHeaders
          );
        }

        let body;
        try {
          body = await readJsonBody(req);
        } catch (err) {
          return sendJson(
            res,
            err.statusCode || 400,
            {
              code: err.code || 'INVALID_REQUEST',
              message: err.message || 'Invalid JSON payload',
            },
            secHeaders
          );
        }

        // Honeypot check
        if (typeof body.website === 'string' && body.website.trim().length > 0) {
          return sendJson(
            res,
            400,
            {
              code: 'SPAM_REJECTED',
              message: 'Submission rejected by automated anti-spam check.',
            },
            secHeaders
          );
        }

        const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
        const company = typeof body.company === 'string' ? body.company.trim().slice(0, 120) : '';
        const region = typeof body.region === 'string' ? body.region.trim() : 'ap-southeast';
        const tier = typeof body.tier === 'string' ? body.tier.trim() : 'growth';
        const locale = typeof body.locale === 'string' ? body.locale.trim() : 'en';

        if (!EMAIL_RE.test(email) || email.length > 254) {
          return sendJson(
            res,
            400,
            {
              code: 'INVALID_EMAIL',
              message: 'Please provide a valid work email address.',
            },
            secHeaders
          );
        }
        if (!VALID_REGIONS.has(region)) {
          return sendJson(
            res,
            400,
            {
              code: 'INVALID_REGION',
              message: 'Unsupported cloud cell region.',
            },
            secHeaders
          );
        }
        if (!VALID_TIERS.has(tier)) {
          return sendJson(
            res,
            400,
            {
              code: 'INVALID_TIER',
              message: 'Unsupported planned cloud tier.',
            },
            secHeaders
          );
        }
        if (!VALID_LOCALES.has(locale)) {
          return sendJson(
            res,
            400,
            {
              code: 'INVALID_LOCALE',
              message: 'Unsupported locale.',
            },
            secHeaders
          );
        }

        const emailHash = crypto.createHash('sha256').update(email).digest('hex');
        const referenceId = `wl_${emailHash.slice(0, 12)}`;

        if (emailIndex.has(emailHash)) {
          const prev = emailIndex.get(emailHash);
          return sendJson(
            res,
            200,
            {
              status: 'already_registered',
              reference_id: prev.reference_id,
              recorded_at: prev.recorded_at,
            },
            secHeaders
          );
        }

        const record = {
          reference_id: referenceId,
          email,
          email_sha256: emailHash,
          company,
          region,
          tier,
          locale,
          recorded_at: new Date().toISOString(),
        };

        try {
          await fs.promises.mkdir(path.dirname(waitlistStorePath), {
            recursive: true,
            mode: 0o700,
          });
          await fs.promises.appendFile(waitlistStorePath, `${JSON.stringify(record)}\n`, {
            encoding: 'utf8',
            mode: 0o600,
          });
          emailIndex.set(emailHash, record);
        } catch (err) {
          console.error('[ferqora-web] waitlist persistence failed:', err?.code || 'IO_ERROR');
          return sendJson(
            res,
            500,
            {
              code: 'WAITLIST_PERSIST_FAILED',
              message: 'Failed to store waitlist registration. Please try again later.',
            },
            secHeaders
          );
        }

        if (webhookUrl && /^https:\/\//i.test(webhookUrl)) {
          try {
            await fetch(webhookUrl, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(record),
              signal: AbortSignal.timeout(4000),
            });
          } catch {
            // Local JSONL persistence already succeeded; upstream webhook is best-effort.
          }
        }

        return sendJson(
          res,
          201,
          {
            status: 'created',
            reference_id: record.reference_id,
            recorded_at: record.recorded_at,
          },
          secHeaders
        );
      }

      if (method !== 'GET' && method !== 'HEAD') {
        res.writeHead(405, { ...secHeaders, Allow: 'GET, HEAD' });
        res.end();
        return;
      }

      // Resolve static file or prerendered route index.html safely within distDir
      const normalized = path.posix.normalize(pathname);
      if (normalized.includes('..')) {
        res.writeHead(400, secHeaders);
        res.end('Bad Request');
        return;
      }

      const candidates = [];
      if (normalized === '/') {
        candidates.push(path.join(distDir, 'index.html'));
      } else {
        const stripped = normalized.replace(/^\/+/, '');
        candidates.push(path.join(distDir, stripped));
        candidates.push(path.join(distDir, stripped, 'index.html'));
        candidates.push(path.join(distDir, 'index.html'));
      }

      let resolved = null;
      for (const candidate of candidates) {
        const absCandidate = path.resolve(candidate);
        if (
          absCandidate.startsWith(distDirWithSep) &&
          fs.existsSync(absCandidate) &&
          fs.statSync(absCandidate).isFile()
        ) {
          resolved = absCandidate;
          break;
        }
      }

      if (!resolved) {
        res.writeHead(404, secHeaders);
        res.end('Not Found');
        return;
      }

      const ext = path.extname(resolved).toLowerCase();
      const contentType = MIME_TYPES[ext] || 'application/octet-stream';
      const isImmutableAsset = resolved.includes(`${path.sep}assets${path.sep}`);
      const cacheControl = isImmutableAsset
        ? 'public, max-age=31536000, immutable'
        : ext === '.html'
          ? 'public, max-age=300, must-revalidate'
          : 'public, max-age=3600';

      const data = fs.readFileSync(resolved);
      const acceptEnc = String(req.headers['accept-encoding'] || '');
      if (COMPRESSIBLE_EXTS.has(ext) && data.length >= 1024 && acceptEnc.includes('gzip')) {
        const gz = zlib.gzipSync(data);
        res.writeHead(200, {
          ...secHeaders,
          'Content-Type': contentType,
          'Cache-Control': cacheControl,
          'Content-Encoding': 'gzip',
          Vary: 'Accept-Encoding',
          'Content-Length': gz.length,
        });
        res.end(method === 'HEAD' ? undefined : gz);
        return;
      }

      res.writeHead(200, {
        ...secHeaders,
        'Content-Type': contentType,
        'Cache-Control': cacheControl,
        'Content-Length': data.length,
      });
      res.end(method === 'HEAD' ? undefined : data);
    } catch {
      if (!res.headersSent) {
        res.writeHead(500, {
          ...secHeaders,
          'Content-Type': 'text/plain; charset=utf-8',
          'Cache-Control': 'no-store',
        });
      }
      res.end('Internal Server Error');
    }
  });
}

const isMainEntry =
  Boolean(process.argv[1]) &&
  fs.realpathSync(path.resolve(process.argv[1])) ===
    fs.realpathSync(fileURLToPath(import.meta.url));

if (isMainEntry) {
  const port = Number(process.env.PORT || 8083);
  const host = process.env.HOST || '0.0.0.0';
  const server = createWebServer();
  server.listen(port, host, () => {
    console.log(`FERQORA Web listening on http://${host}:${port}`);
  });
  for (const sig of ['SIGTERM', 'SIGINT']) {
    process.on(sig, () => {
      server.close(() => process.exit(0));
    });
  }
}
