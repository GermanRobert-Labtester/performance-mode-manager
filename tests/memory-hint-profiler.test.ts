// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSmapsRollup, recommendMemoryHints } from '../branches/shared/monitoring/memory-hint-profiler.js';
test('memory hint profiler derives THP ratio and educational I/O guidance', () => {
  const summary = parseSmapsRollup('Rss: 1000 kB\nAnonHugePages: 250 kB\n');
  assert.equal(summary.thpRatio, 0.25);
  assert.match(recommendMemoryHints({ ...summary, ioPattern: 'random' }).at(-1), /FADV_RANDOM/);
});
