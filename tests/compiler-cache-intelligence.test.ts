// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
import test from 'node:test';
import assert from 'node:assert/strict';
import { adviseCcache, parseCcacheStats } from '../branches/shared/monitoring/compiler-cache-intelligence.js';
test('ccache parser computes hit rate and capacity advice', () => {
  const stats = parseCcacheStats('cache hit (direct): 80\ncache miss: 20\ncache size (GB): 9\nmax cache size (GB): 10\n');
  assert.equal(stats.hitRate, 0.8); assert.match(adviseCcache({ ...stats, freeGb: 30 }).join(' '), /max_size/);
});
