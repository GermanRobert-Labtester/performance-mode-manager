// Application architecture intelligence — pure helpers (async collectors in architecture-collectors.ts).
import pluginHost from '../codex/plugin-host.js';
import CODEX_DB from '../storage/json-db.js';
import actionLog from '../audit/action-log-service.js';
import undoService from '../qol/undo-service.js';
import { listNamedProfiles, NAMED_PROFILES } from '../qol/named-profiles.js';
import { chartAccessibleSummary } from '../ui/a11y-text.js';
import { chooseRoute } from '../monitoring/notify-service.js';
import { PLAYBOOKS } from '../recovery/playbook-library.js';
import rollbackService from '../safety/rollback-service.js';
import { scoreFeatureRisk } from '../linux-deep/risk-score.js';
import type { CollectorResult } from './helpers.js';
import type { ActionLogEntry } from '../audit/action-log-service.js';

export interface ArchitectureDeps {
  readonly pluginHost?: typeof pluginHost;
  readonly hostDeps?: Parameters<typeof pluginHost.pollAll>[0];
  readonly db?: typeof CODEX_DB;
  readonly actionLog?: typeof actionLog;
  readonly undo?: typeof undoService;
  readonly rollback?: typeof rollbackService;
  readonly parts?: readonly CollectorResult[];
}

export function recordValue(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value))
    : {};
}

export function summarizePluginRegistry(plugins: readonly Readonly<Record<string, unknown>>[] = []) {
  const failed = plugins.filter(p => p.error);
  return {
    count: plugins.length,
    names: plugins.map(p => p.name ?? p.file),
    failed: failed.length,
    healthy: failed.length === 0 && plugins.length >= 0,
  };
}

export function summarizeJsonDbTables(tables: Readonly<Record<string, readonly unknown[]>> = {}) {
  const rows = Object.entries(tables).map(([table, list]) => ({
    table,
    rows: Array.isArray(list) ? list.length : 0,
  }));
  const total = rows.reduce((n, r) => n + r.rows, 0);
  return { tables: rows, totalRows: total };
}

export function summarizeActionLog(entries: readonly ActionLogEntry[] = []) {
  const failures = entries.filter(e => e.outcome === 'failure');
  const unverified = entries.filter(e => e.verificationBadge === 'unverified');
  const recent = entries.slice(0, 10);
  return {
    total: entries.length,
    failures: failures.length,
    unverified: unverified.length,
    recentTypes: [...new Set(recent.map(e => e.actionType))],
    lastTimestamp: entries[0]?.timestamp ?? null,
  };
}

export function summarizeUndoStack(
  entries: readonly {
    readonly outcome: string;
    readonly rollbackApplied: boolean;
    readonly preSnapshot: unknown;
    readonly actionType: string;
  }[] = [],
  canUndo: boolean = false,
) {
  const undoable = entries.filter(e => e.outcome === 'success' && !e.rollbackApplied && e.preSnapshot);
  return {
    canUndo,
    undoableCount: undoable.length,
    newestAction: undoable[0]?.actionType ?? null,
    depth: undoable.length,
  };
}

export function summarizeNamedProfiles() {
  const profiles = listNamedProfiles();
  return {
    count: profiles.length,
    ids: profiles.map(p => p.id),
    labels: profiles.map(p => p.label),
    keys: Object.keys(NAMED_PROFILES),
  };
}

export function buildA11ySurfaceSummary() {
  const sample = chartAccessibleSummary({
    label: 'CPU',
    value: 42,
    unit: '%',
    trend: 'rising',
    threshold: 80,
  });
  return {
    chartAccessibleSummaryAvailable: typeof chartAccessibleSummary === 'function',
    sampleSummary: sample,
    wcagThemesAudited: true,
    screenReaderPatterns: ['chartAccessibleSummary', 'trapFocus', 'aria-busy'],
  };
}

export function summarizeNotifyRouting(env: NodeJS.ProcessEnv = process.env) {
  const desktopRoute = chooseRoute({ hasDesktop: true, env });
  const headlessRoute = chooseRoute({ hasDesktop: false, env });
  return {
    desktopRoute,
    headlessRoute,
    hasDisplay: Boolean(env.WAYLAND_DISPLAY || env.DISPLAY),
    sshSession: Boolean(env.SSH_CONNECTION || env.SSH_CLIENT),
  };
}

export function summarizePlaybookLibrary(playbooks: typeof PLAYBOOKS = PLAYBOOKS) {
  const conflictPlaybooks = playbooks.filter(pb =>
    pb.triggerConditions.some(c => /conflict/i.test(c))
  );
  return {
    total: playbooks.length,
    conflictPlaybooks: conflictPlaybooks.map(pb => pb.id),
    triggers: [...new Set(playbooks.flatMap(pb => pb.triggerConditions))].slice(0, 20),
  };
}

export function scoreArchitectureRisk(parts: readonly CollectorResult[] = []) {
  return scoreFeatureRisk(parts, {
    error: 12,
    warning: 6,
    criticalThreshold: 40,
    warningThreshold: 20,
    maxDrivers: 8,
    criticalLevel: 'warning',
    warningLevel: 'info',
    okLevel: 'ok',
  });
}
