// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
import assert from 'node:assert/strict';
import test from 'node:test';
import { computeGpuBusyPercents, estimateProcessPower } from '../branches/shared/monitoring/process-power-estimate.js';

test('computeGpuBusyPercents computes percent busy from a nanosecond delta', () => {
  const previous = { 100: 0 };
  const current = { 100: 500_000_000 }; // 0.5s of engine time
  const result = computeGpuBusyPercents(previous, current, 1000); // over 1s wall time
  assert.equal(result[100], 50);
});

test('computeGpuBusyPercents clamps to 100 when engine time exceeds wall-clock delta', () => {
  const previous = { 100: 0 };
  const current = { 100: 2_000_000_000 }; // 2s of engine time in 1s wall time (concurrent engines)
  const result = computeGpuBusyPercents(previous, current, 1000);
  assert.equal(result[100], 100);
});

test('computeGpuBusyPercents tolerates a counter reset (pid reused) as zero activity', () => {
  const previous = { 100: 900_000_000 };
  const current = { 100: 100_000_000 };
  const result = computeGpuBusyPercents(previous, current, 1000);
  assert.equal(result[100], 0);
});

test('computeGpuBusyPercents returns {} when there is no previous sample', () => {
  assert.deepEqual(computeGpuBusyPercents(null, { 100: 5 }, 1000), {});
});

test('estimateProcessPower apportions CPU power by CPU% share', () => {
  const processes = [
    { pid: 1, name: 'a', cpu: 30 },
    { pid: 2, name: 'b', cpu: 10 }
  ];
  const result = estimateProcessPower({ processes, totalPowerW: 8, totalGpuPowerW: 0 });
  const a = result.find(r => r.pid === 1);
  const b = result.find(r => r.pid === 2);
  assert.equal(a.estCpuPowerW, 6); // 30/40 * 8
  assert.equal(b.estCpuPowerW, 2); // 10/40 * 8
});

test('estimateProcessPower reports estGpuPowerW as null when no GPU power sensor exists', () => {
  const processes = [{ pid: 1, name: 'a', cpu: 10 }];
  const result = estimateProcessPower({ processes, gpuBusyPercents: { 1: 50 }, totalPowerW: 5, totalGpuPowerW: 0 });
  assert.equal(result[0].estGpuPowerW, null);
});

test('estimateProcessPower reports a real 0 (not null) when a sensor exists but this process is GPU-idle', () => {
  const processes = [
    { pid: 1, name: 'a', cpu: 10 },
    { pid: 2, name: 'b', cpu: 5 }
  ];
  const result = estimateProcessPower({ processes, gpuBusyPercents: { 2: 100 }, totalPowerW: 5, totalGpuPowerW: 10 });
  const a = result.find(r => r.pid === 1);
  assert.equal(a.estGpuPowerW, 0);
  assert.notEqual(a.estGpuPowerW, null);
});

test('estimateProcessPower filters out fully-idle processes', () => {
  const processes = [
    { pid: 1, name: 'busy', cpu: 5 },
    { pid: 2, name: 'idle', cpu: 0 }
  ];
  const result = estimateProcessPower({ processes, totalPowerW: 5, totalGpuPowerW: 0 });
  assert.equal(result.length, 1);
  assert.equal(result[0].name, 'busy');
});

test('estimateProcessPower sorts by combined estimated wattage descending', () => {
  const processes = [
    { pid: 1, name: 'low', cpu: 5 },
    { pid: 2, name: 'high', cpu: 30 }
  ];
  const result = estimateProcessPower({ processes, totalPowerW: 10, totalGpuPowerW: 0 });
  assert.equal(result[0].name, 'high');
  assert.equal(result[1].name, 'low');
});
