// Safe iteration helpers. forEach/map that throw mid-way leave partial work and
// silent failures; these continue with logging and skip nullish entries.

import { warn as logWarn } from './log.js';

export function forEachSafe(items, fn, { label = 'forEachSafe', skipNull = true } = {}) {
  if (items == null) return 0;
  const list = Array.isArray(items) ? items : Array.from(items ?? []);
  let index = 0;
  let handled = 0;
  for (const item of list) {
    const current = index;
    index += 1;
    if (skipNull && (item == null)) continue;
    try {
      fn(item, current);
      handled += 1;
    } catch (error) {
      logWarn(`${label} failed at index ${current}:`, error?.message || error);
    }
  }
  return handled;
}

export function mapSafe(items, fn, { label = 'mapSafe', skipNull = true } = {}) {
  if (items == null) return [];
  const list = Array.isArray(items) ? items : Array.from(items ?? []);
  const out = [];
  list.forEach((item, index) => {
    if (skipNull && item == null) return;
    try {
      out.push(fn(item, index));
    } catch (error) {
      logWarn(`${label} failed at index ${index}:`, error?.message || error);
    }
  });
  return out;
}

export function filterDefined(items) {
  if (!Array.isArray(items)) return [];
  return items.filter(item => item != null);
}

export function atIndex(items, index, fallback = undefined) {
  if (!Array.isArray(items) || !Number.isInteger(index) || index < 0 || index >= items.length) {
    return fallback;
  }
  return items[index];
}
