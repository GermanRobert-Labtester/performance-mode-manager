import { INTELLIGENCE_FIX_TYPES } from './intelligence.js';

const LOOP_PHASES = new Set(['measure', 'recommend', 'preview', 'apply', 'verify', 'rollback', 'full']);

export function asOptimizationPhase(value) {
  const phase = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return LOOP_PHASES.has(phase) ? phase : null;
}

export function asOptimizationFix(value) {
  if (!value || typeof value !== 'object') return null;
  const type = typeof value.type === 'string' ? value.type.trim() : '';
  if (!INTELLIGENCE_FIX_TYPES.has(type) && !['applyProfile', 'applySetting', 'maskService', 'setEpp', 'setCgroupLimits'].includes(type)) {
    return null;
  }
  const params = value.params && typeof value.params === 'object' ? value.params : {};
  return { type, params };
}

export function asBisectWindow(value) {
  if (!value || typeof value !== 'object') return null;
  const goodAt = Number(value.goodAt);
  const badAt = Number(value.badAt);
  if (!Number.isFinite(goodAt) || !Number.isFinite(badAt) || goodAt >= badAt) return null;
  return { goodAt, badAt };
}

const BISECT_VERDICTS = new Set(['build', 'good', 'bad']);

export function asBisectVerdict(value) {
  const verdict = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return BISECT_VERDICTS.has(verdict) ? verdict : null;
}