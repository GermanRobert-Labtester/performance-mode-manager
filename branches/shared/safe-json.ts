// Safe JSON helpers used at process startup and for persisted state. A corrupt
// file must never take down the app — fall back and optionally log.

import { warn as logWarn } from './log.js';

export interface JsonParseOptions {
  label?: string;
}

export type JsonObject = Record<string, unknown>;

export type JsonValue = null | boolean | number | string | JsonValue[] | JsonRecord;
export type JsonRecord = { [key: string]: JsonValue };

export interface JsonCloneLimits {
  maxDepth?: number;
  maxNodes?: number;
  maxStringLength?: number;
}

export function isJsonObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export { cloneJsonRecord } from './safe-json-clone.js';

function errorMessage(error: unknown): unknown {
  return error instanceof Error ? error.message : error;
}

export function safeJsonParse(
  text: unknown,
  fallback: unknown = null,
  { label = 'JSON' }: JsonParseOptions = {},
): unknown {
  if (text == null || text === '') return fallback;
  if (typeof text !== 'string') return fallback;
  try {
    const parsed: unknown = JSON.parse(text);
    return parsed === undefined ? fallback : parsed;
  } catch (error) {
    logWarn(`${label} parse failed:`, errorMessage(error));
    return fallback;
  }
}

export function safeJsonParseObject(
  text: unknown,
  fallback: JsonObject | null = {},
  options: JsonParseOptions = {},
): JsonObject | null {
  const parsed = safeJsonParse(text, null, options);
  if (!isJsonObject(parsed)) return fallback;
  return parsed;
}

export type ReadUtf8FileSync = (filePath: string, encoding: 'utf8') => string;

export function readJsonFileSync(
  readFileSync: ReadUtf8FileSync,
  filePath: string,
  fallback: unknown = null,
  options: JsonParseOptions = {},
): unknown {
  try {
    const raw = readFileSync(filePath, 'utf8');
    return safeJsonParse(raw, fallback, { label: options.label || filePath });
  } catch (error) {
    const code =
      typeof error === 'object' && error !== null ? Reflect.get(error, 'code') : undefined;
    if (code !== 'ENOENT') {
      logWarn(`Could not read ${options.label || filePath}:`, errorMessage(error));
    }
    return fallback;
  }
}

export function safeJsonStringify(value: unknown, fallback = '{}'): string | undefined {
  try {
    return JSON.stringify(value);
  } catch (error) {
    logWarn('JSON stringify failed:', errorMessage(error));
    return fallback;
  }
}
