// auditd rules visualiser and reorder optimiser.

export interface AuditRule {
  readonly raw: string;
  readonly deleteRule: boolean;
  readonly watchPath: string | null;
  readonly syscall: string | null;
  readonly type: 'watch' | 'syscall' | 'other';
  readonly position?: number;
}

export interface RankedAuditRule extends AuditRule {
  readonly index: number;
  readonly position: number;
  readonly hits: number;
  readonly efficiency: number;
}

export function parseAuditRules(text: unknown): AuditRule[] {
  const rules: AuditRule[] = [];
  for (const line of String(text ?? '').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const deleteRule = /^-D/.test(trimmed);
    const watch = /^-w\s+(\S+)/.exec(trimmed);
    const syscall = /^-a\s+always,exit\s+-F\s+arch=\S+\s+-S\s+(\S+)/.exec(trimmed);
    rules.push({
      raw: trimmed,
      deleteRule,
      watchPath: watch?.[1] ?? null,
      syscall: syscall?.[1] ?? null,
      type: watch ? 'watch' : syscall ? 'syscall' : 'other',
    });
  }
  return rules;
}

export function parseAureportExecutables(text: unknown) {
  const rows: Array<{ executable: string; count: number }> = [];
  for (const line of String(text ?? '').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || /executable|file|----/i.test(trimmed)) continue;
    const m = /^(\S+)\s+(\d+)\s*$/.exec(trimmed);
    if (!m) continue;
    rows.push({ executable: m[1], count: Number.parseInt(m[2], 10) });
  }
  return rows.sort((a, b) => b.count - a.count).slice(0, 20);
}

export function parseAureportSummary(text: unknown): Record<string, number> {
  const events: Record<string, number> = {};
  for (const line of String(text ?? '').split('\n')) {
    const m = /^\s*(\S+)\s+(\d+)\s*$/.exec(line.trim());
    if (!m) continue;
    events[m[1]] = Number.parseInt(m[2], 10);
  }
  return events;
}

export function rankRulesByFrequency(
  rules: readonly AuditRule[] = [],
  eventCounts: Readonly<Record<string, number>> = {},
): RankedAuditRule[] {
  return rules.map((rule, index) => {
    let hits = 0;
    if (rule.syscall && eventCounts[rule.syscall]) hits = eventCounts[rule.syscall];
    if (rule.watchPath) hits = Math.max(hits, eventCounts.cwd ?? 0, eventCounts.path ?? 0);
    return { ...rule, index, position: rule.position ?? index, hits, efficiency: hits / ((rule.position ?? index) + 1) };
  }).sort((a, b) => b.hits - a.hits);
}

export function suggestRuleReorder(ranked: readonly RankedAuditRule[] = []) {
  const suggestions: Array<{ rule: string; reason: string; hits: number }> = [];
  const highFreq = ranked.filter(r => r.hits > 100);
  const misplaced = highFreq.filter(r => r.position > highFreq.length);
  for (const rule of misplaced.slice(0, 5)) {
    suggestions.push({
      rule: rule.raw,
      reason: `High-frequency rule at position ${rule.position + 1} — move toward top of ruleset`,
      hits: rule.hits,
    });
  }
  const cwdHeavy = ranked.find(r => /cwd|path/i.test(r.raw) && r.hits > 500);
  if (cwdHeavy) {
    suggestions.push({
      rule: cwdHeavy.raw,
      reason: 'CWD/PATH records are expensive — consider excluding noisy directories',
      hits: cwdHeavy.hits,
    });
  }
  return suggestions;
}

export function estimateAuditOverhead(eventsPerSec: number, cpuPercent: number | null) {
  let level = 'ok';
  if (eventsPerSec > 500 || (typeof cpuPercent === 'number' && Number.isFinite(cpuPercent) && cpuPercent > 3)) level = 'warning';
  if (eventsPerSec > 2000 || (typeof cpuPercent === 'number' && Number.isFinite(cpuPercent) && cpuPercent > 8)) level = 'critical';
  return { level, eventsPerSec, cpuPercent };
}
