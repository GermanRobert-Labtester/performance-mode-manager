import { PROFILES, SAFE_SERVICES } from '../tuning/core-profiles.js';
import { isJsonObject, type JsonObject } from '../safe-json.js';

export const PROFILE_KEYS = new Set([...Object.keys(PROFILES), 'custom', null]);

export const SAFE_SERVICE_NAMES = new Set(Object.keys(SAFE_SERVICES));

export function asServiceName(value: unknown): string | null {
  if (typeof value !== 'string' || value.length === 0 || value.length > 64) return null;
  if (!/^[a-zA-Z0-9@._-]+$/.test(value)) return null;
  if (!SAFE_SERVICE_NAMES.has(value)) return null;
  return value;
}

export function asPid(value: unknown): number | null {
  const pid = typeof value === 'number' ? value : Number(value);
  // Reject 0, 1 (init), and 2 (kthreadd) at the IPC boundary — not only by name.
  if (!Number.isSafeInteger(pid) || pid <= 2 || pid > 2 ** 22) return null;
  return pid;
}

export function asProfileKey(value: unknown): string | null {
  if (value == null || value === '') return null;
  if (typeof value !== 'string' || value.length > 64) return null;
  if (!/^[a-z0-9_-]+$/i.test(value)) return null;
  return value;
}

function hasPollutionKeys(obj: object): boolean {
  return Object.prototype.hasOwnProperty.call(obj, '__proto__')
    || Object.prototype.hasOwnProperty.call(obj, 'constructor')
    || Object.prototype.hasOwnProperty.call(obj, 'prototype');
}

export function asCustomProfile(value: unknown): JsonObject | null {
  if (!isJsonObject(value)) return null;
  // Custom profiles only carry a settings bag — reject prototype pollution keys
  // on both the outer object and nested settings (CRIT-08).
  if (hasPollutionKeys(value)) return null;
  const settings = value.settings;
  if (settings != null) {
    if (!isJsonObject(settings) || hasPollutionKeys(settings)) return null;
  }
  return value;
}
