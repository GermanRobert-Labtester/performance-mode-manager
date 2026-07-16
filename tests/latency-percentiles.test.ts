// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
import test from 'node:test'; import assert from 'node:assert/strict';
import { latencyPercentiles } from '../branches/shared/monitoring/latency-percentiles.js';
test('latency tracker reports P50/P95/P99', () => { assert.deepEqual(latencyPercentiles([1, 2, 3, 4, 5]), { count: 5, p50: 3, p95: 5, p99: 5 }); });
