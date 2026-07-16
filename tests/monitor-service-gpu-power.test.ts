// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
import assert from 'node:assert/strict';
import test from 'node:test';
import { MonitorService } from '../branches/shared/monitoring/monitor-service.js';

test('sampleGpuEngineTimes returns a plain object keyed by pid without throwing', async () => {
  const service = new MonitorService();
  const result = await service.sampleGpuEngineTimes([process.pid, 1]);
  assert.equal(typeof result, 'object');
  assert.ok(result !== null);
  for (const value of Object.values(result)) {
    assert.ok(Number.isFinite(value) && value >= 0);
  }
});

test('sampleGpuEngineTimes ignores invalid pids without throwing', async () => {
  const service = new MonitorService();
  const result = await service.sampleGpuEngineTimes([-1, 'nope', null, undefined, 0]);
  assert.deepEqual(result, {});
});

test('findGpuPowerPath returns either null or a path ending in power1_input', async () => {
  const service = new MonitorService();
  const found = await service.findGpuPowerPath();
  assert.ok(found === null || found.endsWith('power1_input'));
});

test('readGpuPowerWatts returns a finite non-negative number', async () => {
  const service = new MonitorService();
  const watts = await service.readGpuPowerWatts();
  assert.ok(Number.isFinite(watts) && watts >= 0);
});

test('getProcessPower returns a correctly-shaped array and never throws', async () => {
  const service = new MonitorService();
  const result = await service.getProcessPower();
  assert.ok(Array.isArray(result));
  for (const entry of result) {
    assert.equal(typeof entry.pid, 'number');
    assert.equal(typeof entry.cpuPercent, 'number');
    assert.equal(typeof entry.estCpuPowerW, 'number');
    assert.equal(typeof entry.gpuPercent, 'number');
    assert.ok(entry.estGpuPowerW === null || typeof entry.estGpuPowerW === 'number');
  }
});
