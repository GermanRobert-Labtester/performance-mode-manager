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

import { fuzzyFilter } from './fuzzy.js';
import { LruCache } from '../perf/lru-cache.js';

// The category vocabulary. Providers declare one of these; anything else is a
// typo, and a typo'd category would render as an unstyled heading nobody
// planned for. Refusing at construction turns that into a wiring-time error.
export const SEARCH_CATEGORIES = Object.freeze([
  'Actions', 'Processes', 'Services', 'Kernel', 'Journal', 'Firmware',
  'Memory', 'Security', 'Linux-wide', 'Linux Deep', 'Linux V3', 'Linux V4', 'Linux V5', 'Linux V6', 'Linux V7',
]);

// Live system data goes stale fast — a process list from a minute ago is
// worse than no list. Short enough to stay honest, long enough that typing
// "i2c" one character at a time does not mean six /proc walks.
const DEFAULT_TTL_MS = 5_000;

// Per group, not overall: the point of grouping is that each category gets a
// fair showing, so one chatty category must not crowd the others out.
const DEFAULT_LIMIT = 20;

// A provider gets this long to answer before its category is dropped for this
// query. Sized for a keystroke, not for the source: getFwupdDevices() runs
// `fwupdmgr refresh` with a 45s timeout of its own, and getSecurityAudit()
// shells out to `systemd-analyze security`. Without a deadline here, typing a
// letter could block on either of them.
const DEFAULT_PROVIDER_TIMEOUT_MS = 250;

const CACHE_KEY = 'rows';

/**
 * Resolve `promise`, or reject on the deadline — whichever comes first.
 *
 * The timer is always cleared: a pending timer keeps the event loop alive, so
 * leaking one here would mean a TUI that refuses to exit.
 */
function withDeadline(promise, ms) {
  let timer;
  const deadline = new Promise((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`timed out after ${ms}ms`)), ms);
  });
  return Promise.race([promise, deadline]).finally(() => clearTimeout(timer));
}

/**
 * The text a row is matched against.
 *
 * By default that is the title plus the subtitle, because for most rows both
 * are prose about the thing — a kernel parameter's description is exactly what
 * someone would search for.
 *
 * A row may override the whole of it with `keywords`, and processes must. The
 * matcher is a subsequence matcher, so the longer a string is the more it
 * matches: a process row's title is its full command line, and i-2-c is a
 * subsequence of nearly any 400-character firefox invocation. Running the real
 * thing turned up `grok`, `konsole` and three firefox tabs as "i2c" hits,
 * ranked level with an actual `i2c i2c-3: SMBus Timeout!` from the journal.
 * Length alone should not buy a row relevance.
 */
function searchText(row) {
  if (row.keywords) return row.keywords;
  return row.subtitle ? `${row.title} ${row.subtitle}` : row.title;
}

/**
 * Normalize one provider row, or reject it.
 *
 * A row without a title has nothing to show and nothing to match, so it is
 * dropped rather than rendered as "undefined".
 */
function normalizeRow(row, category) {
  if (!row || typeof row !== 'object') return null;
  if (typeof row.title !== 'string' || row.title === '') return null;
  return {
    id: typeof row.id === 'string' ? row.id : row.title,
    title: row.title,
    subtitle: typeof row.subtitle === 'string' ? row.subtitle : '',
    keywords: typeof row.keywords === 'string' ? row.keywords : null,
    category,
    // Carried through untouched for the caller to act on — an actionId to run,
    // a pid to kill. This module never interprets it.
    data: row.data ?? null
  };
}

/**
 * Build a lazy, cached search index over a set of providers.
 *
 * @param {object} options
 * @param {{ category: string, load: () => Promise<object[]> }[]} options.providers
 * @param {number} [options.ttlMs] - how long loaded rows stay fresh
 * @param {number} [options.providerTimeoutMs] - per-provider deadline
 * @param {(message: string) => void} [options.logWarn]
 * @returns {{ search: Function, invalidate: Function }}
 */
export function createSearchIndex({
  providers,
  ttlMs = DEFAULT_TTL_MS,
  providerTimeoutMs = DEFAULT_PROVIDER_TIMEOUT_MS,
  logWarn = () => {}
} = {}) {
  const list = Array.isArray(providers) ? providers : [];

  for (const provider of list) {
    if (!SEARCH_CATEGORIES.includes(provider?.category)) {
      throw new Error(`Unknown search category: ${provider?.category}`);
    }
    if (typeof provider.load !== 'function') {
      throw new Error(`Search provider ${provider.category} has no load()`);
    }
  }

  // One entry, holding every row. The LRU is here for its TTL, not its
  // eviction — the alternative was a bespoke timestamp check, and this
  // already exists.
  const cache = new LruCache({ max: 1, ttlMs, name: 'search-index' });

  // Deduplicates concurrent loads. Without this, three keystrokes in flight at
  // once mean three simultaneous /proc walks, which is exactly when the box is
  // least able to afford them.
  let inFlight = null;

  async function loadRows() {
    const cached = cache.get(CACHE_KEY);
    if (cached) return cached;
    if (inFlight) return inFlight;

    inFlight = (async () => {
      // allSettled, not all: one rejecting provider must not reject the rest.
      // The deadline turns "hangs" into "rejects", so a slow source and a
      // broken one cost the user the same thing — that one category.
      const settled = await Promise.allSettled(
        list.map(provider => withDeadline(
          // In a try, because a provider that throws synchronously would
          // otherwise escape the allSettled entirely.
          (async () => provider.load())(),
          providerTimeoutMs
        ))
      );

      const rows = [];
      for (const [index, outcome] of settled.entries()) {
        const { category } = list[index];
        if (outcome.status === 'rejected') {
          logWarn(`Search source "${category}" unavailable: ${outcome.reason?.message ?? outcome.reason}`);
          continue;
        }
        if (!Array.isArray(outcome.value)) {
          logWarn(`Search source "${category}" returned no list; skipping`);
          continue;
        }
        for (const raw of outcome.value) {
          const row = normalizeRow(raw, category);
          if (row) rows.push(row);
        }
      }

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
    /**
     * @param {string} query
     * @param {{ limit?: number }} [options]
     * @returns {Promise<{ groups: object[], total: number }>} groups ordered
     *   by their best match, strongest first. Empty groups are omitted — a
     *   heading with nothing under it is worse than no heading.
     */
    async search(query, { limit = DEFAULT_LIMIT } = {}) {
      const rows = await loadRows();
      const scored = fuzzyFilter(query ?? '', rows, searchText);

      const byCategory = new Map();
      for (const hit of scored) {
        const category = hit.item.category;
        if (!byCategory.has(category)) byCategory.set(category, []);
        byCategory.get(category).push(hit);
      }

      const groups = [];
      let total = 0;
      for (const [category, hits] of byCategory) {
        // fuzzyFilter already sorted globally by score, so each category's
        // slice is in order and its first hit is its best.
        const capped = hits.slice(0, limit);
        total += capped.length;
        groups.push({
          category,
          bestScore: hits[0].score,
          truncated: hits.length > capped.length,
          hidden: hits.length - capped.length,
          results: capped
        });
      }

      // Rank the categories themselves, so the answer the user meant is not
      // buried under a fixed category order.
      groups.sort((a, b) => b.bestScore - a.bestScore);
      return { groups, total };
    },

    /** Drop the cached rows; the next search re-reads every source. */
    invalidate() {
      cache.clear();
    }
  };
}
