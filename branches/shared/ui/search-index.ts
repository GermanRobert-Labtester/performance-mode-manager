// Global search: one query across the actions registry and the live system
// data (processes, services, kernel params, journal, firmware).
//
// The spec's acceptance case is searching "i2c" and getting the kernel
// messages, the parameter status, and the related actions together, rather
// than having to know which of five screens owns the answer.
//
// Two constraints shape everything here:
//
//   1. This module is in shared/ and does no I/O. Every source is a provider
//      injected by the caller — that is what lets the TUI, the GUI, and the
//      tests feed it the same way, and it keeps /proc-reading code out of a
//      module the sandboxed renderer imports.
//
//   2. The data is unreliable by nature. journald may be absent, fwupd may not
//      be installed, a /proc walk may race a dying process. A provider that
//      throws, hangs, or returns nonsense must cost the user that one category
//      and nothing else — never the whole search.

export {
  SEARCH_CATEGORIES,
  type SearchCategory,
  type SearchProvider,
  type SearchRow,
  type SearchGroup,
  type SearchResult,
  type SearchIndex,
} from './search-index-types.js';

import { isSearchCategory, type SearchIndex, type SearchProvider } from './search-index-types.js';
import { createRowLoader, runSearch } from './search-index-core.js';

const DEFAULT_TTL_MS = 5_000;
const DEFAULT_LIMIT = 20;
const DEFAULT_PROVIDER_TIMEOUT_MS = 250;

/**
 * Build a lazy, cached search index over a set of providers.
 */
export function createSearchIndex({
  providers,
  ttlMs = DEFAULT_TTL_MS,
  providerTimeoutMs = DEFAULT_PROVIDER_TIMEOUT_MS,
  logWarn = () => {},
}: {
  providers?: readonly SearchProvider[];
  ttlMs?: number;
  providerTimeoutMs?: number;
  logWarn?: (message: string) => void;
} = {}): SearchIndex {
  const list = Array.isArray(providers) ? providers : [];

  for (const provider of list) {
    if (!isSearchCategory(provider?.category)) {
      throw new Error(`Unknown search category: ${provider?.category}`);
    }
    if (typeof provider.load !== 'function') {
      throw new Error(`Search provider ${provider.category} has no load()`);
    }
  }

  const { loadRows, invalidate } = createRowLoader({
    list,
    ttlMs,
    providerTimeoutMs,
    logWarn,
  });

  return {
    async search(query, { limit = DEFAULT_LIMIT } = {}) {
      const rows = await loadRows();
      return runSearch(rows, query, limit);
    },
    invalidate,
  };
}
