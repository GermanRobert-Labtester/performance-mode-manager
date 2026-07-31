import assert from 'node:assert/strict';
import test from 'node:test';

import { parsePsiSnapshot, psiSparklineSeries } from '../branches/gui/gui-psi.js';

test('PSI renderer validates IPC rows and unwraps service history samples', () => {
  const snapshot = parsePsiSnapshot({
    system: {
      cpu: { some: { avg10: 0.5 }, full: { avg10: 0 }, level: 'ok' },
      memory: { some: { avg10: 5 }, full: { avg10: 1 }, level: 'critical' },
      io: { some: { avg10: 2 }, full: { avg10: 0.2 }, level: 'warning' },
      bottleneck: 'memory',
    },
    history: [
      { at: 1, system: { memory: { some: { avg10: 1 } } } },
      { at: 2, system: { memory: { some: { avg10: 3 } } } },
      { at: 3, system: { memory: { some: { avg10: 'invalid' } } } },
      { at: 4, invalid: true },
    ],
    triggers: [
      {
        id: 'mem-warn', resource: 'memory', metric: 'some', thresholdPct: 5,
        windowLabel: 'avg10', action: 'notify', cooldownSec: 60, enabled: true,
      },
      { id: '../bad', resource: 'memory', metric: 'some', thresholdPct: 5 },
    ],
  });

  assert.ok(snapshot);
  assert.deepEqual(psiSparklineSeries(snapshot.history, 'memory', 'some'), [1, 3]);
  assert.equal(snapshot.system.bottleneck, 'memory');
  assert.deepEqual(snapshot.triggers.map(trigger => trigger.id), ['mem-warn']);
});

test('PSI renderer rejects malformed top-level payloads', () => {
  assert.equal(parsePsiSnapshot(null), null);
  assert.equal(parsePsiSnapshot({ system: 'not-an-object' }), null);
});
