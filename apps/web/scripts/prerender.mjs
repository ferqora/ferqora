#!/usr/bin/env node
/**
 * FERQORA Web Static Prerender & Sitemap Generator (`apps/web/scripts/prerender.mjs`)
 *
 * Emits route-specific static HTML files for all 20 localized routes (10 EN default + 10 VI /vi/*)
 * with exact <html lang>, <title>, <meta description>, canonical, hreflang, OpenGraph, and JSON-LD,
 * plus `dist/sitemap.xml` for full search engine and social crawler fidelity.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.resolve(__dirname, '../dist');
const SITE_URL = (process.env.FERQORA_WEB_SITE_URL || 'https://ferqora.app').replace(/\/+$/, '');

const ROUTES = [
  {
    canonical: '/',
    en: {
      title: 'FERQORA: Open-Source Rust Commerce Engine',
      description:
        'Effortless to launch. Engineered for scale. Built with Rust. Apache-2.0 open-source commerce engine on PostgreSQL 16 with integer i64 accounting and 0% GMV tax.',
    },
    vi: {
      title: 'FERQORA: Nền Tảng Thương Mại Mã Nguồn Mở Bằng Rust',
      description:
        'Khởi chạy tinh gọn. Kiến tạo cho quy mô lớn. Xây bằng Rust. Nền tảng thương mại mã nguồn mở Apache-2.0 trên PostgreSQL 16 với 0% phí doanh thu.',
    },
  },
  {
    canonical: '/demo',
    en: {
      title: 'Live Production Demo: Storefront & Admin | FERQORA',
      description:
        'Explore the live FERQORA SSR Storefront, Customer Account Portal, 4 theme presets, and 1-click Merchant Admin sandbox running on PostgreSQL 16.',
    },
    vi: {
      title: 'Xem Live Demo Storefront & Admin | FERQORA',
      description:
        'Trải nghiệm trực tiếp Storefront SSR, Cổng Khách hàng, 4 giao diện dựng sẵn và Merchant Admin 1 chạm của FERQORA trên PostgreSQL 16 thật.',
    },
  },
  {
    canonical: '/features',
    en: {
      title: 'Commerce Modules & Features | FERQORA',
      description: 'Explore all 23 Rust workspace crates, Merchant Admin SPA, and SSR Storefront in FERQORA.',
    },
    vi: {
      title: 'Mô-đun Thương mại | FERQORA',
      description: 'Khám phá toàn bộ 23 Rust workspace crates, Merchant Admin SPA và Storefront SSR của FERQORA.',
    },
  },
  {
    canonical: '/architecture',
    en: {
      title: 'Rust Core Architecture & Financial Invariants | FERQORA',
      description: 'Acyclic L0–L4 Rust DAG, 0 unsafe blocks, integer i64 accounting, and measured PostgreSQL 16 KPIs.',
    },
    vi: {
      title: 'Kiến trúc Lõi Rust | FERQORA',
      description: 'Kiến trúc modular monolith 5 tầng không vòng lặp, 0 unsafe, tiền tệ số nguyên i64 và benchmark PG16.',
    },
  },
  {
    canonical: '/developers',
    en: {
      title: 'Developer Ecosystem (APIs, SDKs, MCP & WASM) | FERQORA',
      description: '297 OpenAPI 3.1 operations, GraphQL v2, typed TypeScript SDKs, 14-tool @ferqora/mcp-server, and pure-Rust WASM hooks.',
    },
    vi: {
      title: 'Hệ sinh thái Nhà phát triển | FERQORA',
      description: '297 OpenAPI 3.1 operations, GraphQL v2, TypeScript SDKs, 14 công cụ @ferqora/mcp-server và WASM sandbox thuần Rust.',
    },
  },
  {
    canonical: '/solutions/vn-sea',
    en: {
      title: 'Vietnam & SEA Commerce Suite | FERQORA',
      description: 'VND 0-decimal, VietQR & SEA QR, VNPay/MoMo/ZaloPay, GHN/GHTK/Viettel Post, COD risk, Decree 70, and Shopee/TikTok sync.',
    },
    vi: {
      title: 'Giải pháp Thương mại Việt Nam & Đông Nam Á | FERQORA',
      description: 'VND 0-decimal, VietQR, VNPay/MoMo/ZaloPay, GHN/GHTK, đối soát COD, hóa đơn Nghị định 70 & đồng bộ Shopee/TikTok/Lazada.',
    },
  },
  {
    canonical: '/solutions/enterprise',
    en: {
      title: 'Enterprise B2B & Omnichannel | FERQORA',
      description: 'B2B Organizations, Net 15/30/60, Quotes, atomic bundles, offline POS, OIDC/SAML SSO + instant SCIM, Peppol UBL 2.1, and SIEM.',
    },
    vi: {
      title: 'Giải pháp Doanh nghiệp B2B & Đa kênh | FERQORA',
      description: 'Tổ chức B2B, công nợ Net 15/30/60, Báo giá, Combo nguyên tử, POS offline, SSO OIDC/SAML + SCIM & Peppol UBL 2.1.',
    },
  },
  {
    canonical: '/cloud',
    en: {
      title: 'FERQORA Cloud (Coming Soon): Isolated Commerce Cells',
      description: 'Managed per-tenant PostgreSQL 16 + KMS + R2 cells with 0% GMV tax, <=4h support grants, and 1-click community exit. Join the waitlist.',
    },
    vi: {
      title: 'FERQORA Cloud (Sắp ra mắt): Hạ tầng Cell Tách biệt',
      description: 'Mỗi cửa hàng một Cell PostgreSQL 16 + KMS + R2 riêng, 0% phí GMV và xuất tự host 1 chạm. Đăng ký danh sách chờ ngay.',
    },
  },
  {
    canonical: '/pricing',
    en: {
      title: 'Pricing & Planned Cloud Tiers (Coming Soon) | FERQORA',
      description: 'FERQORA Core is $0 forever under Apache-2.0 with 0% GMV tax. Planned managed Cloud tiers (Starter, Growth, Scale, Enterprise) are Coming Soon.',
    },
    vi: {
      title: 'Bảng giá & Gói Cloud (Sắp ra mắt) | FERQORA',
      description: 'FERQORA Core mã nguồn mở miễn phí trọn đời ($0, Apache-2.0, 0% phí GMV). Các gói FERQORA Cloud đang ở trạng thái Sắp ra mắt.',
    },
  },
  {
    canonical: '/security',
    en: {
      title: 'Security & Trust Center | FERQORA',
      description: '0 unsafe Rust blocks, FQMF2 AEAD encryption, PCI DSS v4.0.1 SAQ A architecture boundary, and transparent audit gates.',
    },
    vi: {
      title: 'Trung tâm Bảo mật & Tin cậy | FERQORA',
      description: '0 unsafe Rust, mã hóa AEAD FQMF2, ranh giới PCI DSS SAQ A và bảng trạng thái kiểm định độc lập minh bạch.',
    },
  },
  {
    canonical: '/roadmap',
    en: {
      title: 'Master Production Roadmap & LTS Lifecycle | FERQORA',
      description: '5-Wave production roadmap from Community GA through Enterprise v2.0, FERQORA Cloud, and Ed25519 ecosystem registry.',
    },
    vi: {
      title: 'Lộ trình Phát triển & Vòng đời LTS | FERQORA',
      description: 'Lộ trình 5 giai đoạn từ Community GA, Enterprise v2.0, FERQORA Cloud đến hệ sinh thái ký số Ed25519 và chính sách LTS.',
    },
  },
];

function escapeAttr(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function localizedPath(canonical, locale) {
  if (locale === 'en') return canonical;
  return canonical === '/' ? '/vi' : `/vi${canonical}`;
}

function renderHtml(template, route, locale) {
  const meta = route[locale];
  const enUrl = `${SITE_URL}${localizedPath(route.canonical, 'en')}`;
  const viUrl = `${SITE_URL}${localizedPath(route.canonical, 'vi')}`;
  const currentUrl = locale === 'vi' ? viUrl : enUrl;

  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Organization',
        name: 'FERQORA',
        url: SITE_URL,
        logo: `${SITE_URL}/favicon.svg`,
        sameAs: ['https://github.com/ferqora/ferqora'],
      },
      {
        '@type': 'SoftwareApplication',
        name: 'FERQORA Open Commerce Core',
        applicationCategory: 'BusinessApplication',
        operatingSystem: 'Linux, macOS, Docker',
        license: 'https://www.apache.org/licenses/LICENSE-2.0',
        softwareVersion: '2.0.0-preview.1',
        offers: {
          '@type': 'Offer',
          price: '0',
          priceCurrency: 'USD',
        },
        url: currentUrl,
        description: meta.description,
      },
    ],
  };

  const headInject = [
    `<link rel="canonical" href="${escapeAttr(currentUrl)}" />`,
    `<link rel="alternate" hreflang="en" href="${escapeAttr(enUrl)}" />`,
    `<link rel="alternate" hreflang="vi" href="${escapeAttr(viUrl)}" />`,
    `<link rel="alternate" hreflang="x-default" href="${escapeAttr(enUrl)}" />`,
    `<meta property="og:url" content="${escapeAttr(currentUrl)}" />`,
    `<meta property="og:locale" content="${locale === 'vi' ? 'vi_VN' : 'en_US'}" />`,
    `<script type="application/ld+json">${JSON.stringify(jsonLd).replace(/</g, '\\u003c')}</script>`,
  ].join('\n    ');

  return template
    .replace(/<html lang="[^"]*">/, `<html lang="${locale}">`)
    .replace(/<title>[\s\S]*?<\/title>/, `<title>${escapeAttr(meta.title)}</title>`)
    .replace(
      /<meta\s+name="description"[\s\S]*?\/>/,
      `<meta name="description" content="${escapeAttr(meta.description)}" />`
    )
    .replace(
      /<meta\s+property="og:title"[\s\S]*?\/>/,
      `<meta property="og:title" content="${escapeAttr(meta.title)}" />`
    )
    .replace(
      /<meta\s+property="og:description"[\s\S]*?\/>/,
      `<meta property="og:description" content="${escapeAttr(meta.description)}" />`
    )
    .replace('<!-- FERQORA_SSG_HEAD -->', headInject);
}

function run() {
  const indexFile = path.join(DIST_DIR, 'index.html');
  if (!fs.existsSync(indexFile)) {
    throw new Error(`dist/index.html not found at ${indexFile}. Run vite build first.`);
  }
  const template = fs.readFileSync(indexFile, 'utf8');
  const sitemapEntries = [];

  for (const route of ROUTES) {
    for (const locale of ['en', 'vi']) {
      const relPath = localizedPath(route.canonical, locale);
      const html = renderHtml(template, route, locale);
      const targetFile =
        relPath === '/'
          ? indexFile
          : path.join(DIST_DIR, relPath.replace(/^\//, ''), 'index.html');
      fs.mkdirSync(path.dirname(targetFile), { recursive: true });
      fs.writeFileSync(targetFile, html, 'utf8');
      sitemapEntries.push({
        loc: `${SITE_URL}${relPath}`,
        en: `${SITE_URL}${localizedPath(route.canonical, 'en')}`,
        vi: `${SITE_URL}${localizedPath(route.canonical, 'vi')}`,
      });
    }
  }

  const sitemapXml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
    ...sitemapEntries.map(
      (entry) =>
        `  <url>\n` +
        `    <loc>${escapeAttr(entry.loc)}</loc>\n` +
        `    <xhtml:link rel="alternate" hreflang="en" href="${escapeAttr(entry.en)}" />\n` +
        `    <xhtml:link rel="alternate" hreflang="vi" href="${escapeAttr(entry.vi)}" />\n` +
        `    <xhtml:link rel="alternate" hreflang="x-default" href="${escapeAttr(entry.en)}" />\n` +
        `  </url>`
    ),
    '</urlset>\n',
  ].join('\n');

  fs.writeFileSync(path.join(DIST_DIR, 'sitemap.xml'), sitemapXml, 'utf8');
  console.log(
    `FERQORA_WEB_PRERENDER_OK: generated ${sitemapEntries.length} localized HTML pages + sitemap.xml`
  );
}

run();
