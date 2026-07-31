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
import { parseKconfigTuneHistory } from '../branches/shared/monitoring/kernel-tuning-service.js';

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
  assert.ok(tunable);
  assert.equal(validateSchedulerValue(tunable, tunable.default), tunable.default);
  assert.equal(validateSchedulerValue(tunable, tunable.max + 1), null);
});

test('planKconfigTuneIteration picks untested candidate', () => {
  const plan = planKconfigTuneIteration([{ candidateKey: 'CONFIG_HZ_1000', score: 100 }]);
  assert.notEqual(plan.next?.key, 'CONFIG_HZ_1000');
});

test('parseKconfigTuneHistory validates and bounds persisted runs', () => {
  const valid = {
    timestamp: 42,
    candidateKey: 'CONFIG_HZ_1000',
    category: 'untrusted-category',
    score: 12.5,
    benchmark: { score: 12.5 },
  };
  const parsed = parseKconfigTuneHistory({
    runs: [
      { ...valid, candidateKey: '../unknown' },
      ...Array.from({ length: 105 }, (_, index) => ({ ...valid, timestamp: index })),
    ],
  });
  assert.equal(parsed.runs.length, 100);
  assert.equal(parsed.runs[0]?.timestamp, 5);
  assert.equal(parsed.runs[0]?.category, 'timer');
});
