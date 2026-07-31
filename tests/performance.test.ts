import assert from 'node:assert/strict';
import test from 'node:test';
import { MonitorService } from '../branches/shared/monitoring/monitor-service.js';

test('extended monitoring reuses the filesystem sample for the root disk card', async () => {
  const service = new MonitorService();
  let allDiskReads = 0;
  let fallbackReads = 0;
  service.readPerCoreCpuUsage = async () => [];
  service.readNetworkThroughput = async () => ({ rxBytesPerSec: 0, txBytesPerSec: 0 });
  service.readUptime = async () => 1;
  service.readLoadAverage = async () => ({ one: 0, five: 0, fifteen: 0 });
  service.readCpuDetails = async () => ({
    governor: null,
    curFreqMhz: null,
    minFreqMhz: null,
    maxFreqMhz: null,
    turbo: null,
    modelName: null,
    coreCount: null,
    epp: null,
    eppAvailable: [],
  });
  service.readMemDetails = async () => null;
  service.readAllDisks = async () => {
    allDiskReads += 1;
    return [{ target: '/', sizeBytes: 1000, usedBytes: 250, usedPercent: 25 }];
  };
  service.readDiskUsage = async () => {
    fallbackReads += 1;
    return null;
  };
  service.readBattery = async () => null;
  service.readTopProcesses = async () => [];
  service.readSysInfo = async () => ({});

  const stats = await service.getExtendedStats();
  assert.deepEqual(stats.disk, { usedPercent: 25, total: 1000, used: 250 });
  assert.equal(allDiskReads, 1);
  assert.equal(fallbackReads, 0);
});
