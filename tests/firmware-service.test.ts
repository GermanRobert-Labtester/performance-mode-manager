// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
import assert from 'node:assert/strict';
import test from 'node:test';
import { FirmwareService } from '../branches/shared/monitoring/firmware-service.js';

test('getFirmwareDashboard returns fwupd, policies, and platform sections', async () => {
  const service = new FirmwareService();
  const dashboard = await service.getFirmwareDashboard();
  assert.ok(dashboard.timestamp > 0);
  assert.ok(dashboard.fwupd);
  assert.ok(dashboard.policies);
  assert.ok(dashboard.platform);
  assert.ok(dashboard.oem);
  assert.ok(Array.isArray(dashboard.devices));
});

test('getRefreshTimerStatus reports fwupd-refresh.timer state', async () => {
  const service = new FirmwareService();
  const timer = await service.getRefreshTimerStatus();
  assert.equal(typeof timer.enabled, 'boolean');
});