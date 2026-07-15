// Lightweight memory helpers: registry of caches, weak holder, size estimates.

import { LruCache } from './lru-cache.js';

const registry = new Map();

export function registerCache(name, cache) {
  registry.set(name, cache);
  return cache;
}

export function getRegisteredCaches() {
  return [...registry.entries()].map(([name, cache]) => ({
    name,
    ...(typeof cache.stats === 'function' ? cache.stats() : { size: cache.size ?? 0 })
  }));
}

export function clearAllCaches(predicate) {
  for (const [name, cache] of registry) {
    if (predicate && !predicate(name, cache)) continue;
    cache.clear?.();
  }
}

/** WeakRef-backed value holder; returns undefined if GC collected the value. */
export class WeakValue {
  constructor(value) {
    this.ref = typeof WeakRef !== 'undefined' ? new WeakRef(value) : { deref: () => value };
  }

  get() {
    return this.ref.deref?.() ?? undefined;
  }
}

/**
 * Approximate deep size of a plain JSON-like value (bytes). Used only for
 * soft cache budgeting — not a precise heap profiler.
 */
export function estimateSize(value, seen = new WeakSet()) {
  if (value == null) return 0;
  const t = typeof value;
  if (t === 'boolean') return 4;
  if (t === 'number') return 8;
  if (t === 'string') return value.length * 2;
  if (t === 'bigint') return 16;
  if (t !== 'object') return 8;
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

export function maybeSuggestGc() {
  // Optional: only present under --expose-gc; never required for correctness.
  if (typeof globalThis.gc === 'function') {
    try { globalThis.gc(); } catch { /* ignore */ }
  }
}

export function getMemorySnapshot() {
  const base = {
    caches: getRegisteredCaches(),
    timestamp: Date.now()
  };
  if (typeof process !== 'undefined' && typeof process.memoryUsage === 'function') {
    const mem = process.memoryUsage();
    return {
      ...base,
      heapUsed: mem.heapUsed,
      heapTotal: mem.heapTotal,
      rss: mem.rss,
      external: mem.external
    };
  }
  return base;
}

export function createBoundedPool(factory, { max = 8 } = {}) {
  const free = [];
  return {
    acquire() {
      return free.pop() ?? factory();
    },
    release(item) {
      if (free.length < max) free.push(item);
    },
    get available() { return free.length; },
    clear() { free.length = 0; }
  };
}

// Shared string interning for hot program names / service keys.
const stringPool = new LruCache({ max: 512, ttlMs: 0, name: 'string-pool' });
registerCache('string-pool', stringPool);

export function internString(value) {
  const s = String(value ?? '');
  const hit = stringPool.get(s);
  if (hit !== undefined) return hit;
  stringPool.set(s, s);
  return s;
}
