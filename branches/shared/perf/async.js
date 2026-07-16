// Async scheduling helpers: debounce, throttle, batching, limited concurrency.

export function debounce(fn, delayMs = 100) {
  let timer = null;
  let lastArgs = null;
  const debounced = (...args) => {
    lastArgs = args;
    clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      const a = lastArgs;
      lastArgs = null;
      fn(...a);
    }, delayMs);
    timer.unref?.();
  };
  debounced.cancel = () => {
    clearTimeout(timer);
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

export function throttle(fn, intervalMs = 100, { leading = true, trailing = true } = {}) {
  let last = 0;
  let timer = null;
  let pendingArgs = null;
  const invoke = (args) => {
    last = Date.now();
    fn(...args);
  };
  const throttled = (...args) => {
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
    if (trailing && !timer) {
      timer = setTimeout(() => {
        timer = null;
        if (pendingArgs) {
          const a = pendingArgs;
          pendingArgs = null;
          invoke(a);
        }
      }, remaining);
      timer.unref?.();
    }
  };
  throttled.cancel = () => {
    clearTimeout(timer);
    timer = null;
    pendingArgs = null;
  };
  return throttled;
}

/** Run async tasks with a concurrency limit. */
export async function mapPool(items, mapper, { concurrency = 4 } = {}) {
  const list = Array.isArray(items) ? items : [...items];
  const results = new Array(list.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(concurrency, list.length) }, async () => {
    while (next < list.length) {
      const index = next;
      next += 1;
      results[index] = await mapper(list[index], index);
    }
  });
  await Promise.all(workers);
  return results;
}

/** Coalesce rapid calls into one trailing execution with the latest args. */
export function coalesceAsync(fn, { waitMs = 16 } = {}) {
  let timer = null;
  let pending = null;
  let inflight = null;
  // One shared promise per coalescing window. Earlier versions created a new
  // promise per call and cancelled the previous call's timer, which left every
  // superseded caller's promise permanently unsettled.
  let waiting = null;
  return function coalesced(...args) {
    pending = args;
    if (inflight) return inflight;
    if (!waiting) {
      let resolve, reject;
      const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
      waiting = { promise, resolve, reject };
    }
    const settled = waiting;
    const run = () => {
      timer = null;
      waiting = null;
      const a = pending;
      pending = null;
      inflight = Promise.resolve()
        .then(() => fn.apply(this, a))
        .then(value => {
          inflight = null;
          if (pending) {
            // Another call arrived while we were running — schedule again.
            return coalesced.apply(this, pending).then(settled.resolve, settled.reject);
          }
          settled.resolve(value);
        })
        .catch(error => {
          inflight = null;
          settled.reject(error);
        });
    };
    clearTimeout(timer);
    timer = setTimeout(run, waitMs);
    timer.unref?.();
    return waiting.promise;
  };
}

export function withTimeout(promise, timeoutMs, label = 'operation') {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => {
        const error = new Error(`${label} timed out after ${timeoutMs}ms`);
        error.code = 'ETIMEDOUT';
        reject(error);
      }, timeoutMs);
      timer.unref?.();
    })
  ]).finally(() => clearTimeout(timer));
}

/** Batch items for a short window, then flush as one array. */
export function createBatcher(flushFn, { maxWaitMs = 20, maxSize = 32 } = {}) {
  let buffer = [];
  let timer = null;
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
    push(item) {
      buffer.push(item);
      if (buffer.length >= maxSize) return flush();
      if (!timer) {
        timer = setTimeout(flush, maxWaitMs);
        timer.unref?.();
      }
    },
    flush,
    get size() { return buffer.length; }
  };
}
