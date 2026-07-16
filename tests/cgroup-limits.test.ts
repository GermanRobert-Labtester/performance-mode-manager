// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
import assert from 'node:assert/strict';
import test from 'node:test';
import { selectStaleLimits, isPidAlive } from '../branches/shared/tuning/cgroup-limits-service.js';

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
