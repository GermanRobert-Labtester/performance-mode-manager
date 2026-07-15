// Bounded LRU + TTL cache for expensive system reads and pure computations.
// Evicts least-recently-used entries when over capacity and drops expired keys
// on access. Designed for single-threaded Node/Electron event loops.

export class LruCache {
  /**
   * @param {{ max?: number, ttlMs?: number, name?: string }} [options]
   */
  constructor({ max = 64, ttlMs = 0, name = 'cache' } = {}) {
    this.max = Math.max(1, max);
    this.ttlMs = Math.max(0, ttlMs);
    this.name = name;
    /** @type {Map<string, { value: unknown, expiresAt: number, size: number }>} */
    this.map = new Map();
    this.hits = 0;
    this.misses = 0;
    this.evictions = 0;
  }

  get size() {
    return this.map.size;
  }

  stats() {
    const total = this.hits + this.misses;
    return {
      name: this.name,
      size: this.map.size,
      max: this.max,
      hits: this.hits,
      misses: this.misses,
      evictions: this.evictions,
      hitRate: total ? this.hits / total : 0
    };
  }

  has(key) {
    return this.get(key) !== undefined || this.map.has(String(key));
  }

  get(key) {
    const k = String(key);
    const entry = this.map.get(k);
    if (!entry) {
      this.misses += 1;
      return undefined;
    }
    if (this.ttlMs > 0 && entry.expiresAt > 0 && Date.now() > entry.expiresAt) {
      this.map.delete(k);
      this.misses += 1;
      this.evictions += 1;
      return undefined;
    }
    // Refresh recency: re-insert at the end of Map iteration order.
    this.map.delete(k);
    this.map.set(k, entry);
    this.hits += 1;
    return entry.value;
  }

  set(key, value, { ttlMs, size = 1 } = {}) {
    const k = String(key);
    const ttl = ttlMs ?? this.ttlMs;
    const entry = {
      value,
      expiresAt: ttl > 0 ? Date.now() + ttl : 0,
      size: Math.max(1, size)
    };
    if (this.map.has(k)) this.map.delete(k);
    this.map.set(k, entry);
    this.#evictOverflow();
    return value;
  }

  delete(key) {
    return this.map.delete(String(key));
  }

  clear() {
    this.map.clear();
  }

  #evictOverflow() {
    while (this.map.size > this.max) {
      const oldest = this.map.keys().next().value;
      this.map.delete(oldest);
      this.evictions += 1;
    }
  }

  /**
   * Get or compute and store. Concurrent callers for the same key share one
   * in-flight promise (single-flight) to avoid thundering herds on cold cache.
   */
  async getOrSet(key, producer, options = {}) {
    const cached = this.get(key);
    if (cached !== undefined) return cached;
    const inflightKey = `__inflight:${key}`;
    const existing = this.map.get(inflightKey);
    if (existing?.value && typeof existing.value.then === 'function') {
      return existing.value;
    }
    const promise = Promise.resolve()
      .then(producer)
      .then(value => {
        this.map.delete(inflightKey);
        this.set(key, value, options);
        return value;
      })
      .catch(error => {
        this.map.delete(inflightKey);
        throw error;
      });
    this.map.set(inflightKey, { value: promise, expiresAt: 0, size: 1 });
    this.#evictOverflow();
    return promise;
  }
}

export function memoize(fn, { max = 64, ttlMs = 0, keyFn = (...args) => JSON.stringify(args) } = {}) {
  const cache = new LruCache({ max, ttlMs, name: fn.name || 'memoize' });
  const memoized = (...args) => {
    const key = keyFn(...args);
    const hit = cache.get(key);
    if (hit !== undefined) return hit;
    const value = fn(...args);
    cache.set(key, value);
    return value;
  };
  memoized.cache = cache;
  memoized.clear = () => cache.clear();
  return memoized;
}

export async function memoizeAsync(fn, options = {}) {
  const cache = new LruCache({
    max: options.max ?? 64,
    ttlMs: options.ttlMs ?? 0,
    name: fn.name || 'memoizeAsync'
  });
  const keyFn = options.keyFn ?? ((...args) => JSON.stringify(args));
  const memoized = (...args) => cache.getOrSet(keyFn(...args), () => fn(...args));
  memoized.cache = cache;
  memoized.clear = () => cache.clear();
  return memoized;
}

// Factory form that returns a sync-callable async memoizer immediately.
export function createAsyncMemo(fn, { max = 64, ttlMs = 0, keyFn = (...args) => JSON.stringify(args), name } = {}) {
  const cache = new LruCache({ max, ttlMs, name: name || fn.name || 'asyncMemo' });
  const memoized = (...args) => cache.getOrSet(keyFn(...args), () => fn(...args));
  memoized.cache = cache;
  memoized.clear = () => cache.clear();
  return memoized;
}
