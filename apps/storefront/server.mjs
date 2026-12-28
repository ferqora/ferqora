#!/usr/bin/env node
/**
 * FERQORA Production Storefront SSR / Edge HTML Server (`apps/storefront/server.mjs`)
 *
 * Serves the compiled Vite bundle (`dist/`) AND performs real Server-Side SEO/OpenGraph/JSON-LD
 * HTML injection by fetching live store/product metadata from `FERQORA_API_URL` so search
 * crawlers, Zalo, and Facebook link previews receive complete crawlable HTML without JS execution.
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.resolve(__dirname, 'dist');
const SSR_FETCH_TIMEOUT_MS = 2500;
const SSR_CACHE_TTL_MS = 30_000;
const SSR_CACHE_MAX_ENTRIES = 500;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

const COMPRESSIBLE_EXTS = new Set(['.html', '.js', '.mjs', '.css', '.json', '.svg']);

function securityHeaders(isHttpsOrigin) {
  const headers = {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    'Content-Security-Policy':
      "default-src 'self'; img-src 'self' https: data:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; script-src 'self' https://js.stripe.com; frame-src https://js.stripe.com https://hooks.stripe.com; connect-src 'self' https:; frame-ancestors 'none'; base-uri 'self'",
  };
  if (isHttpsOrigin) {
    headers['Strict-Transport-Security'] = 'max-age=63072000; includeSubDomains; preload';
  }
  return headers;
}

function escapeAttr(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function safeDecodePath(rawPath) {
  try {
    return decodeURIComponent(rawPath);
  } catch {
    return null;
  }
}

export function buildSsrHeadTags({
  title,
  description,
  canonicalUrl,
  enUrl,
  viUrl,
  ogType = 'website',
  ogImage = null,
  locale = 'vi-VN',
  jsonLd = null,
}) {
  const tags = [
    `<title>${escapeAttr(title)}</title>`,
    `<meta name="description" content="${escapeAttr(description)}" />`,
    `<meta property="og:title" content="${escapeAttr(title)}" />`,
    `<meta property="og:description" content="${escapeAttr(description)}" />`,
    `<meta property="og:type" content="${escapeAttr(ogType)}" />`,
    `<meta property="og:locale" content="${escapeAttr(locale.replace('-', '_'))}" />`,
    `<link rel="canonical" href="${escapeAttr(canonicalUrl)}" />`,
    `<link rel="alternate" hreflang="en-US" href="${escapeAttr(enUrl || canonicalUrl)}" />`,
    `<link rel="alternate" hreflang="vi-VN" href="${escapeAttr(viUrl || canonicalUrl)}" />`,
    `<link rel="alternate" hreflang="x-default" href="${escapeAttr(enUrl || canonicalUrl)}" />`,
  ];
  if (ogImage) {
    tags.push(`<meta property="og:image" content="${escapeAttr(ogImage)}" />`);
  }
  if (jsonLd) {
    const safeJson = JSON.stringify(jsonLd).replace(/</g, '\\u003c');
    tags.push(`<script type="application/ld+json" data-ferqora-ssr="true">${safeJson}</script>`);
  }
  return tags.join('\n    ');
}

export async function renderStorefrontSsrHtml({
  templateHtml,
  requestPath,
  origin,
  apiUrl,
  publishableKey,
  storeName = 'FERQORA',
  defaultLocale = 'vi-VN',
  fetchImpl = fetch,
  productCache = null,
}) {
  const rawCleanPath = requestPath.split('?')[0] || '/';
  const decodedPath = safeDecodePath(rawCleanPath);
  const cleanPath = decodedPath ?? '/';
  const localeMatch = cleanPath.match(/^\/([a-z]{2}-[A-Z]{2})(\/.*)?$/i);
  const locale = localeMatch
    ? `${localeMatch[1].slice(0, 2).toLowerCase()}-${localeMatch[1].slice(3, 5).toUpperCase()}`
    : defaultLocale;
  const strippedPath = localeMatch ? localeMatch[2] || '/' : cleanPath;

  const baseOrigin = origin.replace(/\/+$/, '');
  const normalizedSuffix = strippedPath === '/' ? '' : strippedPath;
  const enUrl = `${baseOrigin}/en-US${normalizedSuffix}`;
  const viUrl = `${baseOrigin}/vi-VN${normalizedSuffix}`;

  const safeBrand = storeName || 'FERQORA Store';
  let title = safeBrand;
  let description = locale.toLowerCase().startsWith('vi')
    ? `Cửa hàng trực tuyến ${safeBrand}.`
    : `Online storefront for ${safeBrand}.`;
  let ogType = 'website';
  let ogImage = `${baseOrigin}/og-card.png`;
  let jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: safeBrand,
    url: baseOrigin,
    inLanguage: locale,
  };

  const productMatch = strippedPath.match(/^\/products\/([^/]+)$/);
  const cmsPageMatch = strippedPath.match(/^\/pages\/([^/]+)$/);
  const categoryMatch = strippedPath.match(/^\/categories\/([^/]+)$/);

  if (productMatch && apiUrl && publishableKey) {
    const handle = productMatch[1];
    const cacheKey = `product:${locale}:${handle}`;
    let product = null;

    if (productCache) {
      const cached = productCache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) {
        product = cached.data;
      } else if (cached) {
        productCache.delete(cacheKey);
      }
    }

    if (!product) {
      try {
        const resp = await fetchImpl(
          `${apiUrl.replace(/\/+$/, '')}/storefront/products/${encodeURIComponent(handle)}`,
          {
            headers: {
              'X-Ferqora-Publishable-Key': publishableKey,
              'Accept-Language': locale,
            },
            signal: AbortSignal.timeout(SSR_FETCH_TIMEOUT_MS),
          }
        );
        if (resp.ok) {
          product = await resp.json();
          if (productCache) {
            if (productCache.size >= SSR_CACHE_MAX_ENTRIES) {
              const firstKey = productCache.keys().next().value;
              if (firstKey !== undefined) productCache.delete(firstKey);
            }
            productCache.set(cacheKey, {
              data: product,
              expiresAt: Date.now() + SSR_CACHE_TTL_MS,
            });
          }
        }
      } catch {
        // Fail gracefully to base SEO tags if upstream API is unreachable or times out
      }
    }

    if (product) {
      title = `${product.seo_title || product.title} | ${safeBrand}`;
      description = product.seo_description || product.subtitle || product.title;
      ogType = 'product';
      const candidateImg = product.media?.[0]?.url ?? null;
      if (typeof candidateImg === 'string' && /^https?:\/\//i.test(candidateImg)) {
        ogImage = candidateImg;
      }
      const primaryVariant = Array.isArray(product.variants) ? product.variants[0] : null;
      const minor = primaryVariant?.price?.amount_minor;
      const cur = primaryVariant?.price?.currency;
      const zeroDecimal = cur === 'VND' || cur === 'JPY' || cur === 'KRW' || cur === 'IDR';
      const formattedPrice =
        typeof minor === 'number'
          ? zeroDecimal
            ? String(minor)
            : (minor / 100).toFixed(2)
          : undefined;
      jsonLd = {
        '@context': 'https://schema.org',
        '@type': 'Product',
        name: product.title,
        description,
        inLanguage: locale,
        brand: { '@type': 'Brand', name: safeBrand },
        ...(primaryVariant?.sku ? { sku: primaryVariant.sku } : {}),
        ...(ogImage ? { image: [ogImage] } : {}),
        ...(formattedPrice && cur
          ? {
              offers: {
                '@type': 'Offer',
                price: formattedPrice,
                priceCurrency: cur,
                availability:
                  (primaryVariant?.available_quantity ?? 1) > 0
                    ? 'https://schema.org/InStock'
                    : 'https://schema.org/OutOfStock',
                url: `${baseOrigin}${cleanPath}`,
              },
            }
          : {}),
      };
    }
  } else if (cmsPageMatch && apiUrl && publishableKey) {
    const handle = cmsPageMatch[1];
    try {
      const resp = await fetchImpl(
        `${apiUrl.replace(/\/+$/, '')}/storefront/pages/${encodeURIComponent(handle)}`,
        {
          headers: { 'X-Ferqora-Publishable-Key': publishableKey },
          signal: AbortSignal.timeout(SSR_FETCH_TIMEOUT_MS),
        }
      );
      if (resp.ok) {
        const page = await resp.json();
        title = `${page.seo_title || page.title} | ${safeBrand}`;
        description = page.seo_description || page.title;
        ogType = 'article';
        jsonLd = {
          '@context': 'https://schema.org',
          '@type': 'WebPage',
          name: page.title,
          description,
          url: `${baseOrigin}${cleanPath}`,
          inLanguage: locale,
        };
      }
    } catch {
      // Fallback to default store metadata
    }
  } else if (categoryMatch) {
    const slug = categoryMatch[1].replace(/-/g, ' ');
    const pretty = slug.replace(/\b\w/g, (ch) => ch.toUpperCase());
    title = `${pretty} | ${safeBrand}`;
    description = locale.toLowerCase().startsWith('vi')
      ? `Khám phá danh mục ${pretty} tại ${safeBrand}.`
      : `Browse ${pretty} products at ${safeBrand}.`;
  }

  const headBlock = buildSsrHeadTags({
    title,
    description,
    canonicalUrl: `${baseOrigin}${cleanPath}`,
    enUrl,
    viUrl,
    ogType,
    ogImage,
    locale,
    jsonLd,
  });

  // Replace existing <title>, static description/OG meta tags, and existing <html lang=...>
  let html = templateHtml
    .replace(/<title>[\s\S]*?<\/title>\s*/gi, '')
    .replace(/<meta\s+name="description"[^>]*>\s*/gi, '')
    .replace(/<meta\s+property="og:(?:title|description|type|locale|image)"[^>]*>\s*/gi, '')
    .replace(/<html([^>]*)>/i, (_match, attrs) => {
      const cleanedAttrs = String(attrs).replace(/\s+lang="[^"]*"/gi, '');
      return `<html${cleanedAttrs} lang="${escapeAttr(locale)}">`;
    });
  return html.replace('</head>', `    ${headBlock}\n  </head>`);
}

