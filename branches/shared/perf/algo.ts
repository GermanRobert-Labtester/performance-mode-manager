// Algorithm helpers: top-K selection, binary search, early-exit filters.

export type Comparator<T> = (left: T, right: T) => number;
type Comparable = string | number | bigint;

function defaultCompare<T extends Comparable>(left: T, right: T): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

/** Partial top-K sort — O(n log k) for k << n via a simple heap-like approach. */
export function topK<T>(items: readonly T[], compare: Comparator<T>, k: number): T[] {
  if (!Array.isArray(items) || k <= 0) return [];
  if (items.length <= k) return items.slice().sort(compare);

  // Maintain a k-sized "window" of best items. For small k (≤50) this is enough.
  const result = items.slice(0, k).sort(compare);
  const worst = () => result[result.length - 1];
  for (let i = k; i < items.length; i += 1) {
    const item = items[i];
    if (compare(item, worst()) < 0) {
      // Better than current worst — insert in order.
      let lo = 0;
      let hi = result.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (compare(item, result[mid]) < 0) hi = mid;
        else lo = mid + 1;
      }
      result.splice(lo, 0, item);
      result.pop();
    }
  }
  return result;
}

export function binarySearch<T extends Comparable>(
  sorted: readonly T[],
  target: T,
  compare: Comparator<T> = defaultCompare,
): number {
  let lo = 0;
  let hi = sorted.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const cmp = compare(sorted[mid], target);
    if (cmp === 0) return mid;
    if (cmp < 0) lo = mid + 1;
    else hi = mid - 1;
  }
  return -1;
}

/** Binary search insertion point (lower bound). */
export function lowerBound<T extends Comparable>(
  sorted: readonly T[],
  target: T,
  compare: Comparator<T> = defaultCompare,
): number {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (compare(sorted[mid], target) < 0) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function filterEarly<T>(
  items: readonly T[],
  predicate: (item: T, index: number) => boolean,
  limit = Infinity,
): T[] {
  if (!Array.isArray(items) || limit <= 0) return [];
  const out: T[] = [];
  for (let i = 0; i < items.length; i += 1) {
    if (predicate(items[i], i)) {
      out.push(items[i]);
      if (out.length >= limit) break;
    }
  }
  return out;
}

// Compiled regex cache — avoids recompiling the same pattern in hot paths.
const regexCache = new Map<string, RegExp>();
export function getCachedRegex(source: string, flags = ''): RegExp {
  const key = `${flags}\0${source}`;
  let re = regexCache.get(key);
  if (!re) {
    re = new RegExp(source, flags);
    if (regexCache.size > 128) {
      const first = regexCache.keys().next().value;
      if (first !== undefined) regexCache.delete(first);
    }
    regexCache.set(key, re);
  }
  return re;
}

export function uniqueBy<T, Key>(items: Iterable<T>, keyFn: (item: T) => Key): T[] {
  const seen = new Set<Key>();
  const out: T[] = [];
  for (const item of items) {
    const key = keyFn(item);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}
