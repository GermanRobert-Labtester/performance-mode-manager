// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
import assert from 'node:assert/strict';
import test from 'node:test';
import { formatDelta, buildComparisonReport, compareSnapshots } from '../branches/shared/reporting/comparison-service.js';

test('formatDelta reports improvement with checkmark', () => {
  const row = formatDelta(24.1, 21.8, { label: 'Boot time', unit: 's', higherIsBetter: false });
  assert.match(row.line, /Boot time: 24\.1s → 21\.8s/);
  assert.match(row.line, /-9\.5%/);
  assert.equal(row.verdict, 'improved');
  assert.match(row.line, /✓/);
});

test('formatDelta reports regression honestly', () => {
  const row = formatDelta(100, 80, { label: 'stress-ng ops/s', higherIsBetter: true });
  assert.equal(row.verdict, 'regressed');
  assert.match(row.line, /✗/);
});

test('formatDelta handles missing before and divide-by-zero baseline', () => {
  assert.equal(formatDelta(null, 10, { label: 'x' }).verdict, 'unknown');
  const zero = formatDelta(0, 5, { label: 'x', higherIsBetter: true });
  assert.equal(zero.deltaPct, 100);
});

test('buildComparisonReport aggregates regressions', () => {
  const report = buildComparisonReport({
    before: { bootSec: 30, stressOps: 1000 },
    after: { bootSec: 35, stressOps: 1100 },
    metrics: [
      { key: 'bootSec', label: 'Boot time', unit: 's' },
      { key: 'stressOps', label: 'stress-ng ops/s', higherIsBetter: true },
    ],
  });
  assert.equal(report.regressions.length, 1);
  assert.equal(report.improvements.length, 1);
});

test('compareSnapshots maps snapshot shapes', () => {
  const report = compareSnapshots(
    { tunables: { swappiness: 60 }, benchmark: { opsPerSec: 900 } },
    { tunables: { swappiness: 180 }, benchmark: { opsPerSec: 950 } },
  );
  assert.equal(report.rows.length, 3);
});