// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  parseKernelConfigText,
  detectPreemptionModel,
  generateKernelConfigDiff,
  validateSchedulerValue,
  planKconfigTuneIteration,
  SCHEDULER_TUNABLES,
} from '../branches/shared/monitoring/kernel-tuning-intelligence.js';

test('detectPreemptionModel reads CONFIG_PREEMPT', () => {
  const options = parseKernelConfigText('CONFIG_PREEMPT=y\nCONFIG_HZ_1000=y');
  const model = detectPreemptionModel(options);
  assert.equal(model?.id, 'full');
});

test('generateKernelConfigDiff targets RT model', () => {
  const diff = generateKernelConfigDiff('rt', { CONFIG_PREEMPT_VOLUNTARY: 'y' });
  assert.match(diff.lines.join('\n'), /CONFIG_PREEMPT_RT=y/);
});

test('validateSchedulerValue enforces scheduler bounds', () => {
  const tunable = SCHEDULER_TUNABLES[0];
  assert.equal(validateSchedulerValue(tunable, tunable.default), tunable.default);
  assert.equal(validateSchedulerValue(tunable, tunable.max + 1), null);
});

test('planKconfigTuneIteration picks untested candidate', () => {
  const plan = planKconfigTuneIteration([{ candidateKey: 'CONFIG_HZ_1000', score: 100 }]);
  assert.notEqual(plan.next.key, 'CONFIG_HZ_1000');
});