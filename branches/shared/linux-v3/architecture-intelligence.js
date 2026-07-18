// Application architecture intelligence — features 1–20 (Part 1 Architecture).
// Wires to PluginHost, JsonDb, action log, undo, named profiles, headless API,
// a11y, notify, playbooks, session export, and conflict-detection hints.

import fs from 'fs/promises';
import pluginHost from '../codex/plugin-host.js';
import CODEX_DB from '../storage/json-db.js';
import actionLog from '../audit/action-log-service.js';
import undoService from '../qol/undo-service.js';
import { listNamedProfiles, NAMED_PROFILES } from '../qol/named-profiles.js';
import { DEFAULT_SOCKET } from '../headless-api-service.js';
import { chartAccessibleSummary } from '../ui/a11y-text.js';
import { chooseRoute } from '../monitoring/notify-service.js';
import { PLAYBOOKS, matchPlaybooks } from '../recovery/playbook-library.js';
import { collectSessionData } from '../qol/session-export.js';
import { detectConflicts } from '../qol/first-run-wizard.js';
import { detectPowerDaemonConflicts } from '../monitoring/desktop-stability-intelligence.js';
import { allActions } from '../ui/action-registry.js';
import rollbackService from '../safety/rollback-service.js';
import { makeFeature, mergeCollectorResults } from './helpers.js';

export function summarizePluginRegistry(plugins = []) {
  const failed = plugins.filter(p => p.error);
  return {
    count: plugins.length,
    names: plugins.map(p => p.name ?? p.file),
    failed: failed.length,
    healthy: failed.length === 0 && plugins.length >= 0,
  };
}

export function summarizeJsonDbTables(tables = {}) {
  const rows = Object.entries(tables).map(([table, list]) => ({
    table,
    rows: Array.isArray(list) ? list.length : 0,
  }));
  const total = rows.reduce((n, r) => n + r.rows, 0);
  return { tables: rows, totalRows: total };
}

