// Shared risk scoring over feature maps / collector parts.

export interface RiskScoreInput {
  readonly features?: Readonly<Record<string, { readonly status?: string; readonly narrative?: string }>>;
}

export interface RiskScoreResult {
  readonly score: number;
  readonly level: string;
  readonly drivers: string[];
}

export type RiskScoreWeights = {
  readonly error: number;
  readonly warning: number;
  readonly criticalThreshold: number;
  readonly warningThreshold: number;
  readonly infoThreshold?: number;
  readonly maxDrivers?: number;
  readonly criticalLevel?: string;
  readonly warningLevel?: string;
  readonly okLevel?: string;
  readonly infoAsLevel?: boolean;
};

const DEFAULT_WEIGHTS: Required<RiskScoreWeights> = {
  error: 15,
  warning: 8,
  criticalThreshold: 60,
  warningThreshold: 30,
  infoThreshold: 0,
  maxDrivers: 12,
  criticalLevel: 'critical',
  warningLevel: 'warning',
  okLevel: 'ok',
  infoAsLevel: false,
};

type Weights = Required<RiskScoreWeights>;

function featureDelta(
  feat: { readonly status?: string; readonly narrative?: string },
  w: Weights,
  drivers: string[],
): number {
  if (feat.status !== 'error' && feat.status !== 'warning') return 0;
  if (feat.narrative) drivers.push(feat.narrative);
  return feat.status === 'error' ? w.error : w.warning;
}

function accumulateParts(parts: readonly RiskScoreInput[], w: Weights): { score: number; drivers: string[] } {
  let score = 0;
  const drivers: string[] = [];
  for (const part of parts) {
    for (const feat of Object.values(part.features ?? {})) {
      score += featureDelta(feat, w, drivers);
    }
  }
  return { score, drivers };
}

function resolveLevel(capped: number, w: Weights): string {
  if (capped >= w.criticalThreshold) return w.criticalLevel;
  if (capped >= w.warningThreshold) return w.warningLevel;
  if (w.infoAsLevel && w.infoThreshold > 0 && capped >= w.infoThreshold) return 'info';
  return w.okLevel;
}

export function scoreFeatureRisk(
  parts: readonly RiskScoreInput[] = [],
  weights: Partial<RiskScoreWeights> = {},
): RiskScoreResult {
  const w = { ...DEFAULT_WEIGHTS, ...weights };
  const { score, drivers } = accumulateParts(parts, w);
  const capped = Math.min(100, score);
  return {
    score: capped,
    level: resolveLevel(capped, w),
    drivers: drivers.filter(Boolean).slice(0, w.maxDrivers),
  };
}
