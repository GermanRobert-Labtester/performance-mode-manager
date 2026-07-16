// Optimization verdict engine — improved, neutral, unstable, hotter, less efficient, inconclusive.

import { scoreConfidence } from './statistics.js';

export const VERDICTS = Object.freeze([
  'improved',
  'neutral',
  'unstable',
  'hotter',
  'less_efficient',
  'inconclusive',
]);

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
} = {}) {
  if (unstable || confidence?.unstable) {
    return {
      verdict: 'unstable',
      message: 'Results vary too much between runs to trust a single comparison.',
      performanceDeltaPct,
      confidence,
    };
  }

  const distinguishable = confidence?.ci?.distinguishable ?? false;
  const perf = performanceDeltaPct;
  const hotter = Number.isFinite(thermalDeltaC) && thermalDeltaC > thermalThresholdC;
  const cooler = Number.isFinite(thermalDeltaC) && thermalDeltaC < -thermalThresholdC;
  const morePower = Number.isFinite(powerDeltaW) && powerDeltaW > powerThresholdW;
  const lessPower = Number.isFinite(powerDeltaW) && powerDeltaW < -powerThresholdW;

  if (perf == null && thermalDeltaC == null && powerDeltaW == null) {
    return {
      verdict: 'inconclusive',
      message: 'Not enough metrics to judge this optimisation.',
      confidence,
    };
  }

  if (hotter && (perf == null || perf < improveThresholdPct)) {
    return {
      verdict: 'hotter',
      message: `Thermals rose by ${thermalDeltaC.toFixed(1)}°C without clear performance gain.`,
      performanceDeltaPct: perf,
      thermalDeltaC,
      powerDeltaW,
      confidence,
    };
  }

  if (!distinguishable && perf != null && Math.abs(perf) < improveThresholdPct) {
    return {
      verdict: 'neutral',
      message: confidence?.message ?? 'Change within statistical noise band.',
      performanceDeltaPct: perf,
      confidence,
      thermalDeltaC,
      powerDeltaW,
    };
  }

  if (perf != null && perf <= -regressThresholdPct) {
    if (hotter || morePower) {
      return {
        verdict: 'less_efficient',
        message: 'Performance regressed with higher thermals or power draw.',
        performanceDeltaPct: perf,
        thermalDeltaC,
        powerDeltaW,
        confidence,
      };
    }
    return {
      verdict: 'less_efficient',
      message: `Throughput regressed by ${Math.abs(perf).toFixed(1)}%.`,
      performanceDeltaPct: perf,
      confidence,
    };
  }

  if (perf != null && perf >= improveThresholdPct && distinguishable) {
    if (hotter && morePower) {
      return {
        verdict: 'improved',
        message: `Throughput improved ${perf.toFixed(1)}% but runs hotter and draws more power.`,
        performanceDeltaPct: perf,
        thermalDeltaC,
        powerDeltaW,
        confidence,
        tradeoff: true,
      };
    }
    if (lessPower || cooler) {
      return {
        verdict: 'improved',
        message: `Throughput improved ${perf.toFixed(1)}% with equal or better efficiency.`,
        performanceDeltaPct: perf,
        thermalDeltaC,
        powerDeltaW,
        confidence,
      };
    }
    return {
      verdict: 'improved',
      message: `Throughput improved ${perf.toFixed(1)}%.`,
      performanceDeltaPct: perf,
      thermalDeltaC,
      powerDeltaW,
      confidence,
    };
  }

  if (!distinguishable) {
    return {
      verdict: 'inconclusive',
      message: confidence?.message ?? 'Unable to distinguish change from variance.',
      performanceDeltaPct: perf,
      confidence,
      thermalDeltaC,
      powerDeltaW,
    };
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

export function compareBenchmarkSessions(beforeRun, afterRun, {
  beforeSamples = [],
  afterSamples = [],
  beforeThermalC = null,
  afterThermalC = null,
  beforePowerW = null,
  afterPowerW = null,
} = {}) {
  const beforeScore = beforeRun?.compositeScore ?? beforeRun?.score ?? beforeRun?.opsPerSec ?? null;
  const afterScore = afterRun?.compositeScore ?? afterRun?.score ?? afterRun?.opsPerSec ?? null;
  const perfDeltaPct = (Number.isFinite(beforeScore) && Number.isFinite(afterScore) && beforeScore > 0)
    ? ((afterScore - beforeScore) / beforeScore) * 100
    : null;

  const bSamples = beforeSamples.length
    ? beforeSamples
    : (Number.isFinite(beforeScore) ? [beforeScore] : []);
  const aSamples = afterSamples.length
    ? afterSamples
    : (Number.isFinite(afterScore) ? [afterScore] : []);
  const confidence = scoreConfidence(bSamples, aSamples);

  const thermalDeltaC = (Number.isFinite(beforeThermalC) && Number.isFinite(afterThermalC))
    ? afterThermalC - beforeThermalC
    : null;
  const powerDeltaW = (Number.isFinite(beforePowerW) && Number.isFinite(afterPowerW))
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