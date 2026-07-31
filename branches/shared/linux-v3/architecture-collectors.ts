// Application architecture intelligence — features 1–20 (Part 1 Architecture).
// Async collectors extracted from architecture-intelligence.ts.
import fs from 'fs/promises';
import pluginHost from '../codex/plugin-host.js';
import CODEX_DB from '../storage/json-db.js';
import actionLog from '../audit/action-log-service.js';
import undoService from '../qol/undo-service.js';
import { DEFAULT_SOCKET } from '../headless-api-service.js';
import { matchPlaybooks } from '../recovery/playbook-library.js';
import { collectSessionData } from '../qol/session-export.js';
import { detectConflicts } from '../qol/first-run-wizard.js';
import { detectPowerDaemonConflicts } from '../monitoring/desktop-stability-intelligence.js';
import { allActions } from '../ui/action-registry.js';
import rollbackService from '../safety/rollback-service.js';
import { makeFeature } from './helpers.js';
import type { JsonRecord } from '../safe-json.js';
import {
  summarizeNamedProfiles,
  buildA11ySurfaceSummary,
  summarizeNotifyRouting,
  summarizePlaybookLibrary,
  recordValue,
  summarizePluginRegistry,
  summarizeJsonDbTables,
  summarizeActionLog,
  summarizeUndoStack,
  scoreArchitectureRisk,
} from './architecture-pure.js';
import type { ArchitectureDeps } from './architecture-pure.js';

export async function probeHeadlessSocket(socketPath: string = DEFAULT_SOCKET) {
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

export async function inspectPluginHost(deps: ArchitectureDeps = {}) {
  const host = deps.pluginHost ?? pluginHost;
  await host.loadPlugins();
  const rawPolled: unknown = await host.pollAll(deps.hostDeps ?? {});
  const polled = Array.isArray(rawPolled) ? rawPolled.map(recordValue) : [];
  const summary = summarizePluginRegistry(polled);
  return {
    available: true,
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

function jsonDbFeaturePayload(
  db: typeof CODEX_DB,
  tables: Record<string, JsonRecord[]>,
  summary: ReturnType<typeof summarizeJsonDbTables>,
) {
  const pending = tables.pending_verifications?.length ?? 0;
  const sessions = tables.agent_sessions?.length ?? 0;
  return {
    3: makeFeature(
      'ok',
      { dir: db.dir, ...summary },
      `JsonDb ${summary.totalRows} rows across ${summary.tables.length} tables`,
      [],
    ),
    16: makeFeature(
      'info',
      { pendingVerifications: pending },
      `${pending} pending verification rows`,
      pending > 5 ? ['Run deferred verification or clear stale pending_verifications entries'] : [],
    ),
    18: makeFeature(
      'info',
      { agentSessions: sessions, sessionEvents: tables.session_events?.length ?? 0 },
      `${sessions} agent sessions tracked`,
      [],
    ),
  };
}

export async function inspectJsonDb(deps: ArchitectureDeps = {}) {
  const db = deps.db ?? CODEX_DB;
  await db.init();
  const tables: Record<string, JsonRecord[]> = {};
  for (const name of Object.keys(db.tables)) {
    tables[name] = await db.readTable(name);
  }
  const summary = summarizeJsonDbTables(tables);
  return { available: true, features: jsonDbFeaturePayload(db, tables, summary) };
}

export async function inspectActionLogUndo(deps: ArchitectureDeps = {}) {
  const log = deps.actionLog ?? actionLog;
  const undo = deps.undo ?? undoService;
  const [entries, undoHistory, canUndo] = await Promise.all([
    log.list({ limit: 200 }),
    undo.history({ limit: 50 }),
    undo.canUndo(),
  ]);
  const logSummary = summarizeActionLog(entries);
  const undoSummary = summarizeUndoStack(undoHistory, canUndo);
  return {
    available: entries.length > 0 || canUndo,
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

function conflictFeatures(
  profiles: ReturnType<typeof summarizeNamedProfiles>,
  toolConflicts: Awaited<ReturnType<typeof detectConflicts>>,
  powerConflicts: ReturnType<typeof detectPowerDaemonConflicts>,
) {
  const conflictCount = toolConflicts.length + (powerConflicts.conflicts?.length ?? 0);
  const powerCount = (powerConflicts.conflicts ?? []).length;
  return {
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
      powerCount ? 'warning' : 'ok',
      powerConflicts,
      powerCount
        ? `Power daemon conflicts: ${powerConflicts.conflicts.map(c => `${c.a}/${c.b}`).join(', ')}`
        : 'Desktop stability power stack is singular',
      powerCount ? ['Disable redundant daemon via systemctl mask — guidance only'] : [],
    ),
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
  return {
    available: true,
    features: conflictFeatures(profiles, toolConflicts, powerConflicts),
  };
}

export async function inspectHeadlessAndRegistry() {
  const socket = await probeHeadlessSocket();
  const actions = allActions();
  const incomplete = actions.filter(a => !a.id || !a.title || !a.category);
  return {
    available: true,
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
  return {
    available: true,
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

export async function inspectSessionExportRollback(deps: ArchitectureDeps = {}) {
  const rollback = deps.rollback ?? rollbackService;
  const [sessionPreview, targets] = await Promise.all([
    collectSessionData({}),
    rollback.listRollbackTargets(),
  ]);
  const undoable = targets.undoableActions?.length ?? 0;
  return {
    available: sessionPreview.actions.length > 0 || targets.configSnapshots.length > 0,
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
        undoable ? 'ok' : 'info',
        {
          configSnapshots: targets.configSnapshots?.length ?? 0,
          undoableActions: undoable,
          lastKnownGood: Boolean(targets.lastKnownGood),
        },
        `${targets.configSnapshots?.length ?? 0} config snapshots; ${undoable} undoable rollbacks`,
        !undoable ? ['Capture known-good snapshot before risky changes'] : [],
      ),
    },
  };
}

export async function synthesizeArchitectureRisk(deps: ArchitectureDeps = {}) {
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
