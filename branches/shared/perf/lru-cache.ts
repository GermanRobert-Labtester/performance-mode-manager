// Bounded LRU + TTL cache for expensive system reads and pure computations.
// Evicts least-recently-used entries when over capacity and drops expired keys
// on access. Designed for single-threaded Node/Electron event loops.

export interface LruCacheOptions {
  max?: number;
  ttlMs?: number;
  name?: string;
}

export interface CacheEntryOptions {
  ttlMs?: number;
  size?: number;
}

export interface LruCacheStats {
  name: string;
  size: number;
  max: number;
  hits: number;
  misses: number;
  evictions: number;
  hitRate: number;
}

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
  size: number;
}

export class LruCache<T = unknown> {
  readonly max: number;
  readonly ttlMs: number;
  readonly name: string;
  private readonly map = new Map<string, CacheEntry<T>>();
  private readonly inflight = new Map<string, Promise<T>>();
  private hits = 0;
  private misses = 0;
  private evictions = 0;

  constructor({ max = 64, ttlMs = 0, name = 'cache' }: LruCacheOptions = {}) {
    this.max = Math.max(1, max);
    this.ttlMs = Math.max(0, ttlMs);
    this.name = name;
  }

  get size() {
    return this.map.size;
  }

  stats(): LruCacheStats {
    const total = this.hits + this.misses;
    return {
      name: this.name,
      size: this.map.size,
      max: this.max,
      hits: this.hits,
      misses: this.misses,
      evictions: this.evictions,
      hitRate: total ? this.hits / total : 0,
    };
  }

  has(key: unknown): boolean {
    return this.get(key) !== undefined || this.map.has(String(key));
  }

  get(key: unknown): T | undefined {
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

  set(key: unknown, value: T, { ttlMs, size = 1 }: CacheEntryOptions = {}): T {
    const k = String(key);
    const ttl = ttlMs ?? this.ttlMs;
    const entry = {
      value,
      expiresAt: ttl > 0 ? Date.now() + ttl : 0,
      size: Math.max(1, size),
    };
    if (this.map.has(k)) this.map.delete(k);
    this.map.set(k, entry);
    this.#evictOverflow();
    return value;
  }

  delete(key: unknown): boolean {
    return this.map.delete(String(key));
  }

  clear() {
    this.map.clear();
    this.inflight.clear();
  }

  #evictOverflow() {
    while (this.map.size > this.max) {
      const oldest = this.map.keys().next().value;
      if (oldest === undefined) break;
      this.map.delete(oldest);
      this.evictions += 1;
    }
  }

  /**
   * Get or compute and store. Concurrent callers for the same key share one
   * in-flight promise (single-flight) to avoid thundering herds on cold cache.
   */
  async getOrSet(
    key: unknown,
    producer: () => T | PromiseLike<T>,
    options: CacheEntryOptions = {},
  ): Promise<T> {
    const cached = this.get(key);
    if (cached !== undefined) return cached;
    const inflightKey = String(key);
    const existing = this.inflight.get(inflightKey);
    if (existing) return existing;
    const promise = Promise.resolve()
      .then(producer)
      .then((value) => {
        this.inflight.delete(inflightKey);
        this.set(key, value, options);
        return value;
      })
      .catch((error) => {
        this.inflight.delete(inflightKey);
        throw error;
      });
    this.inflight.set(inflightKey, promise);
    return promise;
  }
}

type KeyFunction<Args extends unknown[]> = (...args: Args) => string;

interface MemoizeOptions<Args extends unknown[]> extends LruCacheOptions {
  keyFn?: KeyFunction<Args>;
}

export type Memoized<Args extends unknown[], Result> = ((...args: Args) => Result) & {
  cache: LruCache<Result>;
  clear(): void;
};

export type AsyncMemoized<Args extends unknown[], Result> = ((...args: Args) => Promise<Result>) & {
  cache: LruCache<Result>;
  clear(): void;
};

function jsonKey(...args: unknown[]): string {
  return JSON.stringify(args);
}

export function memoize<Args extends unknown[], Result>(
  fn: (...args: Args) => Result,
  { max = 64, ttlMs = 0, keyFn = jsonKey }: MemoizeOptions<Args> = {},
): Memoized<Args, Result> {
  const cache = new LruCache<Result>({ max, ttlMs, name: fn.name || 'memoize' });
  const memoized = (...args: Args) => {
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

export async function memoizeAsync<Args extends unknown[], Result>(
  fn: (...args: Args) => Result | PromiseLike<Result>,
  options: MemoizeOptions<Args> = {},
): Promise<AsyncMemoized<Args, Result>> {
  const cache = new LruCache<Result>({
    max: options.max ?? 64,
    ttlMs: options.ttlMs ?? 0,
    name: fn.name || 'memoizeAsync',
  });
  const keyFn = options.keyFn ?? jsonKey;
  const memoized = (...args: Args) => cache.getOrSet(keyFn(...args), () => fn(...args));
  memoized.cache = cache;
  memoized.clear = () => cache.clear();
  return memoized;
}

// Factory form that returns a sync-callable async memoizer immediately.
export function createAsyncMemo<Args extends unknown[], Result>(
  fn: (...args: Args) => Result | PromiseLike<Result>,
  { max = 64, ttlMs = 0, keyFn = jsonKey, name }: MemoizeOptions<Args> = {},
): AsyncMemoized<Args, Result> {
  const cache = new LruCache<Result>({ max, ttlMs, name: name || fn.name || 'asyncMemo' });
  const memoized = (...args: Args) => cache.getOrSet(keyFn(...args), () => fn(...args));
  memoized.cache = cache;
  memoized.clear = () => cache.clear();
  return memoized;
}
