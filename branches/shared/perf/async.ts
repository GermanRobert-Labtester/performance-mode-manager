// Async scheduling helpers: debounce, throttle, batching, limited concurrency.

type Timer = ReturnType<typeof setTimeout>;

export interface Debounced<Args extends unknown[]> {
  (...args: Args): void;
  cancel(): void;
  flush(): void;
}

export interface Throttled<Args extends unknown[]> {
  (...args: Args): void;
  cancel(): void;
}

export function debounce<Args extends unknown[]>(
  fn: (...args: Args) => void,
  delayMs = 100,
): Debounced<Args> {
  let timer: Timer | null = null;
  let lastArgs: Args | null = null;
  const debounced = (...args: Args) => {
    lastArgs = args;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      const a = lastArgs;
      lastArgs = null;
      if (a) fn(...a);
    }, delayMs);
    timer.unref?.();
  };
  debounced.cancel = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    lastArgs = null;
  };
  debounced.flush = () => {
    if (timer == null) return;
    clearTimeout(timer);
    timer = null;
    const a = lastArgs;
    lastArgs = null;
    if (a) fn(...a);
  };
  return debounced;
}

export function throttle<Args extends unknown[]>(
  fn: (...args: Args) => void,
  intervalMs = 100,
  { leading = true, trailing = true }: { leading?: boolean; trailing?: boolean } = {},
): Throttled<Args> {
  let last = 0;
  let timer: Timer | null = null;
  let pendingArgs: Args | null = null;
  const invoke = (args: Args) => {
    last = Date.now();
    fn(...args);
  };
  const scheduleTrailing = (remaining: number) => {
    if (!trailing || timer) return;
    timer = setTimeout(() => {
      timer = null;
      if (pendingArgs) {
        const a = pendingArgs;
        pendingArgs = null;
        invoke(a);
      }
    }, remaining);
    timer.unref?.();
  };
  const throttled = (...args: Args) => {
    const now = Date.now();
    // With leading disabled, the first call opens the window without invoking;
    // the trailing branch below then schedules it so the call is never lost.
    if (last === 0 && !leading) last = now;
    const remaining = intervalMs - (now - last);
    pendingArgs = args;
    if (remaining <= 0 || last === 0) {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      pendingArgs = null;
      invoke(args);
      return;
    }
    scheduleTrailing(remaining);
  };
  throttled.cancel = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    pendingArgs = null;
  };
  return throttled;
}

/** Run async tasks with a concurrency limit. */
export async function mapPool<Item, Result>(
  items: Iterable<Item> | readonly Item[],
  mapper: (item: Item, index: number) => Result | PromiseLike<Result>,
  { concurrency = 4 }: { concurrency?: number } = {},
): Promise<Result[]> {
  const list = Array.isArray(items) ? items : [...items];
  const results = new Array<Result>(list.length);
  let next = 0;
  const workerCount = Math.min(Math.max(1, Math.floor(concurrency)), list.length);
  const workers = Array.from({ length: workerCount }, async () => {
    while (next < list.length) {
      const index = next;
      next += 1;
      results[index] = await mapper(list[index], index);
    }
  });
  await Promise.all(workers);
  return results;
}

export { coalesceAsync } from './coalesce-async.js';

export function withTimeout<Value>(
  promise: PromiseLike<Value>,
  timeoutMs: number,
  label = 'operation',
): Promise<Value> {
  let timer: Timer | undefined;
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        const error = Object.assign(new Error(`${label} timed out after ${timeoutMs}ms`), {
          code: 'ETIMEDOUT',
        });
        reject(error);
      }, timeoutMs);
      timer.unref?.();
    }),
  ]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

/** Batch items for a short window, then flush as one array. */
export function createBatcher<Item>(
  flushFn: (batch: Item[]) => void | PromiseLike<void>,
  { maxWaitMs = 20, maxSize = 32 }: { maxWaitMs?: number; maxSize?: number } = {},
) {
  let buffer: Item[] = [];
  let timer: Timer | null = null;
  const flush = async () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    if (buffer.length === 0) return;
    const batch = buffer;
    buffer = [];
    await flushFn(batch);
  };
  return {
    push(item: Item): Promise<void> | undefined {
      buffer.push(item);
      if (buffer.length >= maxSize) return flush();
      if (!timer) {
        timer = setTimeout(flush, maxWaitMs);
        timer.unref?.();
      }
      return undefined;
    },
    flush,
    get size() {
      return buffer.length;
    },
  };
}
