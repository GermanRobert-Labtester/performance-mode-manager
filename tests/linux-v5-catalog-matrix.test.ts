// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
/**
 * Per-feature catalog matrix for Linux V5.
 * One named test per catalog entry so any drift (missing title, bad complexity,
 * empty interfaces) fails with an exact feature id — not a summary count.
 */
import test from 'node:test';
import {
  LINUX_V5_FEATURES, SUBSYSTEMS, getFeatureById, listBySubsystem, countImplemented,
  IMPLEMENTED_COLLECTORS,
} from '../branches/shared/linux-v5/feature-catalog.js';
import {
  assertCatalogFeature, assertUniqueIds, assertContiguousIds, ALLOWED_COMPLEXITIES,
} from './helpers/feature-shape.js';
import assert from 'node:assert/strict';

test('V5 catalog is exactly 240 contiguous ids', () => {
  assert.equal(LINUX_V5_FEATURES.length, 240);
  assertContiguousIds(LINUX_V5_FEATURES, { start: 1, end: 240, edition: 'v5' });
  assertUniqueIds(LINUX_V5_FEATURES, { edition: 'v5' });
});

test('V5 IMPLEMENTED_COLLECTORS covers every catalog id', () => {
  const stats = countImplemented();
  assert.equal(stats.implemented, 240);
  assert.equal(stats.pending, 0);
  for (const f of LINUX_V5_FEATURES) {
    assert.ok(IMPLEMENTED_COLLECTORS.has(f.id), `collector not marked implemented for #${f.id}`);
  }
});

test('V5 has exactly 24 subsystems and each has 10 features', () => {
  assert.equal(SUBSYSTEMS.length, 24);
  for (const sub of SUBSYSTEMS) {
    const rows = listBySubsystem(sub);
    assert.equal(rows.length, 10, `subsystem ${sub} should have 10 features`);
  }
});

// One test per feature — 240 tests
for (const meta of LINUX_V5_FEATURES) {
  test(`V5 catalog #${meta.id} "${meta.title}" shape`, () => {
    assertCatalogFeature(meta, { edition: 'v5' });
    const byId = getFeatureById(meta.id);
    assert.equal(byId, meta);
    assert.equal(byId.moduleKey, meta.subsystem,
      `moduleKey should match subsystem for #${meta.id}`);
  });
}

// Subsystem boundary markers
const BOUNDARIES = [
  [1, 'lvm-dm'], [11, 'netfs'], [21, 'dbus-polkit'], [31, 'keyrings'],
  [41, 'smartcard'], [51, 'bluetooth'], [61, 'usb'], [71, 'hid-input'],
  [81, 'camera-v4l2'], [91, 'graphics'], [101, 'desktop-xdg'], [111, 'fonts-a11y'],
  [121, 'gaming'], [131, 'remote-desktop'], [141, 'pcie-cxl'], [151, 'ras-edac'],
  [161, 'crypto-policy'], [171, 'supply-chain'], [181, 'kernel-lifecycle'],
  [191, 'process-ipc'], [201, 'firewall-overlay'], [211, 'removable-media'],
  [221, 'fs-fuse'], [231, 'android-mobile'],
];

for (const [id, sub] of BOUNDARIES) {
  test(`V5 subsystem boundary id ${id} is ${sub}`, () => {
    assert.equal(getFeatureById(id)?.subsystem, sub);
  });
}

test('V5 titles are unique (no copy-paste collisions)', () => {
  const titles = new Map();
  for (const f of LINUX_V5_FEATURES) {
    const key = f.title.toLowerCase();
    assert.ok(!titles.has(key), `duplicate title "${f.title}" (#${titles.get(key)} and #${f.id})`);
    titles.set(key, f.id);
  }
});

test('V5 collector keys are unique within subsystem', () => {
  for (const sub of SUBSYSTEMS) {
    const seen = new Set();
    for (const f of listBySubsystem(sub)) {
      assert.ok(!seen.has(f.collector), `duplicate collector ${f.collector} in ${sub}`);
      seen.add(f.collector);
    }
  }
});

test('V5 complexity distribution includes low medium and high', () => {
  const counts = Object.fromEntries(ALLOWED_COMPLEXITIES.map(c => [c, 0]));
  for (const f of LINUX_V5_FEATURES) counts[f.complexity] += 1;
  assert.ok(counts.low > 0);
  assert.ok(counts.medium > 0);
  assert.ok(counts.high > 0);
});