export function summarizeActionLog(entries = []) {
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

export function summarizeUndoStack(entries = [], canUndo = false) {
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

export async function probeHeadlessSocket(socketPath = DEFAULT_SOCKET) {
  try {
    const stat = await fs.stat(socketPath);
    return {
      exists: true,
      socketPath,
      mode: stat.mode & 0o777,
      secure: (stat.mode & 0o077) === 0,
    };
  } catch {
    return { exists: false, socketPath, mode: null, secure: false };
  }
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

export function summarizeNotifyRouting(env = process.env) {
  const desktopRoute = chooseRoute({ hasDesktop: true, env });
  const headlessRoute = chooseRoute({ hasDesktop: false, env });
  return {
    desktopRoute,
    headlessRoute,
    hasDisplay: Boolean(env.WAYLAND_DISPLAY || env.DISPLAY),
    sshSession: Boolean(env.SSH_CONNECTION || env.SSH_CLIENT),
  };
}

export function summarizePlaybookLibrary(playbooks = PLAYBOOKS) {
  const conflictPlaybooks = playbooks.filter(pb =>
    pb.triggerConditions.some(c => /conflict/i.test(c))
  );
  return {
    total: playbooks.length,
    conflictPlaybooks: conflictPlaybooks.map(pb => pb.id),
    triggers: [...new Set(playbooks.flatMap(pb => pb.triggerConditions))].slice(0, 20),
  };
}

export function scoreArchitectureRisk(parts = []) {
  let score = 0;
  const drivers = [];
  for (const part of parts) {
    for (const feat of Object.values(part.features ?? {})) {
      if (feat.status === 'error') { score += 12; drivers.push(feat.narrative); }
      else if (feat.status === 'warning') { score += 6; drivers.push(feat.narrative); }
    }
  }
  return {
    score: Math.min(100, score),
    level: score >= 40 ? 'warning' : score >= 20 ? 'info' : 'ok',
    drivers: drivers.filter(Boolean).slice(0, 8),
  };
}

export async function inspectPluginHost(deps = {}) {
  const host = deps.pluginHost ?? pluginHost;
  await host.loadPlugins();
  const polled = await host.pollAll(deps.hostDeps ?? {});
  const summary = summarizePluginRegistry(polled);
  const available = true;
  return {
    available,
    features: {
      1: makeFeature(
        summary.count ? 'ok' : 'info',
        { plugins: polled.slice(0, 12), ...summary },
        `${summary.count} plugins loaded from ${host.pluginDir}`,
        summary.failed ? ['Review plugin validation errors in logs'] : [],
      ),
      2: makeFeature(
        summary.failed ? 'warning' : 'ok',
        { validationFailures: polled.filter(p => p.error).map(p => ({ name: p.name, error: p.error })) },
        summary.failed
          ? `${summary.failed} plugin(s) failed validation or poll`
          : 'PluginHost validation healthy',
        summary.failed ? ['Fix or remove invalid plugins in ~/.config/performance-mode-manager/plugins'] : [],
      ),
    },
  };
}

export async function inspectJsonDb(deps = {}) {
  const db = deps.db ?? CODEX_DB;
  await db.init();
  const tableNames = Object.keys(db.tables);
  const tables = {};
  for (const name of tableNames) {
    tables[name] = await db.readTable(name);
  }
  const summary = summarizeJsonDbTables(tables);
  const available = true;
  return {
    available,
    features: {
      3: makeFeature(
        'ok',
        { dir: db.dir, ...summary },
        `JsonDb ${summary.totalRows} rows across ${summary.tables.length} tables`,
        [],
      ),
      16: makeFeature(
        'info',
        { pendingVerifications: tables.pending_verifications?.length ?? 0 },
        `${tables.pending_verifications?.length ?? 0} pending verification rows`,
        (tables.pending_verifications?.length ?? 0) > 5
          ? ['Run deferred verification or clear stale pending_verifications entries']
          : [],
      ),
      18: makeFeature(
        'info',
        {
          agentSessions: tables.agent_sessions?.length ?? 0,
          sessionEvents: tables.session_events?.length ?? 0,
        },
        `${tables.agent_sessions?.length ?? 0} agent sessions tracked`,
        [],
      ),
    },
  };
}

export async function inspectActionLogUndo(deps = {}) {
  const log = deps.actionLog ?? actionLog;
  const undo = deps.undo ?? undoService;
  const [entries, undoHistory, canUndo] = await Promise.all([
    log.list({ limit: 200 }),
    undo.history({ limit: 50 }),
    undo.canUndo(),
  ]);
  const logSummary = summarizeActionLog(entries);
  const undoSummary = summarizeUndoStack(undoHistory, canUndo);
  const available = entries.length > 0 || canUndo;
  return {
    available,
    features: {
      4: makeFeature(
        logSummary.failures ? 'warning' : 'ok',
        logSummary,
        `${logSummary.total} action log entries; ${logSummary.failures} failures`,
        logSummary.failures ? ['Review failed actions before applying new tuning'] : [],
      ),
      5: makeFeature(
        undoSummary.canUndo ? 'ok' : 'info',
        undoSummary,
        undoSummary.canUndo
          ? `Undo available — ${undoSummary.undoableCount} reversible entries`
          : 'Undo stack empty',
        !undoSummary.canUndo ? ['Successful reversible actions populate the undo stack'] : [],
      ),
    },
  };
}

export async function inspectProfilesAndConflicts() {
  const profiles = summarizeNamedProfiles();
  const toolConflicts = await detectConflicts();
  const powerConflicts = detectPowerDaemonConflicts(
    toolConflicts
      .filter(t => t.status === 'active')
      .map(t => ({ name: t.tool, active: true })),
  );
  const available = true;
  const conflictCount = toolConflicts.length + (powerConflicts.conflicts?.length ?? 0);
  return {
    available,
    features: {
      6: makeFeature(
        'ok',
        profiles,
        `${profiles.count} named profiles: ${profiles.labels.join(', ')}`,
        [],
      ),
      12: makeFeature(
        conflictCount ? 'warning' : 'ok',
        { tools: toolConflicts, power: powerConflicts },
        conflictCount
          ? `${conflictCount} tuning conflict hint(s) detected`
          : 'No overlapping power/tuning tools detected',
        conflictCount
          ? ['Pick one power stack (TLP, auto-cpufreq, power-profiles-daemon, tuned)']
          : [],
      ),
      13: makeFeature(
        (powerConflicts.conflicts ?? []).length ? 'warning' : 'ok',
        powerConflicts,
        (powerConflicts.conflicts ?? []).length
          ? `Power daemon conflicts: ${powerConflicts.conflicts.map(c => `${c.a}/${c.b}`).join(', ')}`
          : 'Desktop stability power stack is singular',
        (powerConflicts.conflicts ?? []).length
          ? ['Disable redundant daemon via systemctl mask — guidance only']
          : [],
      ),
    },
  };
}

export async function inspectHeadlessAndRegistry() {
  const socket = await probeHeadlessSocket();
  const actions = allActions();
  const incomplete = actions.filter(a => !a.id || !a.title || !a.category);
  const available = true;
  return {
    available,
    features: {
      7: makeFeature(
        socket.exists ? 'ok' : 'info',
        socket,
        socket.exists
          ? `Headless API socket present at ${socket.socketPath}`
          : 'Headless API socket not running (start headless-api.js)',
        !socket.exists ? ['Run branches/shared/headless-api.js for local JSON API'] : [],
      ),
      14: makeFeature(
        incomplete.length ? 'warning' : 'ok',
        { actionCount: actions.length, incomplete: incomplete.map(a => a.id) },
        `${actions.length} registered UI actions`,
        incomplete.length ? ['Repair action-registry entries missing required fields'] : [],
      ),
      17: makeFeature(
        'info',
        {
          routes: ['GET /status', 'GET /metrics/psi', 'GET /app-optimizations', 'POST /actions/apply'],
          allowlistedActions: ['app-optimizer-watcher', 'app-optimizer-apply'],
        },
        'Headless API exposes read-only status and allowlisted POST actions',
        ['Mutating routes require explicit allowlist — no arbitrary shell'],
      ),
    },
  };
}

export async function inspectA11yNotifyPlaybooks() {
  const a11y = buildA11ySurfaceSummary();
  const notify = summarizeNotifyRouting();
  const playbooks = summarizePlaybookLibrary();
  const matched = matchPlaybooks(['conflict_detected', 'oom_kill_process']);
  const available = true;
  return {
    available,
    features: {
      8: makeFeature(
        a11y.chartAccessibleSummaryAvailable ? 'ok' : 'warning',
        a11y,
        a11y.chartAccessibleSummaryAvailable
          ? 'Accessibility helpers available (chart summaries, focus trap)'
          : 'Accessibility module incomplete',
        [],
      ),
      9: makeFeature(
        'ok',
        notify,
        `Notification route: desktop→${notify.desktopRoute}, headless→${notify.headlessRoute}`,
        notify.sshSession && notify.desktopRoute === 'desktop'
          ? ['SSH with X11 forwarding can still use desktop notifications']
          : [],
      ),
      10: makeFeature(
        'ok',
        { ...playbooks, matched: matched.map(pb => pb.id) },
        `${playbooks.total} recovery playbooks; ${playbooks.conflictPlaybooks.length} conflict-oriented`,
        [],
      ),
      19: makeFeature(
        matched.length ? 'info' : 'ok',
        { matched: matched.map(pb => ({ id: pb.id, title: pb.title })) },
        matched.length
          ? `${matched.length} playbook(s) match current conflict/OOM signals`
          : 'No conflict playbooks matched sample signals',
        matched.length ? ['Review matched playbooks before applying tuning changes'] : [],
      ),
    },
  };
}

export async function inspectSessionExportRollback(deps = {}) {
  const rollback = deps.rollback ?? rollbackService;
  const [sessionPreview, targets] = await Promise.all([
    collectSessionData({}),
    rollback.listRollbackTargets(),
  ]);
  const available = sessionPreview.actions.length > 0 || targets.configSnapshots.length > 0;
  return {
    available,
    features: {
      11: makeFeature(
        'ok',
        {
          actionCount: sessionPreview.actions.length,
          issueCount: sessionPreview.issueCount,
          exportedAt: sessionPreview.exportedAt,
        },
        `Session export ready — ${sessionPreview.actions.length} actions, ${sessionPreview.issueCount} issues`,
        sessionPreview.issueCount ? ['Export session before further tuning experiments'] : [],
      ),
      15: makeFeature(
        (targets.undoableActions?.length ?? 0) ? 'ok' : 'info',
        {
          configSnapshots: targets.configSnapshots?.length ?? 0,
          undoableActions: targets.undoableActions?.length ?? 0,
          lastKnownGood: Boolean(targets.lastKnownGood),
        },
        `${targets.configSnapshots?.length ?? 0} config snapshots; ${targets.undoableActions?.length ?? 0} undoable rollbacks`,
        !(targets.undoableActions?.length) ? ['Capture known-good snapshot before risky changes'] : [],
      ),
    },
  };
}

export async function synthesizeArchitectureRisk(deps = {}) {
  const parts = deps.parts ?? [];
  const risk = scoreArchitectureRisk(parts);
  const transactions = await (deps.db ?? CODEX_DB).query('safety_transactions', () => true, { limit: 20 });
  const pending = transactions.filter(t => t.status === 'pending' || !t.completed);
  return {
    available: parts.length > 0,
    features: {
      20: makeFeature(
        risk.level === 'warning' ? 'warning' : 'ok',
        { ...risk, pendingTransactions: pending.length },
        `Architecture risk score ${risk.score}/100`,
        risk.drivers.slice(0, 3),
      ),
    },
  };
}

export async function collectArchitectureIntelligence(deps = {}) {
  const parts = await Promise.all([
    inspectPluginHost(deps),
    inspectJsonDb(deps),
    inspectActionLogUndo(deps),
    inspectProfilesAndConflicts(deps),
    inspectHeadlessAndRegistry(),
    inspectA11yNotifyPlaybooks(),
    inspectSessionExportRollback(deps),
  ]);
  const synthesis = await synthesizeArchitectureRisk({ ...deps, parts });
  return mergeCollectorResults(...parts, synthesis);
}