/**
 * Shared invariants for linux-v{3,4,5} feature payloads and catalog rows.
 * Used by the deep-matrix suite so shape rules cannot drift between editions.
 */
import assert from 'node:assert/strict';

export const ALLOWED_FEATURE_STATUSES = Object.freeze([
  'ok', 'info', 'warning', 'error', 'unavailable', 'critical', 'healthy',
]);

export const ALLOWED_COMPLEXITIES = Object.freeze(['low', 'medium', 'high']);

interface EditionOptions {
  readonly edition?: string;
}

interface RangeOptions extends EditionOptions {
  readonly start: number;
  readonly end: number;
}

interface CollectorOptions extends RangeOptions {
  readonly moduleKey: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Catalog row contract (static metadata). */
export function assertCatalogFeature(f: unknown, { edition = 'v?' }: EditionOptions = {}): void {
  assert.ok(isRecord(f), `${edition} catalog row missing`);
  const id = f.id;
  assert.equal(typeof id, 'number', `${edition} feature id must be number`);
  assert.ok(typeof id === 'number' && Number.isInteger(id) && id > 0, `${edition} #${String(id)} invalid id`);
  assert.equal(typeof f.subsystem, 'string', `${edition} #${f.id} subsystem`);
  assert.ok(typeof f.subsystem === 'string' && f.subsystem.length > 0, `${edition} #${id} empty subsystem`);
  assert.equal(typeof f.title, 'string', `${edition} #${f.id} title`);
  assert.ok(typeof f.title === 'string' && f.title.trim().length >= 3, `${edition} #${id} title too short`);
  assert.ok(typeof f.complexity === 'string' && ALLOWED_COMPLEXITIES.includes(f.complexity),
    `${edition} #${id} bad complexity ${String(f.complexity)}`);
  const interfaces = f.interfaces;
  assert.ok(Array.isArray(interfaces), `${edition} #${f.id} interfaces array`);
  assert.ok(interfaces.length >= 1, `${edition} #${id} needs ≥1 interface`);
  for (const iface of interfaces) {
    assert.equal(typeof iface, 'string', `${edition} #${f.id} interface not string`);
    assert.ok(iface.length > 0, `${edition} #${f.id} empty interface`);
  }
  assert.equal(typeof f.moduleKey, 'string', `${edition} #${f.id} moduleKey`);
  assert.equal(typeof f.collector, 'string', `${edition} #${f.id} collector`);
  assert.ok(typeof f.collector === 'string' && f.collector.length > 0, `${edition} #${id} empty collector`);
}

/** Runtime feature payload contract (from collectors / snapshot). */
export function assertRuntimeFeature(id: number, feat: unknown, { edition = 'v?' }: EditionOptions = {}): void {
  assert.ok(isRecord(feat), `${edition} feature ${id} missing payload`);
  assert.equal(typeof feat.status, 'string',
    `${edition} feature ${id} status must be string (got ${typeof feat.status})`);
  assert.ok(typeof feat.status === 'string' && ALLOWED_FEATURE_STATUSES.includes(feat.status),
    `${edition} feature ${id} illegal status "${String(feat.status)}"`);
  assert.ok(feat.data == null || typeof feat.data === 'object',
    `${edition} feature ${id} data must be object or null`);
  assert.equal(typeof feat.narrative, 'string',
    `${edition} feature ${id} narrative must be string`);
  assert.ok(typeof feat.narrative === 'string' && feat.narrative.trim().length > 0,
    `${edition} feature ${id} empty narrative hides failures`);
  assert.ok(Array.isArray(feat.recommendations),
    `${edition} feature ${id} recommendations must be array`);
  for (const rec of Array.isArray(feat.recommendations) ? feat.recommendations : []) {
    assert.equal(typeof rec, 'string',
      `${edition} feature ${id} recommendation not string`);
  }
  // Boolean status was a real production bug (makeFeature(true, ...))
  assert.notEqual(feat.status, true);
  assert.notEqual(feat.status, false);
}

/** Collector result envelope. */
export function assertCollectorResult(result: unknown, { start, end, moduleKey, edition = 'v?' }: CollectorOptions): void {
  assert.ok(isRecord(result), `${edition} ${moduleKey} empty result`);
  assert.equal(typeof result.available, 'boolean',
    `${edition} ${moduleKey} available must be boolean`);
  assert.ok(isRecord(result.features),
    `${edition} ${moduleKey} features object required`);
  for (let id = start; id <= end; id += 1) {
    const feat = result.features[String(id)];
    assert.ok(feat,
      `${edition} ${moduleKey} missing feature id ${id}`);
    assertRuntimeFeature(id, feat, { edition });
  }
  // No unexpected IDs outside range
  for (const key of Object.keys(result.features)) {
    const id = Number.parseInt(key, 10);
    assert.ok(id >= start && id <= end,
      `${edition} ${moduleKey} leaked feature id ${id} outside ${start}-${end}`);
  }
}

export function assertUniqueIds(features: readonly unknown[], { edition = 'v?' }: EditionOptions = {}): void {
  const seen = new Set<unknown>();
  for (const f of features) {
    assert.ok(isRecord(f), `${edition} feature row missing`);
    assert.ok(!seen.has(f.id), `${edition} duplicate feature id ${String(f.id)}`);
    seen.add(f.id);
  }
}

export function assertContiguousIds(features: readonly unknown[], { start, end, edition = 'v?' }: RangeOptions): void {
  const ids = features
    .filter(isRecord)
    .map(feature => feature.id)
    .filter((id): id is number => typeof id === 'number' && Number.isFinite(id))
    .sort((a, b) => a - b);
  assert.equal(ids[0], start, `${edition} first id`);
  assert.equal(ids[ids.length - 1], end, `${edition} last id`);
  for (let i = 0; i < ids.length; i += 1) {
    assert.equal(ids[i], start + i, `${edition} gap at expected ${start + i}`);
  }
}
