// Cross-subsystem v3 synthesis — part 2 (dev/memory/migration/playbooks/carbon/trends).
import { makeFeature } from './helpers.js';
import { detectDistro } from './distro-abstraction.js';
import { matchPlaybooks, PLAYBOOKS } from '../recovery/playbook-library.js';
import { JsonDb } from '../storage/json-db.js';
import type { CollectorResult } from './helpers.js';
import {
  finiteNumber,
  type CrossSubsystemDeps,
} from './cross-subsystem-v3-pure.js';
import { deriveSignalsFromSnapshots } from './cross-subsystem-v3-pure-part3.js';

export function synthesizeDevHealth(deps: CrossSubsystemDeps = {}): CollectorResult {
  const ccache = finiteNumber(deps.dev?.ccacheHitRate ?? deps.ccacheHitRate);
  const toolchain = deps.dev?.toolchain ?? deps.toolchain ?? [];
  const gaps: string[] = [];
  if (ccache != null && ccache < 50) gaps.push(`Low ccache hit rate ${ccache}%`);
  if (!toolchain.length) gaps.push('No toolchain telemetry');
  const available = ccache != null || toolchain.length > 0;
  return {
    available,
    features: {
      199: makeFeature(
        gaps.length ? 'warning' : 'ok',
        { ccacheHitRate: ccache, toolchain },
        gaps.length ? gaps.join('; ') : 'Developer tooling health nominal',
        gaps,
      ),
    },
  };
}

export function synthesizeMemorySafety(deps: CrossSubsystemDeps = {}): CollectorResult {
  const psiMem = deps.psi?.memory ?? deps.memPsi ?? null;
  const thp = deps.thp ?? deps.memory?.thp ?? 'unknown';
  const ksm = deps.ksm ?? deps.memory?.ksm ?? false;
  const warnings: string[] = [];
  if (psiMem && /some=0\.(\d{2,})/.test(String(psiMem))) warnings.push('Memory PSI pressure elevated');
  if (thp === 'always') warnings.push('THP=always may add latency jitter');
  if (ksm) warnings.push('KSM enabled — CPU overhead possible');
  const available = psiMem != null || thp !== 'unknown';
  return {
    available,
    features: {
      200: makeFeature(
        warnings.length ? 'warning' : 'ok',
        { psiMem, thp, ksm, warnings },
        warnings.length ? warnings.join('; ') : 'Memory safety signals within normal range',
        warnings,
      ),
    },
  };
}

export async function synthesizeMigrationReadiness(deps: CrossSubsystemDeps = {}): Promise<CollectorResult> {
  const distro = deps.distro ?? await detectDistro();
  const selinux = deps.selinux ?? deps.mac?.selinux ?? 'unknown';
  const cgroup = deps.cgroupVersion ?? (typeof deps.cgroup === 'string' ? deps.cgroup : 'unknown');
  const blockers: string[] = [];
  if (selinux === 'enforcing' && distro.distro === 'debian') blockers.push('SELinux enforcing uncommon on Debian targets');
  if (cgroup === 'v1') blockers.push('cgroup v1 legacy — target hosts expect v2');
  const score = blockers.length ? 55 : 88;
  return {
    available: true,
    features: {
      201: makeFeature(
        score >= 85 ? 'ok' : 'warning',
        { distro: distro.distro, selinux, cgroup, blockers, score },
        blockers.length ? `Migration blockers: ${blockers.join('; ')}` : 'Migration readiness good',
        blockers,
      ),
    },
  };
}

export function matchIncidentPlaybooks(deps: CrossSubsystemDeps = {}): CollectorResult {
  const signals = deps.signals ?? [];
  const auto = deps.autoSignals ?? deriveSignalsFromSnapshots(deps.snapshots ?? []);
  const merged = [...new Set([...signals, ...auto])];
  const matched = matchPlaybooks(merged);
  const available = PLAYBOOKS.length > 0;
  return {
    available,
    features: {
      202: makeFeature(
        matched.length ? 'warning' : 'ok',
        { signals: merged, matched: matched.map(p => p.id), catalogSize: PLAYBOOKS.length },
        matched.length
          ? `${matched.length} incident playbooks match current signals`
          : 'No incident playbooks matched',
        matched.slice(0, 3).map(p => p.title ?? p.id),
      ),
    },
  };
}

export function scoreCarbonEfficiency(deps: CrossSubsystemDeps = {}): CollectorResult {
  const watts = finiteNumber(deps.power?.raplWatts ?? deps.raplWatts);
  const perf = deps.power?.epp ?? deps.epp ?? 'balanced';
  let score = 70;
  if (watts !== null) score = watts < 15 ? 90 : watts < 35 ? 75 : 50;
  if (perf === 'power' || perf === 'balance_power') score += 8;
  if (perf === 'performance') score -= 12;
  score = Math.min(100, Math.max(0, score));
  const available = watts !== null || perf != null;
  return {
    available,
    features: {
      203: makeFeature(
        score >= 75 ? 'ok' : score >= 55 ? 'info' : 'warning',
        { score, watts, epp: perf },
        `Carbon efficiency score ${score}/100`,
        score < 60 ? ['Prefer power/balance_power EPP when on battery'] : [],
      ),
    },
  };
}

export async function analyzeTrends(deps: CrossSubsystemDeps = {}): Promise<CollectorResult> {
  const db = deps.db ?? new JsonDb({
    ...(deps.dbDir === undefined ? {} : { dir: deps.dbDir }),
    tables: { action_log: [], system_snapshots: [] },
  });
  if (!deps.db) await db.init();

  const logs = await db.readTable('action_log');
  const snaps = await db.readTable('system_snapshots');
  const recentLogs = logs.slice(-50);
  const recentSnaps = snaps.slice(-20);

  const actionCounts: Record<string, number> = {};
  for (const row of recentLogs) {
    const key = String(row.action ?? row.type ?? 'unknown');
    actionCounts[key] = (actionCounts[key] ?? 0) + 1;
  }
  const topActions = Object.entries(actionCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([action, count]) => ({ action, count }));

  const trend = recentSnaps.length >= 2
    ? {
        snapshotDelta: recentSnaps.length,
        oldest: recentSnaps[0]?.timestamp ?? recentSnaps[0]?.createdAt ?? null,
        newest: recentSnaps.at(-1)?.timestamp ?? recentSnaps.at(-1)?.createdAt ?? null,
      }
    : null;

  const available = recentLogs.length > 0 || recentSnaps.length > 0;
  return {
    available,
    features: {
      204: makeFeature(
        available ? 'info' : 'info',
        { logEntries: recentLogs.length, snapshots: recentSnaps.length, topActions, trend },
        available
          ? `Trend analyst: ${recentLogs.length} recent actions, ${recentSnaps.length} snapshots`
          : 'json-db empty — trends will populate as actions run',
        available ? [] : ['Run diagnostics to seed action_log/system_snapshots tables'],
      ),
    },
  };
}

export {
  deriveSignalsFromSnapshots,
  buildCrossSubsystemHealth,
  collectCrossSubsystemV3Intelligence,
} from './cross-subsystem-v3-pure-part3.js';
