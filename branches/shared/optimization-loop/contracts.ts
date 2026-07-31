// Shared contracts for the optimization loop's measure/recommend/apply boundary.

import type { JsonObject, JsonValue } from '../safe-json.js';

export interface OptimizationFix {
  readonly type: string;
  readonly params?: Readonly<Record<string, unknown>>;
  readonly label?: string;
}

export interface LoopProcess {
  readonly pid?: number;
  readonly name?: string;
  readonly comm?: string;
}

export interface LoopStats {
  readonly cpu?: number | { readonly idlePct?: number | null; readonly tempC?: number | null };
  readonly temp?: number | null;
  readonly battery?: { readonly percent?: number | null; readonly capacityWh?: number | null };
  readonly power?: number | {
    readonly dischargeW?: number | null;
    readonly drawW?: number | null;
    readonly onBattery?: boolean;
  };
  readonly thermal?: ThermalTelemetry;
  readonly fan?: { readonly rpm?: number | null };
}

export interface LoopFinding {
  readonly id?: string;
  readonly title?: string;
  readonly severity?: RecommendationSeverity | string;
  readonly confidence?: number | string;
  readonly suggestedFix?: unknown;
}

export interface HardwareProfile {
  readonly cpuVendor?: string | null;
  readonly gpuVendor?: string | null;
  readonly distroId?: string | null;
  readonly isLaptop?: boolean;
  readonly onBattery?: boolean;
  readonly ramGb?: number | null;
  readonly warnings?: readonly string[];
}

export type WorkloadKind =
  | 'gaming'
  | 'compiling'
  | 'rendering'
  | 'meeting'
  | 'browser'
  | 'idle'
  | 'general'
  | 'unknown';

export interface WorkloadAssessment {
  readonly primary: WorkloadKind;
  readonly confidence: number;
  readonly tallies: Readonly<Partial<Record<WorkloadKind, number>>>;
  readonly suggestedProfile: string;
  readonly capturedAt: number;
}

export type RecommendationSeverity = 'high' | 'medium' | 'low' | 'info';

export interface Recommendation {
  readonly id?: string;
  readonly title?: string;
  readonly severity?: RecommendationSeverity | string;
  readonly confidence?: number;
  readonly fix?: OptimizationFix | null;
  readonly suggestedFix?: OptimizationFix | null;
  readonly type?: string;
  readonly params?: Readonly<Record<string, unknown>>;
}

export interface BaselineMetrics {
  readonly bootTimeMs?: number | null;
  readonly cpuTempC?: number | null;
  readonly powerW?: number | null;
  readonly chargePct?: number | null;
  readonly drainW?: number | null;
}

export interface PreActionSnapshotLike {
  readonly values?: Readonly<Record<string, JsonValue>>;
  readonly deferred?: boolean;
}

export interface ThermalTelemetry {
  readonly platform?: string;
  readonly sustainedW?: number | null;
  readonly pl1W?: number | null;
  readonly stapmW?: number | null;
  readonly burstW?: number | null;
  readonly pl2W?: number | null;
  readonly fastW?: number | null;
  readonly tauSec?: number | null;
  readonly slowWindowSec?: number | null;
  readonly onBattery?: boolean;
}

export type CatalogInput = string | JsonObject | null | undefined;
