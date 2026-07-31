import assert from 'node:assert/strict';
import test from 'node:test';
import {
  resolveRyzenadjProfile,
  buildRyzenadjSystemdUnit,
} from '../branches/shared/tuning/ryzenadj-service.js';

test('resolveRyzenadjProfile returns known APU presets', () => {
  const gaming = resolveRyzenadjProfile('gaming');
  assert.ok(gaming);
  assert.equal(gaming.stapmMw, 25_000);
  assert.equal(gaming.tctlC, 95);
});

test('buildRyzenadjSystemdUnit emits a valid unit with ryzenadj limits', () => {
  const profile = resolveRyzenadjProfile('battery');
  assert.ok(profile);
  const unit = buildRyzenadjSystemdUnit(profile);
  assert.ok(unit);
  assert.match(unit, /\[Unit\]/);
  assert.match(unit, /ryzenadj/);
  assert.match(unit, /--stapm-limit=15000/);
});