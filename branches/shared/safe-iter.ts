// Safe iteration helpers. forEach/map that throw mid-way leave partial work and
// silent failures; these continue with logging and skip nullish entries.

import { warn as logWarn } from './log.js';

export interface SafeIterationOptions {
  label?: string;
  skipNull?: boolean;
}

function errorMessage(error: unknown): unknown {
  return error instanceof Error ? error.message : error;
}

export function forEachSafe<Item>(
  items: Iterable<Item> | null | undefined,
  fn: (item: Item, index: number) => void,
  { label = 'forEachSafe', skipNull = true }: SafeIterationOptions = {},
): number {
  if (items == null) return 0;
  const list = Array.isArray(items) ? items : Array.from(items ?? []);
  let index = 0;
  let handled = 0;
  for (const item of list) {
    const current = index;
    index += 1;
    if (skipNull && item == null) continue;
    try {
      fn(item, current);
      handled += 1;
    } catch (error) {
      logWarn(`${label} failed at index ${current}:`, errorMessage(error));
    }
  }
  return handled;
}

export function mapSafe<Item, Result>(
  items: Iterable<Item> | null | undefined,
  fn: (item: Item, index: number) => Result,
  { label = 'mapSafe', skipNull = true }: SafeIterationOptions = {},
): Result[] {
  if (items == null) return [];
  const list = Array.isArray(items) ? items : Array.from(items ?? []);
  const out: Result[] = [];
  list.forEach((item, index) => {
    if (skipNull && item == null) return;
    try {
      out.push(fn(item, index));
    } catch (error) {
      logWarn(`${label} failed at index ${index}:`, errorMessage(error));
    }
  });
  return out;
}

export function filterDefined<Item>(items: readonly (Item | null | undefined)[]): Item[];
export function filterDefined(items: unknown): unknown[];
export function filterDefined(items: unknown): unknown[] {
  if (!Array.isArray(items)) return [];
  return items.filter((item: unknown) => item != null);
}

export function atIndex<Item, Fallback = undefined>(
  items: readonly Item[],
  index: unknown,
  fallback?: Fallback,
): Item | Fallback | undefined;
export function atIndex(items: unknown, index: unknown, fallback?: unknown): unknown {
  const notArray = !Array.isArray(items);
  const badIndex =
    typeof index !== 'number' ||
    !Number.isInteger(index) ||
    index < 0 ||
    (!notArray && index >= items.length);
  if (notArray || badIndex) {
    return fallback;
  }
  return items[index];
}
