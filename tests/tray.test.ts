// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
import assert from 'node:assert/strict';
import test from 'node:test';
import { aggregateTrayHealth } from '../branches/gui/tray.js';

test('aggregateTrayHealth returns neutral when no alerts', () => {
  const health = aggregateTrayHealth([]);
  assert.equal(health.level, 'neutral');
  assert.equal(health.color, '#808080');
});

test('aggregateTrayHealth maps all healthy to green', () => {
  const health = aggregateTrayHealth([{ level: 'healthy' }, { level: 'ok' }]);
  assert.equal(health.level, 'healthy');
});

test('aggregateTrayHealth maps any warning to yellow', () => {
  const health = aggregateTrayHealth([{ level: 'healthy' }, { level: 'warning' }]);
  assert.equal(health.level, 'warning');
});

test('aggregateTrayHealth lets critical win over warning', () => {
  const health = aggregateTrayHealth([
    { level: 'warning' },
    { level: 'critical' },
    { level: 'warning' },
  ]);
  assert.equal(health.level, 'critical');
});

test('aggregateTrayHealth surfaces top three alert messages', () => {
  const health = aggregateTrayHealth([
    { message: 'Thermal throttle' },
    { message: 'OOM kill' },
    { message: 'Swap pressure' },
    { message: 'ignored fourth' },
  ]);
  assert.deepEqual(health.topAlerts, ['Thermal throttle', 'OOM kill', 'Swap pressure']);
});