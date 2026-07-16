// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
import assert from 'node:assert/strict';
import test from 'node:test';
import { SystemIntelligenceService } from '../branches/shared/monitoring/system-intelligence-service.js';

test('getMemoryIntelligence returns structured zram and PSI data on this machine', async () => {
  const service = new SystemIntelligenceService();
  const memory = await service.getMemoryIntelligence();
  assert.ok(memory.timestamp > 0);
  assert.ok(Array.isArray(memory.zramDevices));
  assert.ok(memory.psi?.some || memory.psi?.full || memory.pressure);
});

test('getBootIntelligence captures systemd-analyze when available', async () => {
  const service = new SystemIntelligenceService({ historyFile: '/tmp/pmm-boot-history-test.json' });
  const boot = await service.getBootIntelligence({ recordSnapshot: false });
  if (boot.available) {
    assert.ok(boot.snapshot?.timing?.totalSec > 0);
    assert.ok(Array.isArray(boot.snapshot?.blame));
  } else {
    assert.ok(boot.reason);
  }
});

test('getStorageIntelligence lists block devices with scheduler recommendations', async () => {
  const service = new SystemIntelligenceService();
  const storage = await service.getStorageIntelligence();
  assert.ok(Array.isArray(storage.devices));
  if (storage.devices.length) {
    assert.ok(storage.devices[0].deviceClass);
    assert.ok(storage.devices[0].recommendation?.suggested);
  }
});

test('getCpuThermalIntelligence returns governor and thermal headroom', async () => {
  const service = new SystemIntelligenceService({
    thermalHistoryFile: '/tmp/pmm-thermal-history-test.json',
  });
  const cpuThermal = await service.getCpuThermalIntelligence({ recordHistory: false });
  assert.ok(cpuThermal.timestamp > 0);
  assert.ok(cpuThermal.governor?.recommended);
  assert.ok(Array.isArray(cpuThermal.zones));
});

test('getNetworkIntelligence probes DNS and sysctl state', async () => {
  const service = new SystemIntelligenceService();
  const network = await service.getNetworkIntelligence();
  assert.ok(network.timestamp > 0);
  assert.ok(network.sysctl);
  assert.ok(Array.isArray(network.dns?.probes));
});