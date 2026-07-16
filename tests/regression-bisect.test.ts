// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
import test from 'node:test';
import assert from 'node:assert/strict';
import { advanceRegressionBisect, buildRegressionBisect } from '../branches/shared/qol/regression-bisect-service.js';

test('regression bisect selects and narrows reversible actions', () => {
  const actions = [1, 2, 3, 4].map(timestamp => ({ timestamp, undo: { type: 'restore' }, id: timestamp }));
  const plan = buildRegressionBisect(actions, { goodAt: 0, badAt: 4 });
  assert.equal(plan.next.id, 2);
  const next = advanceRegressionBisect(plan, 'good');
  assert.equal(next.next.id, 3);
  assert.equal(advanceRegressionBisect(next, 'bad').culprit.id, 3);
});
