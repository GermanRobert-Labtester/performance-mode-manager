// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
import assert from 'node:assert/strict';
import test from 'node:test';
import { classifySubsystem } from '../branches/shared/monitoring/kernel-event-classifier.js';
import { parseJournalLine } from '../branches/shared/monitoring/kernel-log-parser.js';
import { MetricHistoryBuffer } from '../branches/shared/monitoring/metric-history.js';
import { correlateSpikes, DEFAULT_CORRELATION_WINDOW_MS } from '../branches/shared/monitoring/timeline-correlation.js';
import { KernelEventsService } from '../branches/shared/monitoring/kernel-events-service.js';
import { THERMAL_WARNING_C } from '../branches/shared/diagnosis/rules/thermal.js';
import { renderCorrelatedList } from '../branches/tui/monitor-timeline.js';
import { asWindowMs } from '../branches/shared/ipc-validators/monitoring.js';

test('classifySubsystem identifies an i2c timeout message', () => {
  const result = classifySubsystem('i2c_designware_platform: Timeout waiting for bus ready');
  assert.equal(result.id, 'i2c');
});

test('classifySubsystem identifies amdgpu DMCUB before generic amdgpu', () => {
  const result = classifySubsystem('amdgpu 0000:03:00.0: [drm] DMCUB is not responding');
  assert.equal(result.id, 'amdgpu-dmcub');
});

test('parseJournalLine parses journalctl JSON', () => {
  const line = JSON.stringify({
    __REALTIME_TIMESTAMP: '1752571925000000',
    MESSAGE: 'i2c_designware_platform: Timeout waiting for bus ready',
    PRIORITY: '3',
  });
  const event = parseJournalLine(line);
  assert.equal(event.subsystem, 'i2c');
  assert.equal(event.severity, 'error');
});

test('MetricHistoryBuffer detects CPU spike', () => {
  const history = new MetricHistoryBuffer({ windowMs: 10_000, resolutionMs: 1000 });
  history.recordSample({ cpu: 20, timestamp: 1000 });
  history.recordSample({ cpu: 55, timestamp: 2000 });
  assert.equal(history.detectSpikes('cpu').length, 1);
});

test('MetricHistoryBuffer shares thermal threshold with diagnosis', () => {
  const history = new MetricHistoryBuffer({ windowMs: 10_000, resolutionMs: 1000 });
  history.recordSample({ temp: THERMAL_WARNING_C - 5, timestamp: 1000 });
  history.recordSample({ temp: THERMAL_WARNING_C + 5, timestamp: 2000 });
  assert.equal(history.detectSpikes('temp').length, 1);
});

test('correlateSpikes attaches events within default window', () => {
  const spikes = [{ metric: 'cpu', timestamp: 10_000, value: 95, delta: 40 }];
  const events = [{ timestamp: 12_000, message: 'amdgpu DMCUB timeout', severity: 'error' }];
  const result = correlateSpikes(spikes, events);
  assert.equal(result[0].relatedEvents.length, 1);
  assert.equal(DEFAULT_CORRELATION_WINDOW_MS, 5000);
});

test('KernelEventsService refresh uses journalctl when available', async () => {
  const service = new KernelEventsService();
  service.fetchFromJournalctl = async () => ({
    ok: true,
    events: [{ timestamp: 1000, message: 'i2c timeout', subsystem: 'i2c', subsystemLabel: 'I2C', severity: 'error', source: 'journalctl' }],
  });
  service.fetchFromDmesg = async () => { throw new Error('should not be called'); };
  await service.refresh();
  assert.equal(service.getAvailability().source, 'journalctl');
});

test('renderCorrelatedList reports empty state', () => {
  const lines = renderCorrelatedList([], { theme: {} });
  assert.match(lines[0], /No spikes correlated/);
});

test('asWindowMs allowlists timeline windows', () => {
  assert.equal(asWindowMs(5 * 60 * 1000), 5 * 60 * 1000);
  assert.equal(asWindowMs(999), 30 * 60 * 1000);
});