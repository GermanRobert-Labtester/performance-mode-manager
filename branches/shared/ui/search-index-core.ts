// Core load/group helpers for the global search index.

import { fuzzyFilter } from './fuzzy.js';
import { LruCache } from '../perf/lru-cache.js';
import type {
  SearchCategory,
  SearchGroup,
  SearchProvider,
  SearchResult,
  SearchRow,
} from './search-index-types.js';
import { isSearchCategory, normalizeRow, searchText } from './search-index-types.js';

const CACHE_KEY = 'rows';

export function withDeadline<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`timed out after ${ms}ms`)), ms);
  });
  return Promise.race([promise, deadline]).finally(() => clearTimeout(timer));
}

function rowsFromOutcome(
  outcome: PromiseSettledResult<unknown>,
  category: SearchCategory,
  logWarn: (message: string) => void,
): SearchRow[] {
  if (outcome.status === 'rejected') {
    const reason = outcome.reason;
    const detail = reason instanceof Error ? reason.message : String(reason);
    logWarn(`Search source "${category}" unavailable: ${detail}`);
    return [];
  }
  if (!Array.isArray(outcome.value)) {
    logWarn(`Search source "${category}" returned no list; skipping`);
    return [];
  }
  const rows: SearchRow[] = [];
  for (const raw of outcome.value) {
    const row = normalizeRow(raw, category);
    if (row) rows.push(row);
  }
  return rows;
}

export function collectProviderRows(
  settled: PromiseSettledResult<unknown>[],
  list: readonly SearchProvider[],
  logWarn: (message: string) => void,
): SearchRow[] {
  const rows: SearchRow[] = [];
  for (const [index, outcome] of settled.entries()) {
    const provider = list[index];
    if (!provider || !isSearchCategory(provider.category)) continue;
    rows.push(...rowsFromOutcome(outcome, provider.category, logWarn));
  }
  return rows;
}

export function groupHits(
  scored: ReturnType<typeof fuzzyFilter<SearchRow>>,
  limit: number,
): SearchResult {
  const byCategory = new Map<SearchCategory, ReturnType<typeof fuzzyFilter<SearchRow>>>();
  for (const hit of scored) {
    const category = hit.item.category;
    const existing = byCategory.get(category);
    if (existing) existing.push(hit);
    else byCategory.set(category, [hit]);
  }

  const groups: SearchGroup[] = [];
  let total = 0;
  for (const [category, hits] of byCategory) {
    const capped = hits.slice(0, limit);
    total += capped.length;
    const best = hits[0];
    if (!best) continue;
    groups.push({
      category,
      bestScore: best.score,
      truncated: hits.length > capped.length,
      hidden: hits.length - capped.length,
      results: capped,
    });
  }
  groups.sort((a, b) => b.bestScore - a.bestScore);
  return { groups, total };
}

export function createRowLoader(args: {
  list: readonly SearchProvider[];
  ttlMs: number;
  providerTimeoutMs: number;
  logWarn: (message: string) => void;
}): {
  loadRows: () => Promise<SearchRow[]>;
  invalidate: () => void;
} {
  const { list, ttlMs, providerTimeoutMs, logWarn } = args;
  const cache = new LruCache<SearchRow[]>({ max: 1, ttlMs, name: 'search-index' });
  let inFlight: Promise<SearchRow[]> | null = null;

  async function loadRows(): Promise<SearchRow[]> {
    const cached = cache.get(CACHE_KEY);
    if (cached) return cached;
    if (inFlight) return inFlight;

    inFlight = (async () => {
      const settled = await Promise.allSettled(
        list.map(provider => withDeadline(
          (async () => provider.load())(),
          providerTimeoutMs,
        )),
      );
      const rows = collectProviderRows(settled, list, logWarn);
      cache.set(CACHE_KEY, rows);
      return rows;
    })();

    try {
      return await inFlight;
    } finally {
      inFlight = null;
    }
  }

  return {
    loadRows,
    invalidate: () => { cache.clear(); },
  };
}

export function runSearch(
  rows: SearchRow[],
  query: string,
  limit: number,
): SearchResult {
  return groupHits(fuzzyFilter(query ?? '', rows, searchText), limit);
}
