import assert from 'node:assert/strict';
import test from 'node:test';

import {
  parseKernelEventsResult,
  parseTimelineSettings,
} from '../branches/gui/gui-timeline.js';

test('timeline settings accept only supported window and resolution pairs', () => {
  assert.deepEqual(parseTimelineSettings({ windowMs: 600_000, resolutionMs: 5000 }), {
    windowMs: 600_000,
    resolutionMs: 5000,
  });
  assert.deepEqual(parseTimelineSettings({ windowMs: 999, resolutionMs: -1 }), {
    windowMs: 300_000,
    resolutionMs: 2000,
  });
  assert.deepEqual(parseTimelineSettings('invalid'), {
    windowMs: 300_000,
    resolutionMs: 2000,
  });
});

test('timeline renderer validates kernel-event IPC payloads', () => {
  const result = parseKernelEventsResult({
    availability: { available: true, source: 'journalctl', reason: null },
    events: [
      {
        timestamp: 1721200000000,
        message: 'amdgpu timeout',
        subsystemLabel: 'AMD GPU',
        severity: 'error',
        source: 'journalctl',
      },
      { timestamp: 'now', message: 'invalid', subsystemLabel: 'bad' },
      { timestamp: 1721200000001, message: '', subsystemLabel: 'empty' },
    ],
  });

  assert.deepEqual(result.availability, { available: true, source: 'journalctl', reason: null });
  assert.equal(result.events.length, 1);
  assert.equal(result.events[0]?.severity, 'error');
});

test('timeline renderer fails closed for malformed availability payloads', () => {
  assert.deepEqual(parseKernelEventsResult(null), {
    availability: { available: false, source: null, reason: 'unknown' },
    events: [],
  });
  assert.deepEqual(parseKernelEventsResult({ availability: {}, events: [] }).availability, {
    available: false,
    source: null,
    reason: 'unknown',
  });
});
