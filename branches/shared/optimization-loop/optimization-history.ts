// Optimization history — what changed and when (action log projection).

import type { JsonValue } from '../safe-json.js';

export interface OptimizationHistoryInput {
  readonly id?: string;
  readonly timestamp?: number;
  readonly actionType?: string;
  readonly target?: JsonValue;
  readonly outcome?: string;
  readonly verificationBadge?: string;
  readonly rollbackApplied?: boolean;
  readonly userConfirmed?: boolean;
  readonly autoApplied?: boolean;
  readonly oldValue?: JsonValue;
  readonly newValue?: JsonValue;
  readonly metadata?: Readonly<Record<string, JsonValue>>;
}

export interface OptimizationHistoryEntry {
  readonly id: string | undefined;
  readonly timestamp: number;
  readonly actionType: string | undefined;
  readonly target: JsonValue | undefined;
  readonly outcome: string;
  readonly verificationBadge: string;
  readonly rollbackApplied: boolean;
  readonly userConfirmed: boolean;
  readonly autoApplied: boolean;
  readonly oldValue: JsonValue | null;
  readonly newValue: JsonValue | null;
  readonly label: JsonValue | null;
}

export function formatHistoryEntry(entry: OptimizationHistoryInput | null | undefined): OptimizationHistoryEntry | null {
  if (!entry) return null;
  return {
    id: entry.id,
    timestamp: entry.timestamp ?? 0,
    actionType: entry.actionType,
    target: entry.target,
    outcome: entry.outcome ?? 'unknown',
    verificationBadge: entry.verificationBadge ?? 'unverified',
    rollbackApplied: Boolean(entry.rollbackApplied),
    userConfirmed: entry.userConfirmed !== false,
    autoApplied: Boolean(entry.autoApplied),
    oldValue: entry.oldValue ?? null,
    newValue: entry.newValue ?? null,
    label: entry.metadata?.label ?? null,
  };
}

export function buildOptimizationTimeline(
  entries: readonly OptimizationHistoryInput[] = [],
  { limit = 50 }: { readonly limit?: number } = {},
) {
  const rows = entries.slice(0, limit).map(formatHistoryEntry)
    .filter((row): row is OptimizationHistoryEntry => row !== null);
  const byDay: Record<string, OptimizationHistoryEntry[]> = {};
  for (const row of rows) {
    const day = new Date(row.timestamp).toISOString().slice(0, 10);
    byDay[day] = byDay[day] ?? [];
    byDay[day].push(row);
  }
  return {
    total: rows.length,
    entries: rows,
    byDay,
    lastChange: rows[0] ?? null,
    reversibleCount: rows.filter(r => r.outcome === 'success' && !r.rollbackApplied).length,
  };
}

export function summarizeHistory(entries: readonly OptimizationHistoryInput[] = []) {
  const timeline = buildOptimizationTimeline(entries);
  const outcomes: Record<string, number> = { success: 0, failure: 0, partial: 0, side_effect: 0 };
  for (const row of timeline.entries) {
    outcomes[row.outcome] = (outcomes[row.outcome] ?? 0) + 1;
  }
  return {
    ...timeline,
    outcomes,
    verifiedCount: timeline.entries.filter(r => r.verificationBadge === 'verified').length,
  };
}
