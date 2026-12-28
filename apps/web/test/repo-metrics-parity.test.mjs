import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../../..');
const SITE_TS = fs.readFileSync(path.resolve(__dirname, '../src/config/site.ts'), 'utf8');
const METRICS_BLOCK = SITE_TS.split('export const VERIFIED_METRICS')[1] ?? '';

function extractMetric(key) {
  const m = METRICS_BLOCK.match(new RegExp(`${key}:\\s*['"]?([^,'"\n]+)['"]?`));
  assert.ok(m, `Could not find metric ${key} in VERIFIED_METRICS`);
  return m[1].trim();
}

test('apps/web VERIFIED_METRICS stay 100% synchronized with live repository artifacts (zero mock data)', () => {
  const cargoToml = fs.readFileSync(path.join(REPO_ROOT, 'Cargo.toml'), 'utf8');
  const membersSection = cargoToml.split('members = [')[1].split(']')[0];
  const memberList = [...membersSection.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  const domainCrates = memberList.filter((m) => m.startsWith('crates/')).length;
  const binaryApps = memberList.filter((m) => m.startsWith('apps/')).length;

  assert.equal(Number(extractMetric('rustWorkspaceCrates')), memberList.length);
  assert.equal(Number(extractMetric('domainLibraryCrates')), domainCrates);
  assert.equal(Number(extractMetric('binaryApps')), binaryApps);
  assert.match(cargoToml, /unsafe_code\s*=\s*"forbid"/);
  assert.equal(Number(extractMetric('unsafeBlocks')), 0);
  assert.match(cargoToml, new RegExp(`rust-version\\s*=\\s*"${extractMetric('rustMsrv')}"`));

  const migrationsDir = path.join(REPO_ROOT, 'db/migrations');
  const upMigrations = fs.readdirSync(migrationsDir).filter((f) => f.endsWith('.up.sql')).length;
  assert.equal(Number(extractMetric('pgMigrations')), upMigrations);

  const openApi = fs.readFileSync(path.join(REPO_ROOT, 'specs/openapi-v1.yaml'), 'utf8');
  const pathsCount = [...openApi.matchAll(/^  \/[^:]+:/gm)].length;
  const opsCount = [...openApi.matchAll(/^\s+operationId:/gm)].length;
  assert.equal(Number(extractMetric('openApiPaths')), pathsCount);
  assert.equal(Number(extractMetric('openApiOperations')), opsCount);

  const mcpSource = fs.readFileSync(path.join(REPO_ROOT, 'packages/mcp-server/src/server.mjs'), 'utf8');
  const mcpToolCount = [...mcpSource.matchAll(/^\s+name:\s+'[a-z0-9_]+',/gm)].length;
  assert.equal(Number(extractMetric('mcpTools')), mcpToolCount);
});
