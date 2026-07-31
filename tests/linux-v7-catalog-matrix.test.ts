import assert from 'node:assert/strict';
import test from 'node:test';
import {
  LINUX_V7_FEATURES,
  SUBSYSTEMS,
  getFeatureById,
} from '../branches/shared/linux-v7/feature-catalog.js';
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

test('ids contiguous 1..200', () => {
  for (let i = 1; i <= 200; i += 1) assert.equal(getFeatureById(i)?.id, i);
});

test('metadata fields present', () => {
  for (const f of LINUX_V7_FEATURES) {
    assert.ok(f.title?.length > 3);
    assert.ok(SUBSYSTEMS.includes(f.subsystem));
    assert.ok(['low', 'medium', 'high'].includes(f.complexity));
    assert.ok(f.interfaces?.length);
  }
});

test('wiring files mention linux-v7', () => {
  for (const rel of [
    'branches/gui/main.js',
    'branches/gui/preload.cts',
    'branches/gui/gui-renderer.js',
    'branches/gui/gui-linux-v7.js',
    'branches/gui/ipc/linuxV7.js',
    'branches/gui/enhanced-index.html',
    'branches/tui/tui-app.ts',
    'branches/tui/screens/linux-v7.ts',
    'branches/shared/ui/action-registry.js',
    'branches/shared/ui/search-providers.js',
    'branches/shared/diagnosis/diagnosis-service.ts',
    'branches/shared/diagnosis/rules/linux-v7-risk.ts',
    'branches/shared/headless-api-service.js',
    'branches/shared/codex/codex-diagnostics-service.js',
    'branches/shared/qol/nl-command-parser.js',
  ]) {
    const text = readFileSync(sourcePath(rel), 'utf8');
    assert.ok(/linux-v7|LinuxV7|linuxV7|nav\.linuxV7/.test(text), rel);
  }
});

test('nav.linuxV7 uses free key D', () => {
  const text = readFileSync(sourcePath('branches/shared/ui/action-registry.js'), 'utf8');
  assert.ok(text.includes("id: 'nav.linuxV7'"));
  assert.ok(text.includes("defaultKey: 'D'"));
  assert.ok(text.includes("guiTab: 'linux-v7'"));
});
