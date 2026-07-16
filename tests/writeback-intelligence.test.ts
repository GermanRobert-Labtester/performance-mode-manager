// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
import test from 'node:test'; import assert from 'node:assert/strict'; import { detectWritebackCorrelation } from '../branches/shared/monitoring/writeback-intelligence.js';
test('writeback correlation detects matching dirty and PSI spikes', () => { assert.equal(detectWritebackCorrelation([{ dirtyKb: 1, ioPsi: 1 }, { dirtyKb: 2, ioPsi: 2 }, { dirtyKb: 3, ioPsi: 3 }]).correlated, true); });
