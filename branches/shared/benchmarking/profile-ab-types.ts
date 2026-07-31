import type { scoreConfidence } from './statistics.js';
import type { OptimizationVerdictResult } from './verdict-engine.js';

export interface AbScheduleStep { readonly profile: string; readonly round: number; readonly index: number }
export interface AbBenchmarkResult { readonly score?: number | null; readonly compositeScore?: number | null }

export interface AbRunRecord extends AbScheduleStep {
  readonly bench: AbBenchmarkResult | null;
  readonly score: number | null;
  readonly switchOk: boolean;
  readonly switchError?: string;
}

export interface AbComparisonResult {
  readonly ok: boolean;
  readonly error?: string;
  readonly profiles?: readonly string[];
  readonly runsPerProfile?: number;
  readonly schedule?: readonly AbScheduleStep[];
  readonly runs?: readonly AbRunRecord[];
  readonly profileStats?: ReadonlyArray<{
    readonly profile: string;
    readonly scores: number[];
    readonly mean: number | null;
    readonly count: number;
  }>;
  readonly winner?: string | null;
  readonly confidence?: ReturnType<typeof scoreConfidence> | null;
  readonly verdict?: OptimizationVerdictResult | { readonly verdict: string; readonly message: string };
  readonly switchFailures?: ReadonlyArray<{ readonly profile: string; readonly error: string }>;
  readonly partial?: boolean;
}
