// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
import assert from 'node:assert/strict';
import test from 'node:test';
import { selectProcesses } from '../branches/shared/process-views.js';

test('selectProcesses tolerates non-array input', () => {
  assert.deepEqual(selectProcesses(null, 'cpu'), [{ title: 'Top 20 by CPU', metric: 'cpu', rows: [] }]);
  assert.deepEqual(selectProcesses(undefined, 'ram')[0].rows, []);
});