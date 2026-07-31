import assert from 'node:assert/strict';
import test from 'node:test';

import {
  parseStabilityCommand,
  parseStabilitySnapshot,
} from '../branches/gui/gui-stability.js';

test('stability renderer builds only allowlisted privileged commands', () => {
  assert.deepEqual(parseStabilityCommand('watchdog', { key: 'watchdog_thresh', value: '10' }), {
    action: 'watchdog',
    key: 'watchdog_thresh',
    value: 10,
  });
  assert.deepEqual(parseStabilityCommand('ionice', {
    pid: '42', class: '2', level: '4',
  }), { action: 'ionice', pid: 42, ioClass: 2, level: 4 });
  assert.equal(parseStabilityCommand('watchdog', { key: 'kernel.core_pattern', value: '1' }), null);
  assert.equal(parseStabilityCommand('nice', { pid: '1', nice: '-10' }), null);
  assert.equal(parseStabilityCommand('ionice', { pid: '42', class: '4', level: '0' }), null);
  assert.equal(parseStabilityCommand('scheduler-preset', { preset: '../custom' }), null);
  assert.equal(parseStabilityCommand('unknown', {}), null);
});

test('stability renderer validates snapshot rows and closes scheduler preset ids', () => {
  const snapshot = parseStabilitySnapshot({
    alerts: ['watchdog mismatch', 17],
    watchdog: {
      values: [{ key: 'watchdog_thresh', current: 10 }, { key: null, current: 1 }],
      recommendations: [{ key: 'watchdog_thresh', recommended: 20 }],
      hardware: { devWatchdog: true, sp5100Loaded: false },
      systemd: { recommended: { note: 'Use a bounded watchdog.' } },
    },
    scheduler: {
      scheduler: 'EEVDF (6.6+)',
      tunables: [{ key: 'sched_latency_ns', current: 6_000_000 }],
      presets: {
        balanced: { label: 'Balanced' },
        '../../unsafe': { label: 'Unsafe' },
      },
    },
    compositor: {
      wayland: true,
      recentWarnings: [{ message: '<script>alert(1)</script>' }, { message: null }],
    },
  });

  assert.ok(snapshot);
  assert.deepEqual(snapshot.alerts, ['watchdog mismatch']);
  assert.deepEqual(snapshot.scheduler?.presets, [{ id: 'balanced', label: 'Balanced' }]);
  assert.equal(snapshot.watchdog?.hardware.devWatchdog, true);
  assert.equal(snapshot.compositor?.recentWarnings.length, 1);
  assert.equal(parseStabilitySnapshot('invalid'), null);
});
