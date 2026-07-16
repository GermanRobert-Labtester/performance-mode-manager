// Optimization history — what changed and when (action log projection).

export function formatHistoryEntry(entry) {
  if (!entry) return null;
  return {
    id: entry.id,
    timestamp: entry.timestamp,
    actionType: entry.actionType,
    target: entry.target,
    outcome: entry.outcome,
    verificationBadge: entry.verificationBadge ?? 'unverified',
    rollbackApplied: Boolean(entry.rollbackApplied),
    userConfirmed: entry.userConfirmed !== false,
    autoApplied: Boolean(entry.autoApplied),
    oldValue: entry.oldValue ?? null,
    newValue: entry.newValue ?? null,
    label: entry.metadata?.label ?? null,
  };
}

export function buildOptimizationTimeline(entries = [], { limit = 50 } = {}) {
  const rows = (entries ?? []).slice(0, limit).map(formatHistoryEntry).filter(Boolean);
  const byDay = {};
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

export function summarizeHistory(entries = []) {
  const timeline = buildOptimizationTimeline(entries);
  const outcomes = { success: 0, failure: 0, partial: 0, side_effect: 0 };
  for (const row of timeline.entries) {
    outcomes[row.outcome] = (outcomes[row.outcome] ?? 0) + 1;
  }
  return {
    ...timeline,
    outcomes,
    verifiedCount: timeline.entries.filter(r => r.verificationBadge === 'verified').length,
  };
}