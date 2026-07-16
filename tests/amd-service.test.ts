// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
import assert from 'node:assert/strict';
import test from 'node:test';
import { AmdService } from '../branches/shared/monitoring/amd-service.js';

test('getAmdSnapshot returns AMD hardware and telemetry sections', async () => {
  const service = new AmdService();
  const snapshot = await service.getAmdSnapshot();
  assert.ok(snapshot.timestamp > 0);
  assert.ok(snapshot.hardware);
  assert.ok(snapshot.ryzenadj);
  assert.ok(snapshot.pstate);
  assert.ok(snapshot.gpu);
  assert.ok(Array.isArray(snapshot.gpu.devices));
  assert.ok(snapshot.firmware);
  assert.ok(snapshot.rocm);
  assert.ok(snapshot.agesa);
  assert.ok(snapshot.kernelParams?.length > 0);
});

test('getAmdPstateSnapshot reads amd_pstate status when present', async () => {
  const service = new AmdService();
  const pstate = await service.getAmdPstateSnapshot();
  assert.ok(['active', 'passive', 'guided', 'disable', 'unknown'].includes(pstate.status));
});