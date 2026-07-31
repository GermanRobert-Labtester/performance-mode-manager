// Lightweight memory helpers: registry of caches, weak holder, size estimates.

import { LruCache, type LruCacheStats } from './lru-cache.js';

interface CacheLike {
  readonly size?: number;
  stats?: () => Partial<LruCacheStats>;
  clear?: () => void;
}

export interface RegisteredCacheSnapshot {
  name: string;
  size: number;
  max?: number;
  hits?: number;
  misses?: number;
  evictions?: number;
  hitRate?: number;
}

const registry = new Map<string, CacheLike>();

export function registerCache<T extends CacheLike>(name: string, cache: T): T {
  registry.set(name, cache);
  return cache;
}

export function getRegisteredCaches(): RegisteredCacheSnapshot[] {
  return [...registry.entries()].map(([name, cache]) => {
    const stats = typeof cache.stats === 'function' ? cache.stats() : {};
    return {
      ...stats,
      name: typeof stats.name === 'string' ? stats.name : name,
      size: typeof stats.size === 'number' ? stats.size : (cache.size ?? 0),
    };
  });
}

export function clearAllCaches(predicate?: (name: string, cache: CacheLike) => boolean): void {
  for (const [name, cache] of registry) {
    if (predicate && !predicate(name, cache)) continue;
    cache.clear?.();
  }
}

/** WeakRef-backed value holder; returns undefined if GC collected the value. */
export class WeakValue<T extends object> {
  private readonly ref: { deref(): T | undefined };

  constructor(value: T) {
    this.ref = typeof WeakRef !== 'undefined' ? new WeakRef(value) : { deref: () => value };
  }

  get(): T | undefined {
    return this.ref.deref?.() ?? undefined;
  }
}

/**
 * Approximate deep size of a plain JSON-like value (bytes). Used only for
 * soft cache budgeting — not a precise heap profiler.
 */
const PRIMITIVE_SIZES: Readonly<Record<string, number>> = {
  boolean: 4,
  number: 8,
  bigint: 16,
};

function estimateObjectSize(value: object, seen: WeakSet<object>): number {
  if (seen.has(value)) return 0;
  seen.add(value);
  if (Array.isArray(value)) {
    return 32 + value.reduce((sum, item) => sum + estimateSize(item, seen), 0);
  }
  if (ArrayBuffer.isView(value)) return value.byteLength;
  if (value instanceof ArrayBuffer) return value.byteLength;
  let total = 40;
  for (const [key, val] of Object.entries(value)) {
    total += key.length * 2 + estimateSize(val, seen);
  }
  return total;
}

export function estimateSize(value: unknown, seen = new WeakSet<object>()): number {
  if (value == null) return 0;
  if (typeof value === 'string') return value.length * 2;
  const primitive = PRIMITIVE_SIZES[typeof value];
  if (primitive !== undefined) return primitive;
  if (typeof value !== 'object') return 8;
  return estimateObjectSize(value, seen);
}

export function maybeSuggestGc(): void {
  // Optional: only present under --expose-gc; never required for correctness.
  const gc = Reflect.get(globalThis, 'gc');
  if (typeof gc === 'function') {
    try {
      gc();
    } catch {
      /* optional runtime hint */
    }
  }
}

export interface MemorySnapshot {
  caches: RegisteredCacheSnapshot[];
  timestamp: number;
  heapUsed?: number;
  heapTotal?: number;
  rss?: number;
  external?: number;
}

export function getMemorySnapshot(): MemorySnapshot {
  const base = {
    caches: getRegisteredCaches(),
    timestamp: Date.now(),
  };
  if (typeof process !== 'undefined' && typeof process.memoryUsage === 'function') {
    const mem = process.memoryUsage();
    return {
      ...base,
      heapUsed: mem.heapUsed,
      heapTotal: mem.heapTotal,
      rss: mem.rss,
      external: mem.external,
    };
  }
  return base;
}

export function createBoundedPool<T>(factory: () => T, { max = 8 }: { max?: number } = {}) {
  const free: T[] = [];
  return {
    acquire() {
      return free.pop() ?? factory();
    },
    release(item: T) {
      if (free.length < max) free.push(item);
    },
    get available() {
      return free.length;
    },
    clear() {
      free.length = 0;
    },
  };
}

// Shared string interning for hot program names / service keys.
const stringPool = new LruCache<string>({ max: 512, ttlMs: 0, name: 'string-pool' });
registerCache('string-pool', stringPool);

export function internString(value: unknown): string {
  const s = String(value ?? '');
  const hit = stringPool.get(s);
  if (hit !== undefined) return hit;
  stringPool.set(s, s);
  return s;
}
