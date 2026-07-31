import assert from 'node:assert/strict';
import test from 'node:test';
import {
  LruCache,
  memoize,
  topK,
  binarySearch,
  lowerBound,
  filterEarly,
  getCachedRegex,
  uniqueBy,
  debounce,
  throttle,
  coalesceAsync,
  estimateSize,
  internString,
  registerCache,
  getRegisteredCaches,
  invalidateCaches,
  onCacheInvalidate,
} from '../branches/shared/perf/index.js';

test('LruCache evicts least-recently used and respects TTL', async () => {
  const cache = new LruCache({ max: 2, ttlMs: 50, name: 'test' });
  cache.set('a', 1);
  cache.set('b', 2);
  assert.equal(cache.get('a'), 1);
  cache.set('c', 3); // should evict b (least recently used after a refresh)
  assert.equal(cache.get('b'), undefined);
  assert.equal(cache.get('a'), 1);
  assert.equal(cache.get('c'), 3);

  cache.set('ttl', 'x', { ttlMs: 10 });
  await new Promise((r) => setTimeout(r, 25));
  assert.equal(cache.get('ttl'), undefined);
});

test('LruCache getOrSet single-flights concurrent producers', async () => {
  const cache = new LruCache({ max: 4, ttlMs: 1000 });
  let calls = 0;
  const producer = async () => {
    calls += 1;
    await new Promise((r) => setTimeout(r, 20));
    return 42;
  };
  const [a, b] = await Promise.all([cache.getOrSet('k', producer), cache.getOrSet('k', producer)]);
  assert.equal(a, 42);
  assert.equal(b, 42);
  assert.equal(calls, 1);
  assert.equal(cache.stats().hits + cache.stats().misses > 0, true);
});

test('memoize caches pure results', () => {
  let calls = 0;
  const fn = memoize(
    (x: number) => {
      calls += 1;
      return x * 2;
    },
    { max: 8 },
  );
  assert.equal(fn(3), 6);
  assert.equal(fn(3), 6);
  assert.equal(calls, 1);
});

test('topK returns ordered best-K without full sort of large lists', () => {
  const items = Array.from({ length: 200 }, (_, i) => ({ n: i }));
  const best = topK(items, (a, b) => b.n - a.n, 5);
  assert.deepEqual(
    best.map((x) => x.n),
    [199, 198, 197, 196, 195],
  );
});

test('binarySearch and lowerBound locate sorted values', () => {
  const arr = [1, 3, 5, 7, 9];
  assert.equal(binarySearch(arr, 5), 2);
  assert.equal(binarySearch(arr, 4), -1);
  assert.equal(lowerBound(arr, 6), 3);
});

test('filterEarly stops after limit and uniqueBy dedupes', () => {
  const nums = [1, 2, 3, 4, 5, 6];
  assert.deepEqual(
    filterEarly(nums, (n) => n % 2 === 0, 2),
    [2, 4],
  );
  assert.deepEqual(
    uniqueBy([{ id: 1 }, { id: 2 }, { id: 1 }], (x) => x.id).map((x) => x.id),
    [1, 2],
  );
});

test('getCachedRegex reuses compiled patterns', () => {
  const a = getCachedRegex('foo+', 'i');
  const b = getCachedRegex('foo+', 'i');
  assert.equal(a, b);
  assert.equal(a.test('FOOO'), true);
});

test('debounce and throttle coalesce rapid calls', async () => {
  let d = 0;
  const deb = debounce(() => {
    d += 1;
  }, 20);
  deb();
  deb();
  deb();
  assert.equal(d, 0);
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(d, 1);

  let t = 0;
  const thr = throttle(() => {
    t += 1;
  }, 30);
  thr();
  thr();
  thr();
  assert.equal(t, 1);
  await new Promise((r) => setTimeout(r, 50));
  thr();
  assert.ok(t >= 1);
});

test('internString and estimateSize behave sanely', () => {
  const a = internString('hello');
  const b = internString('hello');
  assert.equal(a, b);
  assert.ok(estimateSize({ a: 1, b: 'xx' }) > 10);
});

test('cache registry and invalidation bus fire listeners', () => {
  const cache = registerCache('unit-test-cache', new LruCache({ max: 2 }));
  cache.set('x', 1);
  assert.ok(getRegisteredCaches().some((c) => c.name === 'unit-test-cache' || c.name === 'cache'));
  let seen = null;
  const off = onCacheInvalidate((scope) => {
    seen = scope;
  });
  invalidateCaches('processes');
  assert.equal(seen, 'processes');
  off();
  cache.clear();
});

test('coalesceAsync resolves callers that arrive during an in-flight run', async () => {
  const calls: number[] = [];
  let releaseFirst!: () => void;
  const firstGate = new Promise<void>((resolve) => {
    releaseFirst = resolve;
  });
  const coalesced = coalesceAsync(
    async (value: number) => {
      calls.push(value);
      if (value === 1) await firstGate;
      else await new Promise((resolve) => setTimeout(resolve, 5));
      return value * 2;
    },
    { waitMs: 1 },
  );

  const first = coalesced(1);
  // Wait until the first invocation is actually running so a busy event loop
  // cannot merge it into the later coalescing window (flaky under high load).
  for (let i = 0; i < 100 && calls.length === 0; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 2));
  }
  assert.equal(calls.length, 1);

  const second = coalesced(2);
  const third = coalesced(3);
  releaseFirst();

  assert.equal(await first, 2);
  assert.equal(await second, 6);
  assert.equal(await third, 6);
  assert.deepEqual(calls, [1, 3]);
});

test('LruCache reserves no user-visible key namespace for single-flight entries', async () => {
  const cache = new LruCache<number>({ max: 2 });
  cache.set('__inflight:work', 7);
  assert.equal(await cache.getOrSet('work', async () => 9), 9);
  assert.equal(cache.get('__inflight:work'), 7);
});
