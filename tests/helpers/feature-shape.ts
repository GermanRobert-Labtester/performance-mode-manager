// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
/**
 * Shared invariants for linux-v{3,4,5} feature payloads and catalog rows.
 * Used by the deep-matrix suite so shape rules cannot drift between editions.
 */
import assert from 'node:assert/strict';

export const ALLOWED_FEATURE_STATUSES = Object.freeze([
  'ok', 'info', 'warning', 'error', 'unavailable', 'critical', 'healthy',
]);

export const ALLOWED_COMPLEXITIES = Object.freeze(['low', 'medium', 'high']);

/** Catalog row contract (static metadata). */
export function assertCatalogFeature(f, { edition = 'v?' } = {}) {
  assert.ok(f && typeof f === 'object', `${edition} catalog row missing`);
  assert.equal(typeof f.id, 'number', `${edition} feature id must be number`);
  assert.ok(Number.isInteger(f.id) && f.id > 0, `${edition} #${f.id} invalid id`);
  assert.equal(typeof f.subsystem, 'string', `${edition} #${f.id} subsystem`);
  assert.ok(f.subsystem.length > 0, `${edition} #${f.id} empty subsystem`);
  assert.equal(typeof f.title, 'string', `${edition} #${f.id} title`);
  assert.ok(f.title.trim().length >= 3, `${edition} #${f.id} title too short`);
  assert.ok(ALLOWED_COMPLEXITIES.includes(f.complexity),
    `${edition} #${f.id} bad complexity ${f.complexity}`);
  assert.ok(Array.isArray(f.interfaces), `${edition} #${f.id} interfaces array`);
  assert.ok(f.interfaces.length >= 1, `${edition} #${f.id} needs ≥1 interface`);
  for (const iface of f.interfaces) {
    assert.equal(typeof iface, 'string', `${edition} #${f.id} interface not string`);
    assert.ok(iface.length > 0, `${edition} #${f.id} empty interface`);
  }
  assert.equal(typeof f.moduleKey, 'string', `${edition} #${f.id} moduleKey`);
  assert.equal(typeof f.collector, 'string', `${edition} #${f.id} collector`);
  assert.ok(f.collector.length > 0, `${edition} #${f.id} empty collector`);
}

/** Runtime feature payload contract (from collectors / snapshot). */
export function assertRuntimeFeature(id, feat, { edition = 'v?' } = {}) {
  assert.ok(feat && typeof feat === 'object', `${edition} feature ${id} missing payload`);
  assert.equal(typeof feat.status, 'string',
    `${edition} feature ${id} status must be string (got ${typeof feat.status})`);
  assert.ok(ALLOWED_FEATURE_STATUSES.includes(feat.status),
    `${edition} feature ${id} illegal status "${feat.status}"`);
  assert.ok(feat.data == null || typeof feat.data === 'object',
    `${edition} feature ${id} data must be object or null`);
  assert.equal(typeof feat.narrative, 'string',
    `${edition} feature ${id} narrative must be string`);
  assert.ok(feat.narrative.trim().length > 0,
    `${edition} feature ${id} empty narrative hides failures`);
  assert.ok(Array.isArray(feat.recommendations),
    `${edition} feature ${id} recommendations must be array`);
  for (const rec of feat.recommendations) {
    assert.equal(typeof rec, 'string',
      `${edition} feature ${id} recommendation not string`);
  }
  // Boolean status was a real production bug (makeFeature(true, ...))
  assert.notEqual(feat.status, true);
  assert.notEqual(feat.status, false);
}

/** Collector result envelope. */
export function assertCollectorResult(result, { start, end, moduleKey, edition = 'v?' } = {}) {
  assert.ok(result && typeof result === 'object', `${edition} ${moduleKey} empty result`);
  assert.equal(typeof result.available, 'boolean',
    `${edition} ${moduleKey} available must be boolean`);
  assert.ok(result.features && typeof result.features === 'object',
    `${edition} ${moduleKey} features object required`);
  for (let id = start; id <= end; id += 1) {
    assert.ok(result.features[id] || result.features[String(id)],
      `${edition} ${moduleKey} missing feature id ${id}`);
    const feat = result.features[id] ?? result.features[String(id)];
    assertRuntimeFeature(id, feat, { edition });
  }
  // No unexpected IDs outside range
  for (const key of Object.keys(result.features)) {
    const id = Number.parseInt(key, 10);
    assert.ok(id >= start && id <= end,
      `${edition} ${moduleKey} leaked feature id ${id} outside ${start}-${end}`);
  }
}

export function assertUniqueIds(features, { edition = 'v?' } = {}) {
  const seen = new Set();
  for (const f of features) {
    assert.ok(!seen.has(f.id), `${edition} duplicate feature id ${f.id}`);
    seen.add(f.id);
  }
}

export function assertContiguousIds(features, { start, end, edition = 'v?' } = {}) {
  const ids = features.map(f => f.id).sort((a, b) => a - b);
  assert.equal(ids[0], start, `${edition} first id`);
  assert.equal(ids[ids.length - 1], end, `${edition} last id`);
  for (let i = 0; i < ids.length; i += 1) {
    assert.equal(ids[i], start + i, `${edition} gap at expected ${start + i}`);
  }
}
