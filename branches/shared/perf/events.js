// Lightweight invalidation bus so writers (tuning) can drop stale monitor caches.

import { warn as logWarn } from '../log.js';

const listeners = new Set();

export function onCacheInvalidate(listener) {
  if (typeof listener !== 'function') return () => {};
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function invalidateCaches(scope = '*', detail = {}) {
  for (const listener of [...listeners]) {
    try {
      listener(scope, detail);
    } catch (error) {
      logWarn('Cache invalidation listener failed:', error?.message || error);
    }
  }
}