function sendCompressedOrRaw(req, res, statusCode, headers, payloadBuffer, compressible) {
  const acceptEnc = String(req.headers['accept-encoding'] || '');
  if (compressible && payloadBuffer.length >= 1024 && acceptEnc.includes('gzip')) {
    const gz = zlib.gzipSync(payloadBuffer);
    res.writeHead(statusCode, {
      ...headers,
      'Content-Encoding': 'gzip',
      Vary: 'Accept-Encoding',
      'Content-Length': gz.length,
    });
    res.end(req.method === 'HEAD' ? undefined : gz);
    return;
  }
  res.writeHead(statusCode, {
    ...headers,
    'Content-Length': payloadBuffer.length,
  });
  res.end(req.method === 'HEAD' ? undefined : payloadBuffer);
}

export function createStorefrontSsrServer({
  distDir = DIST_DIR,
  apiUrl = process.env.FERQORA_API_URL ??
    process.env.FERQORA_API_BASE_URL ??
    'http://127.0.0.1:8080/api/v1',
  publicApiBaseUrl = process.env.FERQORA_PUBLIC_API_BASE_URL ?? '/api/v1',
  publishableKey = process.env.FERQORA_PUBLISHABLE_KEY ??
    process.env.FERQORA_STOREFRONT_PUBLISHABLE_KEY ??
    '',
  publicOrigin = process.env.FERQORA_STOREFRONT_ORIGIN ??
    process.env.FERQORA_PUBLIC_ORIGIN ??
    'http://127.0.0.1:4174',
  defaultLocale = process.env.FERQORA_STOREFRONT_DEFAULT_LOCALE ?? 'vi-VN',
  defaultCurrency = process.env.FERQORA_STOREFRONT_DEFAULT_CURRENCY ?? 'VND',
  storeName = process.env.FERQORA_STORE_NAME ?? 'FERQORA',
  fetchImpl = fetch,
} = {}) {
  const resolvedDistDir = path.resolve(distDir);
  const distDirWithSep = resolvedDistDir.endsWith(path.sep)
    ? resolvedDistDir
    : `${resolvedDistDir}${path.sep}`;
  const indexPath = path.join(resolvedDistDir, 'index.html');
  const templateHtml = fs.existsSync(indexPath)
    ? fs.readFileSync(indexPath, 'utf8')
    : '<!doctype html><html><head><title>FERQORA</title></head><body><div id="root"></div></body></html>';
  const isHttpsOrigin = publicOrigin.startsWith('https://');
  const baseSecHeaders = securityHeaders(isHttpsOrigin);
  const productCache = new Map();

  return http.createServer(async (req, res) => {
    try {
      const method = req.method || 'GET';
      const reqUrl = req.url || '/';
      const rawPath = reqUrl.split('?')[0] || '/';
      const decodedPath = safeDecodePath(rawPath);
      if (decodedPath === null) {
        const body = Buffer.from('Bad Request');
        res.writeHead(400, { ...baseSecHeaders, 'Content-Type': 'text/plain; charset=utf-8' });
        res.end(body);
        return;
      }

      if (decodedPath === '/healthz' || decodedPath === '/readyz') {
        const ready = fs.existsSync(indexPath);
        const body = Buffer.from(
          JSON.stringify({
            status: ready ? 'ok' : 'not_ready',
            service: 'ferqora-storefront-ssr',
          })
        );
        res.writeHead(ready ? 200 : 503, {
          ...baseSecHeaders,
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        });
        res.end(method === 'HEAD' ? undefined : body);
        return;
      }

      if (method !== 'GET' && method !== 'HEAD') {
        res.writeHead(405, { ...baseSecHeaders, Allow: 'GET, HEAD' });
        res.end();
        return;
      }

      // Dynamic runtime storefront config (never cached as immutable; avoids baking dev keys in image)
      if (decodedPath === '/storefront-config.json' && publishableKey) {
        const body = Buffer.from(
          JSON.stringify({
            apiBaseUrl: publicApiBaseUrl,
            publishableKey,
            defaultCurrency,
            defaultLocale,
            storeName,
          })
        );
        res.writeHead(200, {
          ...baseSecHeaders,
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        });
        res.end(method === 'HEAD' ? undefined : body);
        return;
      }

      // Live XML Sitemap proxy (attaches publishable key server-side so search engines can crawl /sitemap.xml)
      if (decodedPath === '/sitemap.xml' && apiUrl && publishableKey) {
        try {
          const upstream = await fetchImpl(`${apiUrl.replace(/\/+$/, '')}/storefront/sitemap.xml`, {
            headers: {
              'X-Ferqora-Publishable-Key': publishableKey,
              Accept: 'application/xml, text/xml',
            },
            signal: AbortSignal.timeout(SSR_FETCH_TIMEOUT_MS),
          });
          if (upstream.ok) {
            const xml = await upstream.text();
            sendCompressedOrRaw(
              req,
              res,
              200,
              {
                ...baseSecHeaders,
                'Content-Type': 'application/xml; charset=utf-8',
                'Cache-Control': 'public, max-age=300, stale-while-revalidate=600',
              },
              Buffer.from(xml, 'utf8'),
              true
            );
            return;
          }
        } catch {
          // Fall through to minimal fallback XML below
        }
        const fallbackXml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url><loc>${escapeAttr(publicOrigin.replace(/\/+$/, ''))}/</loc></url>\n</urlset>\n`;
        res.writeHead(200, {
          ...baseSecHeaders,
          'Content-Type': 'application/xml; charset=utf-8',
          'Cache-Control': 'public, max-age=60',
        });
        res.end(method === 'HEAD' ? undefined : fallbackXml);
        return;
      }

      const normalizedPath = path.posix.normalize(decodedPath);
      if (normalizedPath.includes('..')) {
        res.writeHead(400, { ...baseSecHeaders, 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Bad Request');
        return;
      }

      // Serve static build assets safely (strict directory-prefix boundary)
      if (normalizedPath !== '/' && path.extname(normalizedPath)) {
        const candidate = path.resolve(resolvedDistDir, `.${normalizedPath}`);
        if (
          candidate.startsWith(distDirWithSep) &&
          fs.existsSync(candidate) &&
          fs.statSync(candidate).isFile()
        ) {
          const ext = path.extname(candidate).toLowerCase();
          const isImmutableAsset = candidate.includes(`${path.sep}assets${path.sep}`);
          const cacheControl = isImmutableAsset
            ? 'public, max-age=31536000, immutable'
            : ext === '.json' || ext === '.html'
              ? 'no-store'
              : 'public, max-age=3600';

          const data = fs.readFileSync(candidate);
          sendCompressedOrRaw(
            req,
            res,
            200,
            {
              ...baseSecHeaders,
              'Content-Type': MIME_TYPES[ext] ?? 'application/octet-stream',
              'Cache-Control': cacheControl,
            },
            data,
            COMPRESSIBLE_EXTS.has(ext)
          );
          return;
        }
      }

      const html = await renderStorefrontSsrHtml({
        templateHtml,
        requestPath: reqUrl,
        origin: publicOrigin,
        apiUrl,
        publishableKey,
        storeName,
        defaultLocale,
        fetchImpl,
        productCache,
      });
      sendCompressedOrRaw(
        req,
        res,
        200,
        {
          ...baseSecHeaders,
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'public, max-age=30, stale-while-revalidate=60',
        },
        Buffer.from(html, 'utf8'),
        true
      );
    } catch {
      if (!res.headersSent) {
        res.writeHead(500, {
          ...baseSecHeaders,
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
  const port = Number.parseInt(process.env.PORT ?? '4174', 10);
  const host = process.env.HOST ?? '0.0.0.0';
  const server = createStorefrontSsrServer();
  server.listen(port, host, () => {
    console.log(`FERQORA Storefront SSR Server listening on http://${host}:${port}`);
  });
  for (const sig of ['SIGTERM', 'SIGINT']) {
    process.on(sig, () => {
      server.close(() => process.exit(0));
    });
  }
}
