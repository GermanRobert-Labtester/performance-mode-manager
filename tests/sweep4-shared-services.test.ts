import assert from 'node:assert/strict';
import test from 'node:test';
import { AmdGpuTuningService } from '../branches/shared/tuning/amd-gpu-tuning-service.js';
import { StorageCleanupService } from '../branches/shared/monitoring/storage-cleanup-service.js';
import { parseDuOutput } from '../branches/shared/monitoring/storage-cleanup-intelligence.js';
import { DockerService } from '../branches/shared/monitoring/docker-service.js';
import { KernelEventsService } from '../branches/shared/monitoring/kernel-events-service.js';
import {
  parseJournalLine,
  type KernelEvent,
} from '../branches/shared/monitoring/kernel-log-parser.js';
import {
  diffFirmwareValidationSnapshots,
  type FirmwareValidationSnapshot,
} from '../branches/shared/monitoring/firmware-validation-service.js';

test('parseDuOutput preserves the byte count emitted by du -sb', () => {
  assert.deepEqual(parseDuOutput('4096\t/tmp/cache\n', '/tmp/cache'), {
    label: '/tmp/cache',
    bytes: 4096,
    available: true,
  });
});

test('AMD DPM validation accepts only the closed kernel vocabulary', () => {
  const service = new AmdGpuTuningService();
  assert.equal(service.validateDpmLevel(' HIGH '), 'high');
  assert.equal(service.validateDpmLevel('turbo'), null);
});

test('AMD DPM rejects an invalid card before attempting a system write', async () => {
  const service = new AmdGpuTuningService();
  assert.deepEqual(await service.setPowerDpmLevel('../card0', 'high'), {
    success: false,
    error: 'Invalid card or performance level',
  });
});

test('storage cleanup propagates a privileged command failure', async () => {
  const service = new StorageCleanupService();
  const authSession = {
    async runPrivileged() {
      return { success: false, stderr: 'authentication cancelled' };
    },
  };

  assert.deepEqual(await service.executeCleanup('dnf-cache', { authSession }), {
    success: false,
    error: 'authentication cancelled',
  });
});

test('storage cleanup fails closed when a runner omits explicit success', async () => {
  const service = new StorageCleanupService();
  const authSession = {
    async runPrivileged() {
      return {};
    },
  };

  assert.deepEqual(await service.executeCleanup('dnf-cache', { authSession }), {
    success: false,
    error: 'Privileged cleanup failed',
  });
});

test('storage cleanup rejects non-executable and unknown action identifiers', async () => {
  const service = new StorageCleanupService();
  assert.equal((await service.executeCleanup('old-kernels')).success, false);
  assert.equal((await service.executeCleanup('__proto__')).success, false);
});

test('Docker mutations reject malformed identifiers before spawning commands', async () => {
  const service = new DockerService();
  assert.equal((await service.pauseContainer('abc;id')).success, false);
  assert.equal((await service.unpauseContainer(null)).success, false);
});

test('kernel event storage remains bounded and ordered', () => {
  const service = new KernelEventsService();
  service.pushEvents(Array.from({ length: 2005 }, (_, timestamp): KernelEvent => ({
    timestamp,
    message: `event ${timestamp}`,
    subsystem: 'other',
    subsystemLabel: 'Other',
    severity: 'info',
    source: 'journalctl',
  })).reverse());
  const events = service.getRecentEvents();
  assert.equal(events.length, 2000);
  assert.equal(events[0]?.timestamp, 5);
  assert.equal(events.at(-1)?.timestamp, 2004);
});

test('journal parser validates external JSON record fields', () => {
  assert.equal(parseJournalLine('{"MESSAGE":42,"__REALTIME_TIMESTAMP":"1000"}'), null);
  assert.equal(parseJournalLine('[]'), null);
});

test('firmware validation does not divide by a zero benchmark baseline', () => {
  const base: FirmwareValidationSnapshot = {
    label: 'pre',
    timestamp: 1,
    stats: {},
    bootProfile: null,
    diskFreeGb: 10,
    findingsCount: 0,
    benchmarkScore: 0,
    checks: { diskOk: true, findingsOk: true },
  };
  const post: FirmwareValidationSnapshot = { ...base, label: 'post', timestamp: 2, benchmarkScore: 10 };
  assert.deepEqual(diffFirmwareValidationSnapshots(base, post).regressions, []);
});
