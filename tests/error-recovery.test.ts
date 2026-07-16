// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
import assert from 'node:assert/strict';
import test from 'node:test';
import { RecoveryError, RecoveryManager } from '../branches/shared/error-recovery.js';

test('RecoveryManager retries transient reads and returns the recovered value', async () => {
  const manager = new RecoveryManager({ retries: 2, baseDelayMs: 1, timeoutMs: 100 });
  let attempts = 0;
  const value = await manager.run('read', async () => {
    attempts += 1;
    if (attempts < 3) {
      const error = new Error('temporarily unavailable');
      error.code = 'EAGAIN';
      throw error;
    }
    return 42;
  });
  assert.equal(value, 42);
  assert.equal(attempts, 3);
});

test('RecoveryManager does not retry permanent failures by default', async () => {
  const manager = new RecoveryManager({ retries: 3, baseDelayMs: 1, timeoutMs: 100 });
  let attempts = 0;
  await assert.rejects(
    manager.run('write', async () => {
      attempts += 1;
      throw new Error('permission denied');
    }),
    error => error instanceof RecoveryError && error.attempts === 1
  );
  assert.equal(attempts, 1);
});

test('RecoveryManager times out stalled operations', async () => {
  const manager = new RecoveryManager({ retries: 0, timeoutMs: 5 });
  await assert.rejects(
    manager.run('stalled', () => new Promise(() => {})),
    error => error instanceof RecoveryError && error.cause?.code === 'ETIMEDOUT'
  );
});

test('RecoveryManager bounds exponential backoff', async () => {
  const manager = new RecoveryManager({ retries: 5, baseDelayMs: 1000, maxDelayMs: 50, timeoutMs: 50 });
  const delays = [];
  const start = Date.now();
  await assert.rejects(
    manager.run('bounded', async () => {
      const error = new Error('temporarily unavailable');
      error.code = 'EAGAIN';
      throw error;
    }, {
      onRetry: () => delays.push(Date.now())
    })
  );
  const elapsed = Date.now() - start;
  // 5 retries * 50ms max + attempt work should finish well under unbounded 1+2+4+8+16s.
  assert.ok(elapsed < 2000, `expected bounded backoff, elapsed ${elapsed}ms`);
  assert.ok(delays.length >= 1);
});

test('RecoveryManager shares concurrent runs for the same key', async () => {
  const manager = new RecoveryManager({ retries: 0, timeoutMs: 200, circuitThreshold: 2, circuitCooldownMs: 5000 });
  let inFlight = 0;
  let maxInFlight = 0;
  let execCount = 0;
  const work = () => manager.run('shared', async () => {
    inFlight += 1;
    execCount += 1;
    maxInFlight = Math.max(maxInFlight, inFlight);
    await new Promise(resolve => setTimeout(resolve, 20));
    inFlight -= 1;
    throw new Error('fail');
  });
  const results = await Promise.allSettled([work(), work(), work()]);
  assert.equal(maxInFlight, 1);
  assert.equal(execCount, 1, 'Should only execute the work function once when shared');
  assert.equal(results.filter(result => result.status === 'rejected').length, 3);
  assert.equal(manager.getCircuitState('shared').open, false, 'Circuit should not open from a single shared failure');
});

test('RecoveryManager does not retry permanent permission errors', async () => {
  const manager = new RecoveryManager({ retries: 3, baseDelayMs: 1, timeoutMs: 100 });
  let attempts = 0;
  await assert.rejects(
    manager.run('denied', async () => {
      attempts += 1;
      const error = new Error('permission denied');
      error.code = 'EACCES';
      throw error;
    }),
    error => error instanceof RecoveryError && error.attempts === 1
  );
  assert.equal(attempts, 1);
});

test('RecoveryManager exposes metrics after mixed outcomes', async () => {
  const manager = new RecoveryManager({ retries: 1, baseDelayMs: 1, timeoutMs: 100 });
  await manager.run('ok', async () => 1);
  await assert.rejects(manager.run('bad', async () => {
    throw new Error('permanent boom');
  }));
  const metrics = manager.getMetrics();
  assert.ok(metrics.attempts >= 2);
  assert.equal(metrics.successes, 1);
  assert.equal(metrics.failures, 1);
  assert.ok(metrics.byKey.ok);
  assert.ok(metrics.byKey.bad);
});
