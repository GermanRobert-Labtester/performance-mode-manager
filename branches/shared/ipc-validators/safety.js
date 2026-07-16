import { asProfileKey, asOptimizationFix } from '../ipc-validate.js';
import { TIME_LIMIT_MINUTES } from '../safety/time-limited-profiles.js';

export function asSafetyTransactionPayload(payload) {
  if (!payload || typeof payload !== 'object') return null;
  const fixes = Array.isArray(payload.fixes) ? payload.fixes : null;
  if (!fixes || fixes.length === 0 || fixes.length > 32) return null;
  const normalized = [];
  for (const fix of fixes) {
    const f = asOptimizationFix(fix);
    if (!f) return null;
    normalized.push(f);
  }
  const label = typeof payload.label === 'string' && payload.label.length <= 120
    ? payload.label
    : 'transaction';
  return { fixes: normalized, label };
}

export function asTransactionId(id) {
  return typeof id === 'string' && /^txn-\d+-[a-f0-9]+$/.test(id) ? id : null;
}

export function asTimedProfilePayload(payload) {
  if (!payload || typeof payload !== 'object') return null;
  const profileKey = asProfileKey(payload.profileKey);
  const minutes = Number(payload.minutes);
  if (!profileKey || !TIME_LIMIT_MINUTES.includes(minutes)) return null;
  return { profileKey, minutes };
}

export function asSafetyPreviewFix(fix) {
  return asOptimizationFix(fix);
}

export default {
  asSafetyTransactionPayload,
  asTransactionId,
  asTimedProfilePayload,
  asSafetyPreviewFix,
};