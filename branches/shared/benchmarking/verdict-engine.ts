// Optimization verdict engine — improved, neutral, unstable, hotter, less efficient, inconclusive.

import { scoreConfidence } from './statistics.js';

export const VERDICTS = Object.freeze([
  'improved',
  'neutral',
  'unstable',
  'hotter',
  'less_efficient',
  'inconclusive',
] as const);

export type OptimizationVerdict = (typeof VERDICTS)[number];
export interface ConfidenceLike {
  readonly unstable?: boolean;
  readonly message?: string;
  readonly ci?: { readonly distinguishable?: boolean };
}

export interface OptimizationVerdictInput {
  readonly performanceDeltaPct?: number | null;
  readonly confidence?: ConfidenceLike | null;
  readonly thermalDeltaC?: number | null;
  readonly powerDeltaW?: number | null;
  readonly unstable?: boolean;
  readonly improveThresholdPct?: number;
  readonly regressThresholdPct?: number;
  readonly thermalThresholdC?: number;
  readonly powerThresholdW?: number;
}

export interface OptimizationVerdictResult {
  readonly verdict: OptimizationVerdict;
  readonly message: string;
  readonly performanceDeltaPct?: number | null;
  readonly confidence?: ConfidenceLike | null;
  readonly thermalDeltaC?: number | null;
  readonly powerDeltaW?: number | null;
  readonly tradeoff?: boolean;
}

/**
 * @param {object} input
 * @param {number|null} input.performanceDeltaPct - positive = faster/better throughput
 * @param {object|null} input.confidence - from scoreConfidence()
 * @param {number|null} input.thermalDeltaC - positive = hotter
 * @param {number|null} input.powerDeltaW - positive = more power draw
 * @param {boolean} input.unstable
 * @param {number} [input.improveThresholdPct=3]
 * @param {number} [input.regressThresholdPct=3]
 * @param {number} [input.thermalThresholdC=2]
 * @param {number} [input.powerThresholdW=2]
 */
function baseResult(
  verdict: OptimizationVerdict,
  message: string,
  extras: Partial<OptimizationVerdictResult> = {},
): OptimizationVerdictResult {
  return { verdict, message, ...extras };
}

function improvedVerdict(
  perf: number,
  { hotter, morePower, lessPower, cooler }: {
    hotter: boolean;
    morePower: boolean;
    lessPower: boolean;
    cooler: boolean;
  },
  extras: Partial<OptimizationVerdictResult>,
): OptimizationVerdictResult {
  if (hotter && morePower) {
    return baseResult(
      'improved',
      `Throughput improved ${perf.toFixed(1)}% but runs hotter and draws more power.`,
      { ...extras, tradeoff: true },
    );
  }
  if (lessPower || cooler) {
    return baseResult(
      'improved',
      `Throughput improved ${perf.toFixed(1)}% with equal or better efficiency.`,
      extras,
    );
  }
  return baseResult('improved', `Throughput improved ${perf.toFixed(1)}%.`, extras);
}

function classifyPerfVerdict(
  perf: number | null,
  {
    distinguishable,
    improveThresholdPct,
    regressThresholdPct,
    hotter,
    morePower,
    lessPower,
    cooler,
    shared,
    confidence,
  }: {
    distinguishable: boolean;
    improveThresholdPct: number;
    regressThresholdPct: number;
    hotter: boolean;
    morePower: boolean;
    lessPower: boolean;
    cooler: boolean;
    shared: Partial<OptimizationVerdictResult>;
    confidence: ConfidenceLike | null;
  },
): OptimizationVerdictResult | null {
  // Same distinguishability gate for gains and regressions — noisy samples
  // must not auto-rollback a good change (callers treat less_efficient as
  // actionable regression).
  if (!distinguishable && perf != null) {
    return baseResult(
      'neutral',
      confidence?.message ?? 'Change within statistical noise band.',
      shared,
    );
  }
  if (perf != null && perf <= -regressThresholdPct && distinguishable) {
    const message = hotter || morePower
      ? 'Performance regressed with higher thermals or power draw.'
      : `Throughput regressed by ${Math.abs(perf).toFixed(1)}%.`;
    return baseResult('less_efficient', message, shared);
  }
  if (perf != null && perf >= improveThresholdPct && distinguishable) {
    return improvedVerdict(perf, { hotter, morePower, lessPower, cooler }, shared);
  }
  return null;
}

