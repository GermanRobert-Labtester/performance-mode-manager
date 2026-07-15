// Input validation for Electron IPC handlers. Renderer input is untrusted even
// when the UI is ours — every privileged invoke must be schema-checked here.

import { PROFILES, SAFE_SERVICES } from './tuning/core-profiles.js';
import { sanitizeErrorMessage } from './safe-path.js';

const SAFE_SERVICE_NAMES = new Set(Object.keys(SAFE_SERVICES));
const PROFILE_KEYS = new Set([...Object.keys(PROFILES), 'custom', null]);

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

export function asFindingId(value) {
  if (typeof value !== 'string' || value.length === 0 || value.length > 128) return null;
  if (!/^[a-z0-9][a-z0-9:_-]*$/i.test(value)) return null;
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

export function ipcError(error) {
  return { success: false, error: sanitizeErrorMessage(error), warnings: [] };
}

export async function safeIpc(handler) {
  try {
    return await handler();
  } catch (error) {
    console.warn('IPC handler failed:', sanitizeErrorMessage(error));
    return ipcError(error);
  }
}

export { PROFILE_KEYS, SAFE_SERVICE_NAMES };
