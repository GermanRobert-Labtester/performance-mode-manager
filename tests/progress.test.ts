// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  estimateEtaMs, progressPace, progressToken, buildProgressView, formatProgressBar,
} from '../branches/shared/ui/progress.js';

test('estimateEtaMs returns null for zero or complete progress', () => {
  assert.equal(estimateEtaMs({ elapsedMs: 1000, fraction: 0 }), null);
  assert.equal(estimateEtaMs({ elapsedMs: 1000, fraction: 1 }), null);
  assert.equal(estimateEtaMs({ elapsedMs: 1000, fraction: null }), null);
});

test('estimateEtaMs extrapolates remaining time from fraction', () => {
  const eta = estimateEtaMs({ elapsedMs: 3000, fraction: 0.25 });
  assert.equal(eta, 9000);
});

test('progressPace maps slow and error states', () => {
  assert.equal(progressPace({ fraction: null, elapsedMs: 0 }), 'indeterminate');
  assert.equal(progressPace({ fraction: -0.1, elapsedMs: 0 }), 'error');
  assert.equal(progressPace({ fraction: 0.1, expectedFraction: 0.5, elapsedMs: 1000 }), 'slow');
});

test('progressToken maps pace to semantic tokens', () => {
  assert.equal(progressToken('on-track'), '--success');
  assert.equal(progressToken('slow'), '--warning');
  assert.equal(progressToken('error'), '--danger');
});

test('buildProgressView emits step label and indeterminate flag', () => {
  const view = buildProgressView({ step: 3, totalSteps: 7, description: 'Refreshing fwupd' });
  assert.equal(view.stepLabel, 'Step 3 of 7');
  assert.ok(view.fraction > 0.4 && view.fraction < 0.5);
  assert.equal(view.indeterminate, false);
  const ind = buildProgressView({ description: 'Working' });
  assert.equal(ind.indeterminate, true);
});

test('formatProgressBar renders filled and indeterminate bars', () => {
  assert.match(formatProgressBar(0.5, 10), /^█████/);
  assert.match(formatProgressBar(null, 8), /^·{8}$/);
});