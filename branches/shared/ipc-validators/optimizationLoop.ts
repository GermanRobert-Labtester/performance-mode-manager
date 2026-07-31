import { INTELLIGENCE_FIX_TYPES } from './intelligence.js';
import { isJsonObject, type JsonObject } from '../safe-json.js';

export interface OptimizationFix {
  type: string;
  params: JsonObject;
}

const LOOP_PHASES = [
  'measure',
  'recommend',
  'preview',
  'apply',
  'verify',
  'rollback',
  'full',
] as const;

export type OptimizationPhase = (typeof LOOP_PHASES)[number];
const LOOP_PHASE_SET: ReadonlySet<string> = new Set(LOOP_PHASES);

export function asOptimizationPhase(value: unknown): OptimizationPhase | null {
  const phase = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return LOOP_PHASE_SET.has(phase) ? phase as OptimizationPhase : null;
}

export function asOptimizationFix(value: unknown): OptimizationFix | null {
  if (!isJsonObject(value)) return null;
  const type = typeof value.type === 'string' ? value.type.trim() : '';
  if (
    !INTELLIGENCE_FIX_TYPES.has(type) &&
    !['applyProfile', 'applySetting', 'maskService', 'setEpp', 'setCgroupLimits'].includes(type)
  ) {
    return null;
  }
  const params = isJsonObject(value.params) ? value.params : {};
  return { type, params };
}

export function asBisectWindow(value: unknown): { goodAt: number; badAt: number } | null {
  if (!isJsonObject(value)) return null;
  const goodAt = Number(value.goodAt);
  const badAt = Number(value.badAt);
  if (!Number.isFinite(goodAt) || !Number.isFinite(badAt) || goodAt >= badAt) return null;
  return { goodAt, badAt };
}

const BISECT_VERDICTS = ['build', 'good', 'bad'] as const;
export type BisectVerdict = (typeof BISECT_VERDICTS)[number];
const BISECT_VERDICT_SET: ReadonlySet<string> = new Set(BISECT_VERDICTS);

export function asBisectVerdict(value: unknown): BisectVerdict | null {
  const verdict = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return BISECT_VERDICT_SET.has(verdict) ? verdict as BisectVerdict : null;
}
