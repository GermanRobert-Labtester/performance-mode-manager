// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
import assert from 'node:assert/strict';
import test from 'node:test';
import { PlatformService } from '../branches/shared/monitoring/platform-service.js';

test('getPlatformSnapshot returns battery, adaptive, pci, and hybrid data', async () => {
  const service = new PlatformService();
  const snapshot = await service.getPlatformSnapshot();
  assert.ok(snapshot.timestamp > 0);
  assert.ok(snapshot.battery);
  assert.ok(snapshot.adaptive);
  assert.ok(snapshot.pci);
  assert.ok(snapshot.psu);
  assert.ok(snapshot.hybrid);
});

test('getBatteryHealth reports Lenovo ideapad conservation when present', async () => {
  const service = new PlatformService();
  const battery = await service.getBatteryHealth();
  assert.ok(Array.isArray(battery.supplies));
});