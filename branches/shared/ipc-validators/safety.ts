import { asProfileKey, asOptimizationFix } from '../ipc-validate.js';
import { TIME_LIMIT_MINUTES } from '../safety/time-limited-profiles.js';
import type { TimeLimitMinutes } from '../safety/time-limited-profiles.js';
import { isJsonObject } from '../safe-json.js';

export function asSafetyTransactionPayload(payload: unknown): Record<string, unknown> | null {
  if (!isJsonObject(payload)) return null;
  const fixes = Array.isArray(payload.fixes) ? payload.fixes : null;
  if (!fixes || fixes.length === 0 || fixes.length > 32) return null;
  const normalized = [];
  for (const fix of fixes) {
    const f = asOptimizationFix(fix);
    if (!f) return null;
    normalized.push(f);
  }
  const label =
    typeof payload.label === 'string' && payload.label.length <= 120
      ? payload.label
      : 'transaction';
  return { fixes: normalized, label };
}

export function asTransactionId(id: unknown): string | null {
  return typeof id === 'string' && /^txn-\d+-[a-f0-9]+$/.test(id) ? id : null;
}

export function asTimedProfilePayload(
  payload: unknown,
): { profileKey: string; minutes: TimeLimitMinutes } | null {
  if (!isJsonObject(payload)) return null;
  const profileKey = asProfileKey(payload.profileKey);
  const minutes = Number(payload.minutes);
  const safeMinutes = TIME_LIMIT_MINUTES.find(candidate => candidate === minutes);
  if (!profileKey || safeMinutes === undefined) return null;
  return { profileKey, minutes: safeMinutes };
}

export function asSafetyPreviewFix(fix: unknown) {
  return asOptimizationFix(fix);
}

export default {
  asSafetyTransactionPayload,
  asTransactionId,
  asTimedProfilePayload,
  asSafetyPreviewFix,
};
