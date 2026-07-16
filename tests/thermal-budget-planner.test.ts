// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
import test from 'node:test';
import assert from 'node:assert/strict';
import { planThermalBudget } from '../branches/shared/codex/thermal-budget-planner.js';

test('thermal budget planner makes bounded, explicit burst tradeoffs', () => {
  const plan = planThermalBudget({ platform: 'intel', pl1W: 20, pl2W: 35, tauSec: 28 }, 'performance');
  assert.equal(plan.available, true); assert.equal(plan.proposal.tauSec, 42); assert.equal(plan.proposal.sustainedW, 22);
  assert.match(plan.tradeoff, /heat/);
  assert.equal(planThermalBudget({}, 'battery').available, false);
});
