// Shared types for app optimization (kept free of service logic).

export interface ProcessInfo {
  readonly pid: number;
  readonly executable: string;
  readonly affinity: string | null;
  readonly oomScoreAdj: number | null;
  readonly maps: string;
}

export interface AppOptimizationProcessRow {
  readonly pid: number;
  readonly executable: string;
  readonly oomScore: number;
  readonly oomScoreAdj: number | null;
  readonly rssKb: number | null;
}

export interface AppOptimizationSnapshot {
  readonly timestamp: number;
  readonly rules: import('./normalise-rule.js').AppOptimizationRule[];
  readonly allocatorAvailability: Record<string, boolean>;
  readonly activeMatches: string[];
  readonly oomProcesses: AppOptimizationProcessRow[];
  readonly watcherRunning: boolean;
  readonly notes: string[];
}

export type SaveAppOptimizationRuleResult =
  | { success: true; rule: import('./normalise-rule.js').AppOptimizationRule }
  | { success: false; error: string };

export type InstallSystemdDropInResult =
  | { success: true; target: string; content: string }
  | { success: false; error: string };
