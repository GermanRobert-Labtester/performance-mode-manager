import test from 'node:test';
import assert from 'node:assert/strict';
import { advanceRegressionBisect, buildRegressionBisect } from '../branches/shared/qol/regression-bisect-service.js';

test('regression bisect selects and narrows reversible actions', () => {
  const actions = [1, 2, 3, 4].map(timestamp => ({ timestamp, undo: { type: 'restore' }, id: timestamp }));
  const plan = buildRegressionBisect(actions, { goodAt: 0, badAt: 4 });
  assert.ok(plan.ok);
  assert.ok(plan.next);
  assert.equal(plan.next.id, 2);
  const next = advanceRegressionBisect(plan, 'good');
  if (!('next' in next)) assert.fail('Expected a pending bisect plan');
  assert.ok(next.next);
  assert.equal(next.next.id, 3);
  const completed = advanceRegressionBisect(next, 'bad');
  assert.ok(completed.ok && completed.complete);
  assert.equal(completed.culprit.id, 3);
});
