// Benchmark sessions — compare performance before and after a profile or fix.

import { compareBenchmarkRuns } from '../reporting/benchmark-service.js';
import { compareBenchmarkSessions } from '../benchmarking/verdict-engine.js';

export function createBenchmarkSession({ label = 'session', baseline = null } = {}) {
  const id = `bench-${Date.now()}`;
  return {
    id,
    label,
    startedAt: Date.now(),
    baseline,
    before: baseline,
    after: null,
    status: 'open',
  };
}

export function closeBenchmarkSession(session, afterRun, { beforeThermalC = null, afterThermalC = null, beforePowerW = null, afterPowerW = null } = {}) {
  if (!session) return { ok: false, error: 'Missing session' };
  const legacy = compareBenchmarkRuns(
    { opsPerSec: session.before?.opsPerSec ?? session.before?.score ?? session.before?.compositeScore },
    { opsPerSec: afterRun?.opsPerSec ?? afterRun?.score ?? afterRun?.compositeScore },
  );
  const verdict = compareBenchmarkSessions(session.before, afterRun, {
    beforeThermalC,
    afterThermalC,
    beforePowerW,
    afterPowerW,
  });
  const comparison = {
    ...legacy,
    verdict: verdict.verdict,
    message: verdict.message,
    confidence: verdict.confidence,
    performanceDeltaPct: verdict.performanceDeltaPct,
    thermalDeltaC: verdict.thermalDeltaC,
    powerDeltaW: verdict.powerDeltaW,
    deltaPct: verdict.performanceDeltaPct ?? legacy?.deltaPct ?? null,
    improved: verdict.verdict === 'improved',
    regressed: verdict.verdict === 'less_efficient',
  };
  return {
    ok: true,
    session: {
      ...session,
      after: afterRun,
      endedAt: Date.now(),
      status: 'closed',
      comparison,
      verdict,
    },
    comparison,
    verdict,
    improved: comparison.improved,
    deltaPct: comparison.deltaPct,
  };
}

export function interpretBenchmarkSession(session) {
  if (!session?.after || !session?.before) {
    return { verdict: 'incomplete', message: 'Run a before and after benchmark to compare.' };
  }
  const v = session.verdict ?? (
    session.comparison?.verdict
      ? {
        verdict: session.comparison.verdict,
        message: session.comparison.message,
        confidence: session.comparison.confidence,
        performanceDeltaPct: session.comparison.performanceDeltaPct,
        thermalDeltaC: session.comparison.thermalDeltaC,
        powerDeltaW: session.comparison.powerDeltaW,
      }
      : compareBenchmarkSessions(session.before, session.after)
  );
  if (!v?.verdict) {
    return { verdict: 'unavailable', message: 'Benchmark did not produce comparable scores.' };
  }
  const deltaPct = v.performanceDeltaPct ?? session.comparison?.deltaPct ?? null;
  if (v.verdict === 'less_efficient') {
    return { ...v, verdict: 'regressed', message: v.message, deltaPct };
  }
  return { ...v, verdict: v.verdict, message: v.message, deltaPct, confidence: v.confidence };
}