import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createWebServer } from '../server.mjs';

test('production server serves prerendered EN/VI SEO HTML, sitemap.xml, and real persistent POST /api/waitlist', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ferqora-web-test-'));
  const storeFile = path.join(tmpDir, 'waitlist.jsonl');
  const server = createWebServer({
    waitlistStorePath: storeFile,
    demoStorefrontUrl: 'https://demo.ferqora.app',
    demoAdminUrl: 'https://demo.ferqora.app/admin',
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    // 1. Health check
    const healthRes = await fetch(`${baseUrl}/healthz`);
    assert.equal(healthRes.status, 200);
    const healthJson = await healthRes.json();
    assert.equal(healthJson.status, 'ok');
    assert.equal(healthJson.cloud_stage, 'coming_soon');

    // 2. Prerendered English default homepage
    const enRes = await fetch(`${baseUrl}/`);
    assert.equal(enRes.status, 200);
    assert.equal(enRes.headers.get('x-content-type-options'), 'nosniff');
    const enHtml = await enRes.text();
    assert.match(enHtml, /<html lang="en">/);
    assert.match(enHtml, /hreflang="vi"/);
    assert.match(enHtml, /application\/ld\+json/);

    // 3. Prerendered Vietnamese route (/vi/pricing)
    const viRes = await fetch(`${baseUrl}/vi/pricing`);
    assert.equal(viRes.status, 200);
    const viHtml = await viRes.text();
    assert.match(viHtml, /<html lang="vi">/);
    assert.match(viHtml, /Bảng giá &amp; Gói Cloud/);

    // 4. Sitemap XML & Runtime /demo-config.json + prerendered /demo HTML
    const smRes = await fetch(`${baseUrl}/sitemap.xml`);
    assert.equal(smRes.status, 200);
    const smXml = await smRes.text();
    assert.match(smXml, /https:\/\/ferqora\.app\/vi\/cloud/);
    assert.match(smXml, /https:\/\/ferqora\.app\/demo/);
    assert.match(smXml, /https:\/\/ferqora\.app\/vi\/demo/);

    const demoCfgRes = await fetch(`${baseUrl}/demo-config.json`);
    assert.equal(demoCfgRes.status, 200);
    const demoCfg = await demoCfgRes.json();
    assert.equal(demoCfg.storefrontUrl, 'https://demo.ferqora.app');
    assert.equal(demoCfg.adminUrl, 'https://demo.ferqora.app/admin');

    const demoPageRes = await fetch(`${baseUrl}/demo`);
    assert.equal(demoPageRes.status, 200);
    const demoPageHtml = await demoPageRes.text();
    assert.match(demoPageHtml, /Live Production Demo: Storefront &amp; Admin/);

    // 5. Real Waitlist API: invalid email -> 400
    const badRes = await fetch(`${baseUrl}/api/waitlist`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'not-an-email', region: 'ap-southeast', tier: 'growth', locale: 'en' }),
    });
    assert.equal(badRes.status, 400);

    // 6. Real Waitlist API: honeypot filled -> 400
    const botRes = await fetch(`${baseUrl}/api/waitlist`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'bot@spam.example',
        region: 'ap-southeast',
        tier: 'growth',
        locale: 'en',
        website: 'http://spam.example',
      }),
    });
    assert.equal(botRes.status, 400);

    // 7. Real Waitlist API: valid registration persists to JSONL file -> 201
    const okRes = await fetch(`${baseUrl}/api/waitlist`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'founder@atelier.vn',
        company: 'Atelier Saigon',
        region: 'ap-southeast',
        tier: 'growth',
        locale: 'vi',
      }),
    });
    assert.equal(okRes.status, 201);
    const okJson = await okRes.json();
    assert.equal(okJson.status, 'created');
    assert.match(okJson.reference_id, /^wl_[a-f0-9]{12}$/);

    // Verify real disk persistence
    const saved = fs.readFileSync(storeFile, 'utf8').trim().split('\n');
    assert.equal(saved.length, 1);
    assert.equal(JSON.parse(saved[0]).email, 'founder@atelier.vn');

    // 8. Duplicate registration returns 200 already_registered without duplicating disk row
    const dupRes = await fetch(`${baseUrl}/api/waitlist`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'FOUNDER@atelier.vn',
        company: 'Atelier Saigon',
        region: 'ap-southeast',
        tier: 'growth',
        locale: 'vi',
      }),
    });
    assert.equal(dupRes.status, 200);
    const dupJson = await dupRes.json();
    assert.equal(dupJson.status, 'already_registered');
    assert.equal(dupJson.reference_id, okJson.reference_id);
    assert.equal(fs.readFileSync(storeFile, 'utf8').trim().split('\n').length, 1);
  } finally {
    server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
