/**
 * Shared outcome helpers — fail-closed success checks used by safety, undo,
 * automation, and privilege audit. Prefer these over `success !== false`.
 */

import { sanitizeErrorMessage } from './safe-error.js';

export function isExplicitSuccess(result: unknown): boolean {
  return typeof result === 'object'
    && result !== null
    && (result as { success?: unknown }).success === true;
}

export function isExplicitFailure(result: unknown): boolean {
  return typeof result === 'object'
    && result !== null
    && (result as { success?: unknown }).success === false;
}

/** True only when `success` is present and not an explicit failure. */
export function outcomeOk(result: unknown): boolean {
  return isExplicitSuccess(result);
}

/** Prefer shared sanitize so UI never gets raw home paths / tokens. */
export function errMessage(error: unknown, fallback = 'unknown error'): string {
  if (error == null) return fallback;
  const text = sanitizeErrorMessage(error);
  return text || fallback;
}
