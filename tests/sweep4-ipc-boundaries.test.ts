import assert from 'node:assert/strict';
import test from 'node:test';

import {
  asBenchmarkSuiteOptions,
} from '../branches/shared/ipc-validators/benchmarking.js';
import { asProfileKey } from '../branches/shared/ipc-validators/profile.js';
import { resolveBenchmarkProfiles } from '../branches/gui/ipc/benchmarking.js';
import {
  normalizeLoopFindings,
  normalizeLoopProcesses,
  normalizeLoopStats,
} from '../branches/gui/ipc/optimizationLoop.js';

test('benchmark suite validator preserves canonical camel-case modes', () => {
  assert.equal(asBenchmarkSuiteOptions({ mode: 'applaunch' })?.mode, 'appLaunch');
  assert.equal(asBenchmarkSuiteOptions({ mode: 'THERMALSOAK' })?.mode, 'thermalSoak');
  assert.deepEqual(asBenchmarkSuiteOptions(null), {
    mode: 'quick',
    label: 'quick',
    skipSlow: false,
  });
});

test('profile A/B resolves keys to real profile objects and refuses unknown/custom rows', () => {
  const catalog = {
    balanced: { settings: { turbo: true } },
    performance: { settings: { turbo: true } },
    custom: { settings: {} },
  };
  const resolved = resolveBenchmarkProfiles(
    ['balanced', 'performance'],
    catalog,
    asProfileKey,
  );
  assert.deepEqual(resolved, [
    { key: 'balanced', profile: catalog.balanced },
    { key: 'performance', profile: catalog.performance },
  ]);
  assert.equal(resolveBenchmarkProfiles(['missing'], catalog, asProfileKey), null);
  assert.equal(resolveBenchmarkProfiles(['custom'], catalog, asProfileKey), null);
});

test('optimization-loop process boundary bounds and narrows monitor rows', () => {
  assert.deepEqual(normalizeLoopProcesses([
    { pid: 42, name: ' firefox ' },
    { pid: 1, comm: 'kernel' },
    { pid: 'bad', name: '' },
    null,
  ]), [
    { pid: 42, name: 'firefox' },
    { name: 'kernel' },
  ]);
});

test('optimization-loop stats translate flat monitor data into the loop contract', () => {
  assert.deepEqual(normalizeLoopStats(
    { cpu: 25, temp: 72, power: 18 },
    { battery: { capacity: 60, status: 'Discharging', powerNowW: 12 } },
  ), {
    cpu: { idlePct: 75, tempC: 72 },
    battery: { percent: 60 },
    power: { dischargeW: 12, drawW: 18, onBattery: true },
  });
});

test('optimization-loop finding boundary converts numeric confidence and rejects fake fixes', () => {
  const findings = normalizeLoopFindings([
    { id: 'valid', confidence: '0.8', suggestedFix: { type: 'applyProfile' } },
    { id: 'invalid-confidence', confidence: 'high', suggestedFix: 'command' },
  ]);
  assert.deepEqual(findings[0], {
    id: 'valid',
    confidence: 0.8,
    suggestedFix: { type: 'applyProfile' },
  });
  assert.deepEqual(findings[1], { id: 'invalid-confidence' });
});
