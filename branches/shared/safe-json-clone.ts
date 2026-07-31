// Bounded deep-clone of untrusted JSON-like values.
import type { JsonCloneLimits, JsonRecord, JsonValue } from './safe-json.js';

function clonePrimitive(
  item: unknown,
  maxStringLength: number,
): JsonValue | undefined | 'object' {
  let result: JsonValue | undefined | 'object' = undefined;
  if (item === null) result = null;
  else if (typeof item === 'boolean') result = item;
  else if (typeof item === 'string') result = item.length <= maxStringLength ? item : undefined;
  else if (typeof item === 'number') result = Number.isFinite(item) ? item : undefined;
  else if (typeof item === 'object') result = 'object';
  return result;
}

function cloneArray(
  item: unknown[],
  depth: number,
  clone: (item: unknown, depth: number) => JsonValue | undefined,
): JsonValue[] | undefined {
  const output: JsonValue[] = [];
  for (const child of item) {
    const cloned = clone(child, depth + 1);
    if (cloned === undefined) return undefined;
    output.push(cloned);
  }
  return output;
}

function clonePlainObject(
  item: object,
  depth: number,
  clone: (item: unknown, depth: number) => JsonValue | undefined,
): JsonRecord | undefined {
  const prototype = Object.getPrototypeOf(item);
  if (prototype !== Object.prototype && prototype !== null) return undefined;
  const descriptors = Object.getOwnPropertyDescriptors(item);
  const output: JsonRecord = {};
  for (const key of Object.keys(descriptors)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') return undefined;
    const descriptor = descriptors[key];
    if (!descriptor || !Object.hasOwn(descriptor, 'value')) return undefined;
    // Match JSON object semantics: undefined properties are omitted.
    if (descriptor.value === undefined) continue;
    const cloned = clone(descriptor.value, depth + 1);
    if (cloned === undefined) return undefined;
    Object.defineProperty(output, key, {
      configurable: true,
      enumerable: true,
      value: cloned,
      writable: true,
    });
  }
  return output;
}

type CloneContext = {
  readonly seen: WeakSet<object>;
  nodes: number;
  readonly maxNodes: number;
  readonly maxDepth: number;
  readonly maxStringLength: number;
};

function cloneNode(item: unknown, depth: number, ctx: CloneContext): JsonValue | undefined {
  ctx.nodes += 1;
  if (ctx.nodes > ctx.maxNodes || depth > ctx.maxDepth) return undefined;
  const primitive = clonePrimitive(item, ctx.maxStringLength);
  if (primitive !== 'object') return primitive;
  if (ctx.seen.has(item as object)) return undefined;

  ctx.seen.add(item as object);
  try {
    const next = (child: unknown, childDepth: number) => cloneNode(child, childDepth, ctx);
    if (Array.isArray(item)) return cloneArray(item, depth, next);
    return clonePlainObject(item as object, depth, next);
  } finally {
    ctx.seen.delete(item as object);
  }
}

function isJsonRecord(value: JsonValue | undefined): value is JsonRecord {
  return value !== undefined && !Array.isArray(value) && typeof value === 'object' && value !== null;
}

/**
 * Copy an untrusted value into a bounded, data-only JSON record.
 *
 * Unlike JSON.stringify/parse, this rejects cycles, accessors, non-finite
 * numbers, custom prototypes, and pollution keys without invoking user code.
 */
export function cloneJsonRecord(
  value: unknown,
  { maxDepth = 8, maxNodes = 1_024, maxStringLength = 16_384 }: JsonCloneLimits = {},
): JsonRecord | null {
  const ctx: CloneContext = {
    seen: new WeakSet<object>(),
    nodes: 0,
    maxNodes,
    maxDepth,
    maxStringLength,
  };
  const cloned = cloneNode(value, 0, ctx);
  return isJsonRecord(cloned) ? cloned : null;
}
