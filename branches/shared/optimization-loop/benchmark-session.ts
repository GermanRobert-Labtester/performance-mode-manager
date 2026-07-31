// Benchmark sessions — compare performance before and after a profile or fix.

import { compareBenchmarkRuns } from '../reporting/benchmark-service.js';
import {
  compareBenchmarkSessions,
  type BenchmarkScore,
  type ConfidenceLike,
  type OptimizationVerdict,
} from '../benchmarking/verdict-engine.js';

export interface BenchmarkComparison {
  readonly verdict: OptimizationVerdict;
  readonly message: string;
  readonly confidence: ConfidenceLike | null;
  readonly performanceDeltaPct?: number | null;
  readonly thermalDeltaC?: number | null;
  readonly powerDeltaW?: number | null;
  readonly deltaPct: number | null;
  readonly deltaOps?: number;
  readonly improved: boolean;
  readonly regressed: boolean;
}

export interface BenchmarkSession {
  readonly id: string;
  readonly label: string;
  readonly startedAt: number;
  readonly baseline: BenchmarkScore | null;
  readonly before: BenchmarkScore | null;
  readonly after: BenchmarkScore | null;
  readonly status: 'open' | 'closed';
  readonly endedAt?: number;
  readonly comparison?: BenchmarkComparison;
  readonly verdict?: ReturnType<typeof compareBenchmarkSessions>;
}

export interface BenchmarkSessionOptions {
  readonly label?: string;
  readonly baseline?: BenchmarkScore | null;
}

export function createBenchmarkSession({ label = 'session', baseline = null }: BenchmarkSessionOptions = {}): BenchmarkSession {
  const id = `bench-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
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

export function closeBenchmarkSession(
  session: BenchmarkSession,
  afterRun: BenchmarkScore,
  thermal?: {
    readonly beforeThermalC?: number | null;
    readonly afterThermalC?: number | null;
    readonly beforePowerW?: number | null;
    readonly afterPowerW?: number | null;
  },
): {
  readonly ok: true;
  readonly session: BenchmarkSession;
  readonly comparison: BenchmarkComparison;
  readonly verdict: ReturnType<typeof compareBenchmarkSessions>;
  readonly improved: boolean;
  readonly deltaPct: number | null;
};
export function closeBenchmarkSession(
  session: null | undefined,
  afterRun: BenchmarkScore,
  thermal?: {
    readonly beforeThermalC?: number | null;
    readonly afterThermalC?: number | null;
    readonly beforePowerW?: number | null;
    readonly afterPowerW?: number | null;
  },
): { readonly ok: false; readonly error: string };
export function closeBenchmarkSession(
  session: BenchmarkSession | null | undefined,
  afterRun: BenchmarkScore,
  {
    beforeThermalC = null,
    afterThermalC = null,
    beforePowerW = null,
    afterPowerW = null,
  }: {
    readonly beforeThermalC?: number | null;
    readonly afterThermalC?: number | null;
    readonly beforePowerW?: number | null;
    readonly afterPowerW?: number | null;
  } = {},
) {
  if (!session) return { ok: false, error: 'Missing session' };
  const legacy: { deltaOps: number; deltaPct: number | null; improved: boolean } | null = compareBenchmarkRuns(
    { opsPerSec: session.before?.opsPerSec ?? session.before?.score ?? session.before?.compositeScore },
    { opsPerSec: afterRun?.opsPerSec ?? afterRun?.score ?? afterRun?.compositeScore },
  );
  const verdict = compareBenchmarkSessions(session.before, afterRun, {
    beforeThermalC,
    afterThermalC,
    beforePowerW,
    afterPowerW,
  });
  const comparison: BenchmarkComparison = {
    ...legacy,
    verdict: verdict.verdict,
    message: verdict.message,
    confidence: verdict.confidence ?? null,
    performanceDeltaPct: verdict.performanceDeltaPct,
    thermalDeltaC: verdict.thermalDeltaC,
    powerDeltaW: verdict.powerDeltaW,
    deltaPct: verdict.performanceDeltaPct ?? legacy?.deltaPct ?? null,
    improved: verdict.verdict === 'improved',
    regressed: verdict.verdict === 'less_efficient',
  };
  const closedSession: BenchmarkSession = {
    ...session,
    after: afterRun,
    endedAt: Date.now(),
    status: 'closed',
    comparison,
    verdict,
  };
  return {
    ok: true,
    session: closedSession,
    comparison,
    verdict,
    improved: comparison.improved,
    deltaPct: comparison.deltaPct,
  };
}

export interface BenchmarkInterpretation {
  readonly verdict: OptimizationVerdict | 'incomplete' | 'unavailable' | 'regressed';
  readonly message: string;
  readonly deltaPct?: number | null;
  readonly confidence?: ConfidenceLike | null;
  readonly performanceDeltaPct?: number | null;
  readonly thermalDeltaC?: number | null;
  readonly powerDeltaW?: number | null;
}

export function interpretBenchmarkSession(session: BenchmarkSession | null | undefined): BenchmarkInterpretation {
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
