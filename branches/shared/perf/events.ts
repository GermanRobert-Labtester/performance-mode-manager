// Lightweight invalidation bus so writers (tuning) can drop stale monitor caches.

import { warn as logWarn } from '../log.js';

export type CacheInvalidationDetail = Readonly<Record<string, unknown>>;
export type CacheInvalidationListener = (scope: string, detail: CacheInvalidationDetail) => void;

const listeners = new Set<CacheInvalidationListener>();

export function onCacheInvalidate(listener: CacheInvalidationListener): () => boolean {
  if (typeof listener !== 'function') return () => false;
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function invalidateCaches(scope = '*', detail: CacheInvalidationDetail = {}): void {
  for (const listener of [...listeners]) {
    try {
      listener(scope, detail);
    } catch (error) {
      logWarn(
        'Cache invalidation listener failed:',
        error instanceof Error ? error.message : error,
      );
    }
  }
}
