// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
import assert from 'node:assert/strict';
import test from 'node:test';
import { execFileAsync, DEFAULT_TIMEOUT_MS, DEFAULT_MAX_BUFFER } from '../branches/shared/exec.js';

test('execFileAsync returns stdout for a normal command', async () => {
  const { stdout } = await execFileAsync('printf', ['hello']);
  assert.equal(stdout, 'hello');
});

test('execFileAsync enforces a default timeout that callers can override', async () => {
  assert.equal(DEFAULT_TIMEOUT_MS, 8000);
  await assert.rejects(
    execFileAsync('sleep', ['5'], { timeout: 50 }),
    err => err.killed === true || err.signal === 'SIGTERM' || /tim_?e?d? ?out|ETIMEDOUT/i.test(String(err))
  );
});

test('execFileAsync rejects when output exceeds a small maxBuffer', async () => {
  assert.ok(DEFAULT_MAX_BUFFER >= 8 * 1024 * 1024);
  await assert.rejects(
    execFileAsync('printf', ['%0.sX', ...Array(2000).fill(0)], { maxBuffer: 16 }),
    err => /maxBuffer/i.test(String(err.message))
  );
});
