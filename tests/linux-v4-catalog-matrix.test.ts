// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
/**
 * Per-feature catalog + runtime matrix for Linux V4 (110 features).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LINUX_V4_FEATURES, SUBSYSTEMS, getFeatureById, listBySubsystem, countImplemented,
  IMPLEMENTED_COLLECTORS,
} from '../branches/shared/linux-v4/feature-catalog.js';
import { getLinuxV4Snapshot } from '../branches/shared/linux-v4/index.js';
import {
  assertCatalogFeature, assertUniqueIds, assertContiguousIds, assertRuntimeFeature,
} from './helpers/feature-shape.js';

test('V4 catalog is exactly 110 contiguous ids', () => {
  assert.equal(LINUX_V4_FEATURES.length, 110);
  assertContiguousIds(LINUX_V4_FEATURES, { start: 1, end: 110, edition: 'v4' });
  assertUniqueIds(LINUX_V4_FEATURES, { edition: 'v4' });
});

test('V4 IMPLEMENTED_COLLECTORS covers every id', () => {
  assert.equal(countImplemented().implemented, 110);
  for (const f of LINUX_V4_FEATURES) {
    assert.ok(IMPLEMENTED_COLLECTORS.has(f.id));
  }
});

for (const meta of LINUX_V4_FEATURES) {
  test(`V4 catalog #${meta.id} "${meta.title}" shape`, () => {
    assertCatalogFeature(meta, { edition: 'v4' });
    assert.equal(getFeatureById(meta.id)?.id, meta.id);
  });
}

for (const sub of SUBSYSTEMS) {
  test(`V4 subsystem ${sub} is non-empty and ordered`, () => {
    const rows = listBySubsystem(sub);
    assert.ok(rows.length >= 1, sub);
    for (let i = 1; i < rows.length; i += 1) {
      assert.ok(rows[i].id > rows[i - 1].id, `${sub} not sorted`);
    }
  });
}

test('V4 snapshot runtime shapes for all 110 features', async () => {
  const snap = await getLinuxV4Snapshot();
  assert.equal(Object.keys(snap.features).length, 110);
  for (const meta of LINUX_V4_FEATURES) {
    assertRuntimeFeature(meta.id, snap.features[meta.id], { edition: 'v4-snapshot' });
  }
});

test('V4 titles unique', () => {
  const seen = new Set();
  for (const f of LINUX_V4_FEATURES) {
    assert.ok(!seen.has(f.title), `dup ${f.title}`);
    seen.add(f.title);
  }
});
