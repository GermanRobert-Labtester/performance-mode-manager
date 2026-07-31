import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isPidAlive,
  parsePersistedCgroupLimits,
  selectStaleLimits,
} from '../branches/shared/tuning/cgroup-limits-service.js';

test('parsePersistedCgroupLimits validates snapshot rows without dropping valid limits', () => {
  assert.deepEqual(parsePersistedCgroupLimits([
    { pid: 42, cpuCores: 2, memoryMb: 512, updatedAt: 123 },
    { pid: '43', cpuCores: Number.NaN, memoryMb: 1024, updatedAt: 'bad' },
    { pid: 1, cpuCores: 1, memoryMb: 64, updatedAt: 1 },
    null,
  ]), [
    { pid: 42, cpuCores: 2, memoryMb: 512, updatedAt: 123 },
    { pid: 43, cpuCores: null, memoryMb: 1024, updatedAt: 0 },
  ]);
});

test('selectStaleLimits keeps live PIDs and separates exited ones', () => {
  const limits = [
    { pid: 100, cpuCores: 1 },
    { pid: 200, memoryMb: 512 },
    { pid: 300, cpuCores: 2 },
  ];
  const alive = new Set([100, 300]);
  const { kept, stale } = selectStaleLimits(limits, pid => alive.has(pid));
  assert.deepEqual(kept.map(e => e.pid), [100, 300]);
  assert.deepEqual(stale.map(e => e.pid), [200]);
});

test('selectStaleLimits treats malformed entries as stale', () => {
  const limits = [null, { pid: 'x' }, { cpuCores: 1 }, { pid: 42 }];
  const { kept, stale } = selectStaleLimits(limits, () => true);
  assert.deepEqual(kept.map(e => e.pid), [42]);
  assert.equal(stale.length, 3);
});

test('selectStaleLimits tolerates a non-array input', () => {
  const { kept, stale } = selectStaleLimits(undefined, () => true);
  assert.deepEqual(kept, []);
  assert.deepEqual(stale, []);
});

test('isPidAlive rejects the reserved/invalid PIDs without probing', () => {
  assert.equal(isPidAlive(0), false);
  assert.equal(isPidAlive(1), false);
  assert.equal(isPidAlive(-5), false);
  assert.equal(isPidAlive(1.5), false);
});

test('isPidAlive reports this test process as alive', () => {
  assert.equal(isPidAlive(process.pid), true);
});
