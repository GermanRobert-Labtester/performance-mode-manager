// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  formatBytes,
  formatBytesPerSec,
  formatUptime,
  formatPercent,
  formatNumber,
  truncate,
  toFiniteNumber,
  isDefined
} from '../branches/shared/format.js';

test('format helpers tolerate null, undefined, NaN and strings', () => {
  assert.equal(formatBytes(null), 'n/a');
  assert.equal(formatBytes(undefined), 'n/a');
  assert.equal(formatBytes(NaN), '0B');
  assert.equal(formatBytes('2048'), '2.0KB');
  assert.equal(formatBytesPerSec(null), 'n/a');
  assert.equal(formatUptime(null), '0m');
  assert.equal(formatUptime(90061), '1d 1h 1m');
  assert.equal(formatPercent(null), '0%');
  assert.equal(formatPercent(150, 0), '100%');
  assert.equal(formatNumber(undefined), 'n/a');
  assert.equal(formatNumber('3.14159', 2), '3.14');
});

test('truncate matches shared ellipsis rules for GUI and TUI', () => {
  assert.equal(truncate('hello', 10), 'hello');
  assert.equal(truncate('hello world', 8), 'hello w…');
  assert.equal(truncate(null, 4), '');
  assert.equal(truncate('ab', 1), '…');
});

test('toFiniteNumber and isDefined cover edge cases', () => {
  assert.equal(toFiniteNumber('12.5'), 12.5);
  assert.equal(toFiniteNumber('nope', 7), 7);
  assert.equal(toFiniteNumber(Infinity, 1), 1);
  assert.equal(isDefined(0), true);
  assert.equal(isDefined(null), false);
  assert.equal(isDefined(undefined), false);
});
