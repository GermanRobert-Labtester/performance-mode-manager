// Regression tests for the diagnosis snapshot deadline helper.
// Before the fix, the deadline timer was never cleared: every successful
// getFindings() run logged a false "Diagnosis snapshot timed out" warning
// 12–18s later (one per optional collector) and the pending timers held
// the event loop open.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as diagnosisServiceModule from '../branches/shared/diagnosis/diagnosis-service.js';

// The shared JS backend resolves through the wildcard ambient shim (default
// export only), so the named export is typed here at the test boundary.
const { snapshotWithTimeout } = diagnosisServiceModule as unknown as {
  snapshotWithTimeout: <T>(
    promise: Promise<T>,
    ms: number,
    label: string,
    warn?: (message: string) => void,
  ) => Promise<T | Record<string, never>>;
};

test('fast snapshot wins the race and never logs a late timeout warning', async () => {
  const warnings: string[] = [];
  const result = await snapshotWithTimeout(
    Promise.resolve({ ok: true }),
    20,
    'fast-collector',
    (msg: string) => warnings.push(msg),
  );
  assert.deepEqual(result, { ok: true });
  // Wait past the deadline: a leaked timer would fire the warning here.
  await new Promise(resolve => setTimeout(resolve, 60));
  assert.deepEqual(warnings, []);
});

test('slow snapshot resolves to empty object after deadline with one warning', async () => {
  const warnings: string[] = [];
  const slow = new Promise(resolve => {
    const t = setTimeout(() => resolve({ late: true }), 500);
    t.unref?.();
  });
  const result = await snapshotWithTimeout(
    slow,
    20,
    'slow-collector',
    (msg: string) => warnings.push(msg),
  );
  assert.deepEqual(result, {});
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /slow-collector/);
});

test('rejecting snapshot propagates its error and clears the deadline', async () => {
  const warnings: string[] = [];
  await assert.rejects(
    snapshotWithTimeout(
      Promise.reject(new Error('collector exploded')),
      20,
      'rejecting-collector',
      (msg: string) => warnings.push(msg),
    ),
    /collector exploded/,
  );
  await new Promise(resolve => setTimeout(resolve, 60));
  assert.deepEqual(warnings, []);
});