export function computeOptimizationVerdict({
  performanceDeltaPct = null,
  confidence = null,
  thermalDeltaC = null,
  powerDeltaW = null,
  unstable = false,
  improveThresholdPct = 3,
  regressThresholdPct = 3,
  thermalThresholdC = 2,
  powerThresholdW = 2,
}: OptimizationVerdictInput = {}): OptimizationVerdictResult {
  if (unstable || confidence?.unstable) {
    return baseResult(
      'unstable',
      'Results vary too much between runs to trust a single comparison.',
      { performanceDeltaPct, confidence },
    );
  }

  const distinguishable = confidence?.ci?.distinguishable ?? false;
  const perf = performanceDeltaPct;
  const hotter = thermalDeltaC !== null && Number.isFinite(thermalDeltaC) && thermalDeltaC > thermalThresholdC;
  const cooler = thermalDeltaC !== null && Number.isFinite(thermalDeltaC) && thermalDeltaC < -thermalThresholdC;
  const morePower = powerDeltaW !== null && Number.isFinite(powerDeltaW) && powerDeltaW > powerThresholdW;
  const lessPower = powerDeltaW !== null && Number.isFinite(powerDeltaW) && powerDeltaW < -powerThresholdW;
  const shared = { performanceDeltaPct: perf, thermalDeltaC, powerDeltaW, confidence };

  let result: OptimizationVerdictResult | null = null;
  if (perf == null && thermalDeltaC == null && powerDeltaW == null) {
    result = baseResult('inconclusive', 'Not enough metrics to judge this optimisation.', { confidence });
  } else if (hotter && (perf == null || perf < improveThresholdPct)) {
    result = baseResult(
      'hotter',
      `Thermals rose by ${thermalDeltaC!.toFixed(1)}°C without clear performance gain.`,
      shared,
    );
  } else {
    result = classifyPerfVerdict(perf, {
      distinguishable,
      improveThresholdPct,
      regressThresholdPct,
      hotter,
      morePower,
      lessPower,
      cooler,
      shared,
      confidence,
    });
  }
  if (result) return result;

  if (!distinguishable) {
    return baseResult(
      'inconclusive',
      confidence?.message ?? 'Unable to distinguish change from variance.',
      shared,
    );
  }

  return {
    verdict: 'neutral',
    message: 'No meaningful change detected.',
    performanceDeltaPct: perf,
    thermalDeltaC,
    powerDeltaW,
    confidence,
  };
}

export interface BenchmarkScore {
  readonly compositeScore?: number | null;
  readonly score?: number | null;
  readonly opsPerSec?: number | null;
}

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export function compareBenchmarkSessions(beforeRun: BenchmarkScore | null | undefined, afterRun: BenchmarkScore | null | undefined, {
  beforeSamples = [],
  afterSamples = [],
  beforeThermalC = null,
  afterThermalC = null,
  beforePowerW = null,
  afterPowerW = null,
}: {
  readonly beforeSamples?: readonly number[];
  readonly afterSamples?: readonly number[];
  readonly beforeThermalC?: number | null;
  readonly afterThermalC?: number | null;
  readonly beforePowerW?: number | null;
  readonly afterPowerW?: number | null;
} = {}) {
  const beforeScore = beforeRun?.compositeScore ?? beforeRun?.score ?? beforeRun?.opsPerSec ?? null;
  const afterScore = afterRun?.compositeScore ?? afterRun?.score ?? afterRun?.opsPerSec ?? null;
  const perfDeltaPct = (finite(beforeScore) && finite(afterScore) && beforeScore > 0)
    ? ((afterScore - beforeScore) / beforeScore) * 100
    : null;

  const bSamples = beforeSamples.length
    ? beforeSamples
    : (finite(beforeScore) ? [beforeScore] : []);
  const aSamples = afterSamples.length
    ? afterSamples
    : (finite(afterScore) ? [afterScore] : []);
  const confidence = scoreConfidence(bSamples, aSamples);

  const thermalDeltaC = (finite(beforeThermalC) && finite(afterThermalC))
    ? afterThermalC - beforeThermalC
    : null;
  const powerDeltaW = (finite(beforePowerW) && finite(afterPowerW))
    ? afterPowerW - beforePowerW
    : null;

  return computeOptimizationVerdict({
    performanceDeltaPct: perfDeltaPct,
    confidence,
    thermalDeltaC,
    powerDeltaW,
    unstable: confidence.unstable,
  });
}
