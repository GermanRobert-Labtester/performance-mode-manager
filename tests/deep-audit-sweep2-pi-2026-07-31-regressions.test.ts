// Regressions for deep-audit-sweep2-pi-2026-07-31.md + 2.txt remediation.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fillFeatureRange, featureOrGuidance } from '../branches/shared/linux-deep/helpers.js';
import { sanitizePrivilegedContent } from '../branches/shared/tuning/privileged-file-write.js';
import { clamp, truncate, finiteNumber } from '../branches/gui/renderer-contracts.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('dead CSS .power-bar is gone; caution-badge stays (still used)', () => {
  const css = fs.readFileSync(path.join(root, 'branches/gui/gui-themes.css'), 'utf8');
  assert.equal(css.includes('.power-bar'), false);
  assert.ok(css.includes('.caution-badge'));
  assert.ok(css.includes('.automation-card-wide'));
});

test('unused barrels and orphaned modules are removed', () => {
  const gone = [
    'branches/shared/audit/index.ts',
    'branches/shared/qol/index.ts',
    'branches/shared/recovery/index.ts',
    'branches/shared/safety/index.ts',
    'branches/shared/verification/index.ts',
    'branches/shared/profiles-automation/index.ts',
    'branches/tui/monitor-mouse.ts',
    'branches/tui-go-bridge/ipc-server.ts',
  ];
  for (const rel of gone) {
    assert.equal(fs.existsSync(path.join(root, rel)), false, rel);
  }
});

test('fillFeatureRange + featureOrGuidance live in linux-deep (single contract)', () => {
  const map = fillFeatureRange(1, 3, (id) =>
    featureOrGuidance({ id, live: false, status: 'info', data: { n: id }, narrative: 'guidance', recommendations: ['do x'] }),
  );
  assert.equal(Object.keys(map).length, 3);
  assert.equal((map[1].data as { guidanceOnly: boolean }).guidanceOnly, true);
  // without id
  const row = featureOrGuidance({ live: true, status: 'ok', data: { a: 1 }, narrative: 'live' });
  assert.equal(row.status, 'ok');
  assert.equal((row.data as { a: number }).a, 1);
});

test('runDnf stub removed from dependency-service', () => {
  const src = fs.readFileSync(
    path.join(root, 'branches/shared/tuning/dependency-service.ts'),
    'utf8',
  );
  assert.equal(/\brunDnf\b/.test(src), false);
});

test('sanitizePrivilegedContent strips CR and NUL (SYM-01)', () => {
  // Trailing bare CR becomes a trailing LF (CR→LF normalization).
  assert.equal(sanitizePrivilegedContent('a\r\nb\x00c\r'), 'a\nbc\n');
  assert.equal(sanitizePrivilegedContent('x\0y'), 'xy');
});

test('renderer-contracts owns clamp/truncate/finiteNumber (BLOAT-02)', () => {
  assert.equal(clamp(150), 100);
  assert.equal(clamp(-5), 0);
  assert.equal(finiteNumber('12.5', 0), 12.5);
  assert.ok(truncate('abcdefghij', 5).endsWith('…'));
});

test('enhanced-index.html ships meta CSP (SEC-02)', () => {
  const html = fs.readFileSync(path.join(root, 'branches/gui/enhanced-index.html'), 'utf8');
  assert.ok(html.includes('Content-Security-Policy'));
  assert.ok(html.includes("object-src 'none'"));
  assert.ok(html.includes("img-src 'self' data:"));
});

test('main.ts resets session safety defaults on boot (SEC-01)', () => {
  const src = fs.readFileSync(path.join(root, 'branches/gui/main.ts'), 'utf8');
  assert.ok(src.includes('resetSessionSafetyDefaults()'));
});

test('package.json validate includes gofmt gate (L-06)', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.ok(String(pkg.scripts.validate).includes('check:gofmt'));
  assert.ok(pkg.scripts['check:gofmt']);
});
