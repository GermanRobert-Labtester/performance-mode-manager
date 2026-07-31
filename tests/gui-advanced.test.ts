import assert from 'node:assert/strict';
import test from 'node:test';

import {
  parseAdvancedCommand,
  parseAdvancedSnapshot,
} from '../branches/gui/gui-advanced.js';

test('advanced renderer builds only validated tuning commands', () => {
  assert.deepEqual(parseAdvancedCommand('applyRealtime', { pid: '42', priority: '80' }), {
    action: 'applyRealtime', pid: 42, priority: 80,
  });
  assert.deepEqual(parseAdvancedCommand('applyReadahead', { device: 'nvme0n1', kb: '128' }), {
    action: 'applyReadahead', device: 'nvme0n1', kb: 128,
  });
  assert.equal(parseAdvancedCommand('applyRealtime', { pid: '42;id', priority: '80' }), null);
  assert.equal(parseAdvancedCommand('applyReadahead', { device: '../sda', kb: '128' }), null);
  assert.equal(parseAdvancedCommand('applyReadahead', { device: 'sda', kb: '192' }), null);
  assert.equal(parseAdvancedCommand('applyIoScheduler', { device: 'sda', scheduler: 'none;id' }), null);
  assert.equal(parseAdvancedCommand('applyThp', { policy: 'sometimes' }), null);
});

test('advanced renderer validates snapshot actions and removes malformed rows', () => {
  const snapshot = parseAdvancedSnapshot({
    workload: 'audio',
    thp: {
      state: { policy: 'always', defragPolicy: 'madvise' },
      recommended: { policy: 'never', reason: 'Audio latency' },
    },
    realtime: {
      processes: [
        { pid: 42, comm: 'pipewire', policyName: 'SCHED_OTHER', recommendation: { command: 'chrt', priority: 80 } },
        { pid: 'bad', comm: 'bad', policyName: 'SCHED_OTHER' },
      ],
    },
    blockIo: {
      devices: [{
        name: 'nvme0n1', class: 'nvme', scheduler: 'none',
        recommendation: { scheduler: 'none', reason: 'NVMe' },
        readaheadRecommendation: { kb: 128, reason: 'bounded' },
      }],
    },
    tcp: {
      current: 'cubic', recommended: 'bbr',
      ranked: [{ algorithm: 'bbr', rttMs: 1, throughputMbps: 950 }],
    },
  });

  assert.ok(snapshot);
  assert.equal(snapshot.workload, 'audio');
  assert.equal(snapshot.realtime.processes.length, 1);
  assert.equal(snapshot.blockIo.devices[0]?.readaheadRecommendation?.kb, 128);
  assert.equal(snapshot.tcp?.ranked[0]?.algorithm, 'bbr');
  assert.equal(parseAdvancedSnapshot(null), null);
});
