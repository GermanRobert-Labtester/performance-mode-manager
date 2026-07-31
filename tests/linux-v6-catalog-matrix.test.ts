import assert from 'node:assert/strict';
import test from 'node:test';
import {
  LINUX_V6_FEATURES,
  SUBSYSTEMS,
  getFeatureById,
} from '../branches/shared/linux-v6/feature-catalog.js';
import { existsSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

function sourcePath(relativePath: string) {
  const requested = join(root, relativePath);
  if (existsSync(requested) || !relativePath.endsWith('.js')) return requested;
  const typescript = join(root, `${relativePath.slice(0, -3)}.ts`);
  return existsSync(typescript) ? typescript : requested;
}

test('catalog ids are contiguous 1..200', () => {
  for (let i = 1; i <= 200; i += 1) {
    assert.equal(getFeatureById(i)?.id, i, `missing ${i}`);
  }
});

test('each feature has required metadata fields', () => {
  for (const f of LINUX_V6_FEATURES) {
    assert.ok(f.title?.length > 3, String(f.id));
    assert.ok(SUBSYSTEMS.includes(f.subsystem), f.subsystem);
    assert.ok(['low', 'medium', 'high'].includes(f.complexity), String(f.id));
    assert.ok(Array.isArray(f.interfaces) && f.interfaces.length > 0, String(f.id));
    assert.ok(f.moduleKey);
    assert.ok(f.collector);
  }
});

test('wiring files mention linux-v6 / LinuxV6', () => {
  const files = [
    'branches/gui/main.js',
    'branches/gui/preload.cts',
    'branches/gui/gui-renderer.js',
    'branches/gui/gui-linux-v6.js',
    'branches/gui/ipc/linuxV6.js',
    'branches/gui/enhanced-index.html',
    'branches/tui/tui-app.ts',
    'branches/tui/screens/linux-v6.ts',
    'branches/shared/ui/action-registry.js',
    'branches/shared/ui/search-providers.js',
    'branches/shared/diagnosis/diagnosis-service.ts',
    'branches/shared/diagnosis/rules/linux-v6-risk.ts',
    'branches/shared/headless-api-service.js',
    'branches/shared/codex/codex-diagnostics-service.js',
    'branches/shared/qol/nl-command-parser.js',
  ];
  for (const rel of files) {
    const text = readFileSync(sourcePath(rel), 'utf8');
    assert.ok(/linux-v6|LinuxV6|linuxV6|nav\.linuxV6/.test(text), `missing v6 wiring in ${rel}`);
  }
});

test('action registry has nav.linuxV6 with free key O', () => {
  const text = readFileSync(sourcePath('branches/shared/ui/action-registry.js'), 'utf8');
  assert.ok(text.includes("id: 'nav.linuxV6'"));
  assert.ok(text.includes("guiTab: 'linux-v6'"));
  assert.ok(text.includes("defaultKey: 'O'"));
});

test('preload exposes getLinuxV6Snapshot and explainLinuxV6', () => {
  const text = readFileSync(join(root, 'branches/gui/preload.cts'), 'utf8');
  assert.ok(text.includes('getLinuxV6Snapshot'));
  assert.ok(text.includes('explainLinuxV6'));
});
