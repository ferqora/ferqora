import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import { createStorefrontSsrServer } from './server.mjs';

test('Storefront SSR server injects live product SEO, OpenGraph, hreflang, security headers, and JSON-LD without duplicate tags', async () => {
  const apiServer = http.createServer((req, res) => {
    if (req.url === '/api/v1/storefront/sitemap.xml') {
      res.setHeader('Content-Type', 'application/xml; charset=utf-8');
      res.end('<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://shop.ferqora.vn/products/ca-phe-phin</loc></url></urlset>');
      return;
    }
    res.setHeader('Content-Type', 'application/json');
    if (req.url === '/api/v1/storefront/products/ca-phe-phin') {
      res.end(
        JSON.stringify({
          id: 'p-1',
          handle: 'ca-phe-phin',
          title: 'Cà Phê Phin Đặc Biệt',
          seo_title: 'Cà Phê Phin Đặc Biệt Đắk Lắk',
          seo_description: 'Cà phê rang mộc nguyên chất 100% từ Buôn Ma Thuột.',
          media: [{ url: 'https://cdn.ferqora.vn/ca-phe.jpg' }],
        })
      );
      return;
    }
    res.statusCode = 404;
    res.end('{}');
  });

  await new Promise((r) => apiServer.listen(0, '127.0.0.1', r));
  const apiPort = apiServer.address().port;

  const ssrServer = createStorefrontSsrServer({
    apiUrl: `http://127.0.0.1:${apiPort}/api/v1`,
    publishableKey: 'pk_live_test_vn',
    publicOrigin: 'https://shop.ferqora.vn',
  });
  await new Promise((r) => ssrServer.listen(0, '127.0.0.1', r));
  const ssrPort = ssrServer.address().port;

  try {
    // Health check
    const healthResp = await fetch(`http://127.0.0.1:${ssrPort}/healthz`);
    assert.equal(healthResp.status, 200);
    assert.equal(healthResp.headers.get('x-content-type-options'), 'nosniff');

    // Runtime storefront-config.json served dynamically with no-store
    const cfgResp = await fetch(`http://127.0.0.1:${ssrPort}/storefront-config.json`);
    assert.equal(cfgResp.status, 200);
    assert.equal(cfgResp.headers.get('cache-control'), 'no-store');
    const cfgJson = await cfgResp.json();
    assert.equal(cfgJson.publishableKey, 'pk_live_test_vn');

    // Live XML sitemap proxied with publishable key header
    const smResp = await fetch(`http://127.0.0.1:${ssrPort}/sitemap.xml`);
    assert.equal(smResp.status, 200);
    assert.match(smResp.headers.get('content-type') || '', /application\/xml/);
    const smXml = await smResp.text();
    assert.match(smXml, /<urlset/);
    assert.match(smXml, /ca-phe-phin/);

    // Malformed percent encoding returns 400 cleanly (never crashes process)
    const badResp = await fetch(`http://127.0.0.1:${ssrPort}/products/%E0%A4%A`);
    assert.equal(badResp.status, 400);

    // Unsupported HTTP method returns 405
    const postResp = await fetch(`http://127.0.0.1:${ssrPort}/`, { method: 'POST' });
    assert.equal(postResp.status, 405);

    // SSR product HTML with live metadata and zero duplicate lang/og:title tags
    const resp = await fetch(`http://127.0.0.1:${ssrPort}/vi-VN/products/ca-phe-phin`);
    assert.equal(resp.status, 200);
    assert.equal(resp.headers.get('x-frame-options'), 'DENY');
    assert.ok(resp.headers.get('strict-transport-security')?.includes('max-age='));
    const html = await resp.text();
    assert.match(html, /<title>Cà Phê Phin Đặc Biệt Đắk Lắk \| FERQORA<\/title>/);
    assert.match(html, /<html[^>]*\slang="vi-VN"[^>]*>/);
    assert.equal((html.match(/\slang="/g) || []).length, 1);
    assert.equal((html.match(/property="og:title"/g) || []).length, 1);
    assert.match(html, /property="og:type" content="product"/);
    assert.match(html, /property="og:image" content="https:\/\/cdn\.ferqora\.vn\/ca-phe\.jpg"/);
    assert.match(html, /hreflang="vi-VN" href="https:\/\/shop\.ferqora\.vn\/vi-VN\/products\/ca-phe-phin"/);
    assert.match(html, /hreflang="en-US" href="https:\/\/shop\.ferqora\.vn\/en-US\/products\/ca-phe-phin"/);
    assert.match(html, /application\/ld\+json/);
    assert.match(html, /"Cà Phê Phin Đặc Biệt"/);
  } finally {
    ssrServer.close();
    apiServer.close();
  }
});
