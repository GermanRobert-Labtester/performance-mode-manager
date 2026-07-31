// Safe localStorage helpers. Storage can throw (quota, private mode, disabled
// APIs) or return unusable values — callers should never assume it works.

import { warn as logWarn } from './log.js';

const OPTIONAL_KEYS = [
  'notificationHistory',
  'tooltipSmartPositioning',
  'tooltipOverlayMode'
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isQuotaError(error: unknown): boolean {
  if (!isRecord(error)) return false;
  return error.name === 'QuotaExceededError'
    || error.code === 22
    || error.code === 1014
    || /quota/i.test(typeof error.message === 'string' ? error.message : '');
}

export function storageGet(key: string): string | null;
export function storageGet<T>(key: string, fallback: T): string | T;
export function storageGet<T>(key: string, fallback: T | null = null): string | T | null {
  try {
    const value = globalThis.localStorage?.getItem(key);
    return value == null ? fallback : value;
  } catch (error) {
    logWarn(`localStorage get failed for "${key}":`, error);
    return fallback;
  }
}

function trySet(key: string, value: string): void {
  globalThis.localStorage?.setItem(key, value);
}

function reclaimOptionalStorage(preferredKey: string): boolean {
  try {
    const storage = globalThis.localStorage;
    if (!storage) return false;
    let reclaimed = false;
    // Prefer dropping the key we are about to rewrite, then other optional bulk.
    for (const key of [preferredKey, ...OPTIONAL_KEYS]) {
      if (key == null) continue;
      if (storage.getItem(key) != null) {
        storage.removeItem(key);
        reclaimed = true;
      }
    }
    return reclaimed;
  } catch {
    return false;
  }
}

export function storageSet(key: string, value: string): boolean {
  try {
    trySet(key, value);
    return true;
  } catch (error) {
    if (isQuotaError(error) && reclaimOptionalStorage(key)) {
      try {
        trySet(key, value);
        return true;
      } catch (retryError) {
        logWarn(`localStorage set failed for "${key}" after reclaim:`, retryError);
        return false;
      }
    }
    logWarn(`localStorage set failed for "${key}":`, error);
    return false;
  }
}

export function storageParse(key: string, fallback: unknown): unknown {
  try {
    const raw = globalThis.localStorage?.getItem(key);
    if (raw == null || raw === '') return fallback;
    const parsed: unknown = JSON.parse(raw);
    return parsed == null ? fallback : parsed;
  } catch (error) {
    logWarn(`localStorage parse failed for "${key}":`, error);
    return fallback;
  }
}

export function storageSetJson(key: string, value: unknown): boolean {
  try {
    let payload: string | undefined;
    try {
      payload = JSON.stringify(value);
    } catch (error) {
      logWarn(`localStorage JSON serialize failed for "${key}":`, error);
      return false;
    }
    if (typeof payload !== 'string') {
      logWarn(`localStorage JSON serialize produced no value for "${key}"`);
      return false;
    }
    return storageSet(key, payload);
  } catch (error) {
    logWarn(`localStorage JSON set failed for "${key}":`, error);
    return false;
  }
}
