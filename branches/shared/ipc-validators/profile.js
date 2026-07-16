import { PROFILES, SAFE_SERVICES } from '../tuning/core-profiles.js';

export const PROFILE_KEYS = new Set([...Object.keys(PROFILES), 'custom', null]);

export const SAFE_SERVICE_NAMES = new Set(Object.keys(SAFE_SERVICES));

export function asServiceName(value) {
  if (typeof value !== 'string' || value.length === 0 || value.length > 64) return null;
  if (!/^[a-zA-Z0-9@._-]+$/.test(value)) return null;
  if (!SAFE_SERVICE_NAMES.has(value)) return null;
  return value;
}

export function asPid(value) {
  const pid = typeof value === 'number' ? value : Number(value);
  if (!Number.isSafeInteger(pid) || pid <= 1 || pid > 2 ** 22) return null;
  return pid;
}

export function asProfileKey(value) {
  if (value == null || value === '') return null;
  if (typeof value !== 'string' || value.length > 64) return null;
  if (!/^[a-z0-9_-]+$/i.test(value)) return null;
  return value;
}

export function asCustomProfile(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  // Custom profiles only carry a settings bag — reject prototype pollution keys.
  if (Object.prototype.hasOwnProperty.call(value, '__proto__')
    || Object.prototype.hasOwnProperty.call(value, 'constructor')
    || Object.prototype.hasOwnProperty.call(value, 'prototype')) {
    return null;
  }
  const settings = value.settings;
  if (settings != null && (typeof settings !== 'object' || Array.isArray(settings))) {
    return null;
  }
  return value;
}

