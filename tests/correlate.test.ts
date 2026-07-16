// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
import assert from 'node:assert/strict';
import test from 'node:test';
import { correlateAtPoint, correlateSeriesSpikes } from '../branches/shared/monitoring/correlate.js';

const baseTs = 1_700_000_000_000;

test('correlateAtPoint returns events within the window ranked by relevance', () => {
  const result = correlateAtPoint({
    timestamp: baseTs,
    metricKey: 'temp',
    metricValue: 95,
    events: [
      { timestamp: baseTs - 1000, message: 'stress-ng PID 2847 started', comm: 'stress-ng' },
      { timestamp: baseTs + 500, message: 'CPU frequency dropped 4.2→3.1 GHz', priority: 'warning' },
      { timestamp: baseTs + 8000, message: 'unrelated network flap' },
    ],
  });
  assert.equal(result.events.length, 2);
  assert.ok(result.narrative?.includes('95°C') || result.narrative?.includes('95'));
});

test('correlateAtPoint handles empty events and empty series', () => {
  const result = correlateAtPoint({ timestamp: baseTs, metricKey: 'cpu', metricValue: 80, events: [] });
  assert.deepEqual(result.events, []);
  assert.ok(result.narrative);
});

test('correlateAtPoint ignores events outside the window', () => {
  const result = correlateAtPoint({
    timestamp: baseTs,
    events: [{ timestamp: baseTs + 20_000, message: 'late event' }],
    windowMs: 1000,
  });
  assert.deepEqual(result.events, []);
});

test('correlateSeriesSpikes finds spikes and attaches correlation', () => {
  const series = [
    { timestamp: baseTs, value: 60 },
    { timestamp: baseTs + 1000, value: 95 },
  ];
  const spikes = correlateSeriesSpikes(series, [
    { timestamp: baseTs + 900, message: 'Memory PSI 0.1→0.8%', comm: 'kernel' },
  ], { threshold: 20 });
  assert.equal(spikes.length, 1);
  assert.ok(spikes[0].correlation.events.length >= 1);
});