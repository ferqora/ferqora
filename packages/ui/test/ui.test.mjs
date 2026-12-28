import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const REQUIRED_WCAG_PAIRS = [
  ['bg_canvas', 'text_primary', 4.5],
  ['bg_surface', 'text_primary', 4.5],
  ['bg_surface', 'text_secondary', 4.5],
  ['brand_primary', 'text_on_brand', 4.5],
  ['brand_primary_hover', 'text_on_brand', 4.5],
  ['status_success_bg', 'status_success_text', 4.5],
  ['status_warning_bg', 'status_warning_text', 4.5],
  ['status_danger_bg', 'status_danger_text', 4.5],
  ['status_danger_solid', 'text_on_danger', 4.5],
];

test('packages/ui tokens.json stays synchronized with DEFAULT_FERQORA_TOKENS (light & dark)', async () => {
  const rawText = fs.readFileSync(path.join(rootDir, 'tokens.json'), 'utf8');
  const rawJson = JSON.parse(rawText);
  const ui = await import('../dist/index.js');

  assert.equal(rawJson.version, ui.DEFAULT_FERQORA_TOKENS.version);
  for (const [k, v] of Object.entries(rawJson.semantic)) {
    assert.equal(ui.DEFAULT_FERQORA_TOKENS.semantic[k], v, `Mismatch on light semantic token ${k}`);
  }
  for (const [k, v] of Object.entries(rawJson.semantic_dark)) {
    assert.equal(
      ui.DEFAULT_FERQORA_TOKENS.semantic_dark[k],
      v,
      `Mismatch on dark semantic token ${k}`
    );
  }

  // Every primitive color token must use the first-party fq_ namespace (zero third-party naming leakage)
  for (const colorKey of Object.keys(rawJson.primitive.colors)) {
    assert.match(
      colorKey,
      /^fq_[a-z0-9_]+$/,
      `Primitive color token "${colorKey}" must start with the first-party fq_ namespace`
    );
  }

  const css = ui.renderThemeCssBundle();
  assert.match(css, /--fq-brand-primary: #047857;/);
  assert.match(css, /\[data-theme="dark"\]/);
  assert.match(css, /--fq-brand-primary: #10B981;/);
  assert.equal(ui.statusVariant('paid'), 'success');
  assert.equal(ui.statusVariant('pending'), 'warning');
  assert.equal(ui.statusVariant('cancelled'), 'danger');
  assert.equal(ui.formatStatusLabel('partially_fulfilled'), 'partially fulfilled');
});

test('all light and dark semantic token pairs pass WCAG 2.2 AA (>= 4.5:1)', async () => {
  const ui = await import('../dist/index.js');
  for (const [mode, palette] of [
    ['light', ui.DEFAULT_FERQORA_TOKENS.semantic],
    ['dark', ui.DEFAULT_FERQORA_TOKENS.semantic_dark],
  ]) {
    for (const [bgKey, fgKey, minRatio] of REQUIRED_WCAG_PAIRS) {
      const ratio = ui.contrastRatio(palette[bgKey], palette[fgKey]);
      assert.ok(
        ratio >= minRatio,
        `WCAG 2.2 AA failure (${mode}) for ${bgKey}/${fgKey}: ${ratio.toFixed(2)}:1 < ${minRatio}:1`
      );
    }
  }
});

test('master brand SVG assets and renderFerqoraMarkSvg are valid', async () => {
  const ui = await import('../dist/index.js');
  const expectedFiles = [
    'ferqora-mark.svg',
    'ferqora-mark-reversed.svg',
    'ferqora-mark-mono.svg',
    'ferqora-lockup-light.svg',
    'ferqora-lockup-dark.svg',
    'ferqora-cloud-lockup-dark.svg',
    'favicon.svg',
    'og-card.svg',
  ];
  for (const file of expectedFiles) {
    const full = path.join(rootDir, 'brand', file);
    assert.ok(fs.existsSync(full), `Missing brand asset ${file}`);
    const content = fs.readFileSync(full, 'utf8');
    assert.match(content, /<svg\b/);
  }

  const expectedPngs = [
    'favicon-32x32.png',
    'apple-touch-icon.png',
    'app-icon-512.png',
    'app-icon-1024.png',
    'ferqora-mark-512.png',
    'ferqora-mark-reversed-512.png',
    'ferqora-mark-mono-512.png',
    'ferqora-lockup-light-2x.png',
    'ferqora-lockup-dark-2x.png',
    'ferqora-cloud-lockup-dark-2x.png',
    'og-card.png',
  ];
  const pngMagic = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  for (const file of expectedPngs) {
    const full = path.join(rootDir, 'brand', 'png', file);
    assert.ok(fs.existsSync(full), `Missing PNG brand asset ${file}`);
    const header = fs.readFileSync(full).subarray(0, 8);
    assert.ok(header.equals(pngMagic), `Invalid PNG signature in ${file}`);
  }

  const darkSvg = ui.renderFerqoraMarkSvg({ size: 28, theme: 'dark' });
  assert.match(darkSvg, /viewBox="0 0 64 64"/);
  assert.match(darkSvg, /#10B981/);
});
