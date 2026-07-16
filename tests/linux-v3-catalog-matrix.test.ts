// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
/**
 * Lightweight V3 catalog matrix — ensures V3 did not regress when V5 landed.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LINUX_V3_FEATURES, countImplemented, getFeatureById, listBySubsystem, SUBSYSTEMS,
  IMPLEMENTED_COLLECTORS,
} from '../branches/shared/linux-v3/feature-catalog.js';
import { assertCatalogFeature, assertUniqueIds } from './helpers/feature-shape.js';
import { getLinuxV3Snapshot } from '../branches/shared/linux-v3/index.js';
import { assertRuntimeFeature } from './helpers/feature-shape.js';

test('V3 catalog is 204 features', () => {
  assert.equal(LINUX_V3_FEATURES.length, 204);
  assertUniqueIds(LINUX_V3_FEATURES, { edition: 'v3' });
  assert.equal(countImplemented().implemented, 204);
});

// Sample every 4th feature for shape (51 tests) + boundaries
for (let i = 0; i < LINUX_V3_FEATURES.length; i += 4) {
  const meta = LINUX_V3_FEATURES[i];
  test(`V3 catalog sample #${meta.id} shape`, () => {
    assertCatalogFeature(meta, { edition: 'v3' });
    assert.ok(IMPLEMENTED_COLLECTORS.has(meta.id));
  });
}

const V3_BOUNDARIES = [
  [1, 'architecture'], [21, 'container-oci'], [39, 'dns'], [49, 'kernel-modules'],
  [195, 'cross-subsystem-v3'], [204, 'cross-subsystem-v3'],
];

for (const [id, sub] of V3_BOUNDARIES) {
  test(`V3 boundary #${id} subsystem ${sub}`, () => {
    assert.equal(getFeatureById(id)?.subsystem, sub);
  });
}

for (const sub of SUBSYSTEMS.slice(0, 12)) {
  test(`V3 subsystem ${sub} non-empty`, () => {
    assert.ok(listBySubsystem(sub).length > 0);
  });
}

test('V3 snapshot returns 204 runtime features with string statuses', async () => {
  const snap = await getLinuxV3Snapshot();
  assert.equal(Object.keys(snap.features).length, 204);
  // Spot-check first, middle, last
  for (const id of [1, 100, 204]) {
    assertRuntimeFeature(id, snap.features[id], { edition: 'v3-snapshot' });
  }
});
