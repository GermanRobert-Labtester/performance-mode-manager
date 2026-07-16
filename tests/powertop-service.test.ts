// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
import assert from 'node:assert/strict';
import test from 'node:test';
import { parsePowertopCsv, isRunningAsRoot } from '../branches/shared/monitoring/powertop-service.js';

test('isRunningAsRoot returns a boolean', () => {
  assert.equal(typeof isRunningAsRoot(), 'boolean');
});

test('parsePowertopCsv finds a semicolon-delimited power/process table', () => {
  // Representative sample based on documented PowerTOP CSV structure — NOT
  // verified against a live sudo run in this environment (no root
  // available in the session that wrote this parser). If real output uses
  // different column names, the header-driven lookup below should still
  // find them as long as they contain "power"/"watt"/"pw" and
  // "description"/"process"/"name" — if not, this degrades to unavailable
  // rather than misattributing wattage, which is the safe failure mode.
  const csv = [
    'PowerTOP 2.15',
    '',
    'Usage;Events/s;Category;Description;PW Estimate',
    '0.0%;12.0;Process;chromium;450 mW',
    '0.0%;3.0;Process;lutris;1.2 W',
    ''
  ].join('\n');
  const result = parsePowertopCsv(csv);
  assert.equal(result.available, true);
  assert.equal(result.byName['chromium'], 0.45);
  assert.equal(result.byName['lutris'], 1.2);
});

test('parsePowertopCsv finds a comma-delimited table too', () => {
  const csv = [
    'Usage,Events/s,Category,Description,Power Est.',
    '0.0%,1.0,Process,firefox,10 mW'
  ].join('\n');
  const result = parsePowertopCsv(csv);
  assert.equal(result.available, true);
  assert.equal(result.byName['firefox'], 0.01);
});

test('parsePowertopCsv reports unavailable for output with no recognizable header', () => {
  const csv = 'just;some;random;csv;data\n1;2;3;4;5';
  assert.deepEqual(parsePowertopCsv(csv), { available: false, byName: {} });
});

test('parsePowertopCsv reports unavailable for empty or missing input', () => {
  assert.deepEqual(parsePowertopCsv(''), { available: false, byName: {} });
  assert.deepEqual(parsePowertopCsv(null), { available: false, byName: {} });
});

test('parsePowertopCsv skips malformed rows without throwing and without false positives', () => {
  const csv = [
    'Usage;Description;Power Est.',
    'garbage row with wrong column count',
    '0.0%;chromium;not-a-number'
  ].join('\n');
  const result = parsePowertopCsv(csv);
  assert.equal(result.available, false); // no valid rows extracted from this header
});
