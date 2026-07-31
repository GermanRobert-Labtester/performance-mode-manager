import assert from 'node:assert/strict';
import test from 'node:test';
import { mapWithConcurrency } from '../branches/shared/async-pool.js';

test('mapWithConcurrency returns results in input order, not completion order', async () => {
  // The callers build user-visible tables from these arrays, so a fast item
  // finishing first must not reorder the rows.
  const result = await mapWithConcurrency([50, 10, 30, 0], 4, async (ms, i) => {
    await new Promise(resolve => setTimeout(resolve, ms));
    return `${i}:${ms}`;
  });
  assert.deepEqual(result, ['0:50', '1:10', '2:30', '3:0']);
});

test('mapWithConcurrency never exceeds the requested concurrency', async () => {
  // The point of the bound: these callers spawn a subprocess per item, and 80
  // concurrent `systemctl show` processes would trade a slow snapshot for a
  // load spike on the machine the app exists to keep responsive.
  let inFlight = 0;
  let peak = 0;
  await mapWithConcurrency(Array.from({ length: 25 }, (_, i) => i), 4, async () => {
    inFlight += 1;
    peak = Math.max(peak, inFlight);
    await new Promise(resolve => setTimeout(resolve, 5));
    inFlight -= 1;
  });
  assert.ok(peak <= 4, `peak concurrency ${peak} exceeded limit 4`);
  assert.ok(peak > 1, `expected real concurrency, saw peak ${peak}`);
});

test('mapWithConcurrency actually runs work in parallel', async () => {
  const started = performance.now();
  await mapWithConcurrency([20, 20, 20, 20], 4, async ms => {
    await new Promise(resolve => setTimeout(resolve, ms));
  });
  const elapsed = performance.now() - started;
  assert.ok(elapsed < 70, `4x20ms at concurrency 4 took ${elapsed.toFixed(0)}ms — looks sequential`);
});

test('mapWithConcurrency handles empty input and limits above the item count', async () => {
  assert.deepEqual(await mapWithConcurrency([], 8, async () => 'x'), []);
  assert.deepEqual(await mapWithConcurrency([1, 2], 99, async n => n * 2), [2, 4]);
});

test('mapWithConcurrency propagates a rejection instead of hiding it', async () => {
  await assert.rejects(
    mapWithConcurrency([1, 2, 3], 2, async n => {
      if (n === 2) throw new Error('item 2 failed');
      return n;
    }),
    /item 2 failed/,
  );
});

test('mapWithConcurrency treats a non-positive limit as sequential rather than stalling', async () => {
  // A caller computing the limit from cpus().length could hand us 0 on an
  // exotic host. Doing the work one at a time is a slow answer; spawning zero
  // workers would hang forever and take the snapshot with it.
  const result = await mapWithConcurrency([1, 2, 3], 0, async n => n * 10);
  assert.deepEqual(result, [10, 20, 30]);
});
