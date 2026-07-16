// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  parseStressNgMetrics,
  compareBenchmarkRuns,
} from '../branches/shared/reporting/benchmark-service.js';

test('parseStressNgMetrics extracts ops/s from stress-ng brief output', () => {
  const metrics = parseStressNgMetrics('cpu:  98.2%  45231.4 ops/s');
  assert.equal(metrics.cpuPercent, 98.2);
  assert.equal(metrics.opsPerSec, 45231.4);
});

test('compareBenchmarkRuns computes delta and improvement flag', () => {
  const comparison = compareBenchmarkRuns(
    { opsPerSec: 40_000 },
    { opsPerSec: 44_000 },
  );
  assert.equal(comparison.deltaOps, 4000);
  assert.equal(comparison.deltaPct, 10);
  assert.equal(comparison.improved, true);
});

test('compareBenchmarkRuns returns null without valid scores', () => {
  assert.equal(compareBenchmarkRuns(null, { opsPerSec: 100 }), null);
});