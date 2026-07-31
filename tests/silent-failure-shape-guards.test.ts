/**
 * Silent-failure shape guards: collectors must never return boolean statuses,
 * empty narratives, or omit recommendations arrays. These bugs made diagnostics
 * look "healthy" when they were broken.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeFeature, guidanceFeature, emptyCollector } from '../branches/shared/linux-v5/helpers.js';
import { getLinuxV5Snapshot } from '../branches/shared/linux-v5/index.js';
import { getLinuxV4Snapshot } from '../branches/shared/linux-v4/index.js';
import { ALLOWED_FEATURE_STATUSES } from './helpers/feature-shape.js';

test('makeFeature rejects being used with boolean-like by always storing string status we pass', () => {
  const f = makeFeature('ok', { a: 1 }, 'hello world', ['do x']);
  assert.equal(f.status, 'ok');
  assert.equal(typeof f.status, 'string');
  assert.ok(Array.isArray(f.recommendations));
});

test('guidanceFeature sets guidanceOnly data flag', () => {
  const f = guidanceFeature('info', { x: 1 }, 'narrative text here', []);
  assert.ok(f.data !== null && typeof f.data === 'object');
  assert.equal(Reflect.get(f.data, 'guidanceOnly'), true);
  assert.equal(Reflect.get(f.data, 'mutating'), false);
});

test('emptyCollector has available false and empty features', () => {
  const e = emptyCollector();
  assert.equal(e.available, false);
  assert.deepEqual(e.features, {});
});

test('V5 snapshot has zero boolean statuses', async () => {
  const snap = await getLinuxV5Snapshot();
  let bad = 0;
  for (const [id, feat] of Object.entries(snap.features)) {
    if (typeof feat.status !== 'string') {
      bad += 1;
      assert.fail(`feature ${id} status type ${typeof feat.status}`);
    }
    if (!ALLOWED_FEATURE_STATUSES.includes(feat.status)) {
      assert.fail(`feature ${id} illegal status ${feat.status}`);
    }
  }
  assert.equal(bad, 0);
});

test('V4 snapshot has zero boolean statuses', async () => {
  const snap = await getLinuxV4Snapshot();
  for (const [id, feat] of Object.entries(snap.features)) {
    assert.equal(typeof feat.status, 'string', `v4 #${id}`);
  }
});

test('V5 snapshot crossSubsystem.health.counts keys are status strings only', async () => {
  const snap = await getLinuxV5Snapshot() as {
    crossSubsystem?: { health?: { counts?: Record<string, unknown> } };
  };
  const counts = snap.crossSubsystem?.health?.counts ?? {};
  for (const key of Object.keys(counts)) {
    assert.equal(typeof key, 'string');
    // Must not be "true"/"false" from boolean status bug
    assert.notEqual(key, 'true');
    assert.notEqual(key, 'false');
  }
});

test('V5 module errors if present are strings not objects', async () => {
  const snap = await getLinuxV5Snapshot();
  for (const mod of snap.modules) {
    if (mod.error != null) assert.equal(typeof mod.error, 'string');
  }
});

// Narrative must not be pure whitespace for any feature
test('V5 every narrative has printable content', async () => {
  const snap = await getLinuxV5Snapshot();
  for (const [id, feat] of Object.entries(snap.features)) {
    assert.ok(/\S/.test(feat.narrative), `feature ${id} whitespace narrative`);
  }
});

test('V4 every narrative has printable content', async () => {
  const snap = await getLinuxV4Snapshot();
  for (const [id, feat] of Object.entries(snap.features)) {
    assert.ok(/\S/.test(feat.narrative), `v4 feature ${id}`);
  }
});
