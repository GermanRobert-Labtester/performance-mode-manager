// Cross-subsystem v3 synthesis — features 195–204.

import { makeFeature } from './helpers.js';
import { aggregateHealth, scorerFromFeatures, mergeScores } from './health-score-aggregator.js';
import { detectDistro } from './distro-abstraction.js';
import { matchPlaybooks, PLAYBOOKS } from '../recovery/playbook-library.js';
import { JsonDb } from '../storage/json-db.js';

export function synthesizeEncryptionPosture(deps = {}) {
  const luks = deps.luks ?? deps.storage?.luks ?? [];
  const fscrypt = deps.fscrypt ?? deps.storage?.fscrypt ?? false;
  const swapEncrypted = deps.swapEncrypted ?? deps.storage?.swapEncrypted ?? null;
  const gaps = [];
  if (!luks.length) gaps.push('No LUKS volumes reported');
  if (!fscrypt) gaps.push('fscrypt not enabled on home');
  if (swapEncrypted === false) gaps.push('Swap not encrypted');
  const score = luks.length ? (gaps.length ? 70 : 95) : 35;
  return {
    available: true,
    features: {
      195: makeFeature(
        score >= 85 ? 'ok' : score >= 60 ? 'warning' : 'error',
        { luksCount: luks.length, fscrypt, swapEncrypted, gaps, score },
        gaps.length ? `Encryption gaps: ${gaps.join('; ')}` : 'Encryption posture looks healthy',
        gaps,
      ),
    },
  };
}

export function synthesizeContainerSizing(deps = {}) {
  const containers = deps.docker?.containers ?? deps.containers ?? [];
  const cgroupMem = deps.cgroup?.memory ?? deps.memoryLimitMb ?? null;
  const oversized = containers.filter(c => {
    const limit = Number.parseInt(c.memoryLimitMb ?? c.memLimit ?? '', 10);
    const usage = Number.parseInt(c.memoryUsageMb ?? c.memUsage ?? '', 10);
    return Number.isFinite(limit) && Number.isFinite(usage) && usage < limit * 0.25;
  });
  const undersized = containers.filter(c => {
    const limit = Number.parseInt(c.memoryLimitMb ?? c.memLimit ?? '', 10);
    const usage = Number.parseInt(c.memoryUsageMb ?? c.memUsage ?? '', 10);
    return Number.isFinite(limit) && Number.isFinite(usage) && usage > limit * 0.9;
  });
  const available = containers.length > 0 || cgroupMem != null;
  return {
    available,
    features: {
      196: makeFeature(
        undersized.length ? 'warning' : 'ok',
        { total: containers.length, oversized: oversized.length, undersized: undersized.length, cgroupMem },
        available
          ? `${containers.length} containers — ${undersized.length} near memory cap`
          : 'No container metrics in snapshot',
        undersized.map(c => `Raise memory limit for ${c.name ?? c.id ?? 'container'}`),
      ),
    },
  };
}

export function synthesizeNetworkSecurity(deps = {}) {
  const listeners = deps.network?.listeners ?? deps.listeners ?? [];
  const world = listeners.filter(l => l.bind === '0.0.0.0' || l.bind === '::');
  const nft = deps.nft ?? deps.firewall ?? null;
  const score = world.length > 5 ? 45 : world.length > 0 ? 70 : 90;
  const available = listeners.length > 0 || nft != null;
  return {
    available,
    features: {
      197: makeFeature(
        score >= 85 ? 'ok' : score >= 60 ? 'warning' : 'error',
        { listenerCount: listeners.length, worldListeners: world.length, nft },
        `${world.length} services listening on all interfaces`,
        world.slice(0, 3).map(l => `Restrict ${l.port ?? l.service} binding`),
      ),
    },
  };
}

export function synthesizePowerBudget(deps = {}) {
  const rapl = deps.power?.raplWatts ?? deps.raplWatts ?? null;
  const battery = deps.power?.onBattery ?? deps.onBattery ?? false;
  const perf = deps.power?.epp ?? deps.epp ?? null;
  const budget = Number.isFinite(rapl) ? rapl : null;
  const narrative = budget != null
    ? `Estimated package power ${budget}W (EPP=${perf ?? 'unknown'})`
    : 'Power budget unknown — collect RAPL/energy counters';
  const available = budget != null || perf != null || battery != null;
  return {
    available,
    features: {
      198: makeFeature(
        available ? 'info' : 'info',
        { budget, onBattery: battery, epp: perf },
        narrative,
        battery && perf === 'performance' ? ['Switch EPP to power on battery'] : [],
      ),
    },
  };
}

export function synthesizeDevHealth(deps = {}) {
  const ccache = deps.dev?.ccacheHitRate ?? deps.ccacheHitRate ?? null;
  const toolchain = deps.dev?.toolchain ?? deps.toolchain ?? [];
  const gaps = [];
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

export function synthesizeMemorySafety(deps = {}) {
  const psiMem = deps.psi?.memory ?? deps.memPsi ?? null;
  const thp = deps.thp ?? deps.memory?.thp ?? 'unknown';
  const ksm = deps.ksm ?? deps.memory?.ksm ?? false;
  const warnings = [];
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

export async function synthesizeMigrationReadiness(deps = {}) {
  const distro = deps.distro ?? await detectDistro();
  const selinux = deps.selinux ?? deps.mac?.selinux ?? 'unknown';
  const cgroup = deps.cgroupVersion ?? deps.cgroup ?? 'unknown';
  const blockers = [];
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

export function matchIncidentPlaybooks(deps = {}) {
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

export function scoreCarbonEfficiency(deps = {}) {
  const watts = Number.parseFloat(deps.power?.raplWatts ?? deps.raplWatts ?? '');
  const perf = deps.power?.epp ?? deps.epp ?? 'balanced';
  let score = 70;
  if (Number.isFinite(watts)) score = watts < 15 ? 90 : watts < 35 ? 75 : 50;
  if (perf === 'power' || perf === 'balance_power') score += 8;
  if (perf === 'performance') score -= 12;
  score = Math.min(100, Math.max(0, score));
  const available = Number.isFinite(watts) || perf != null;
  return {
    available,
    features: {
      203: makeFeature(
        score >= 75 ? 'ok' : score >= 55 ? 'info' : 'warning',
        { score, watts: Number.isFinite(watts) ? watts : null, epp: perf },
        `Carbon efficiency score ${score}/100`,
        score < 60 ? ['Prefer power/balance_power EPP when on battery'] : [],
      ),
    },
  };
}

export async function analyzeTrends(deps = {}) {
  const db = deps.db ?? new JsonDb({
    dir: deps.dbDir,
    tables: { action_log: [], system_snapshots: [] },
  });
  if (!deps.db) await db.init();

  const logs = await db.readTable('action_log');
  const snaps = await db.readTable('system_snapshots');
  const recentLogs = logs.slice(-50);
  const recentSnaps = snaps.slice(-20);

  const actionCounts = {};
  for (const row of recentLogs) {
    const key = row.action ?? row.type ?? 'unknown';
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

export function deriveSignalsFromSnapshots(snapshots = []) {
  const signals = [];
  for (const snap of snapshots) {
    for (const feat of Object.values(snap.features ?? {})) {
      if (feat.status === 'error') signals.push('error');
      if (feat.status === 'warning') signals.push('warning');
      if (/oom|memory pressure/i.test(feat.narrative ?? '')) signals.push('memory-pressure');
      if (/thermal|throttle/i.test(feat.narrative ?? '')) signals.push('thermal');
      if (/network|firewall/i.test(feat.narrative ?? '')) signals.push('network');
    }
  }
  return signals;
}

export function buildCrossSubsystemHealth(snapshots = []) {
  const scores = snapshots.map(s => scorerFromFeatures(s.features ?? {}));
  return mergeScores(...scores);
}

export async function collectCrossSubsystemV3Intelligence(deps = {}) {
  const snapshots = deps.snapshots ?? [];
  const signals = deriveSignalsFromSnapshots(snapshots);
  const featMap = Object.assign({}, ...snapshots.map(s => s.features ?? {}));

  const thpFeat = featMap[186]?.data?.enabled;
  const ksmFeat = featMap[185]?.data?.run === '1';
  const psiFeat = featMap[192]?.data?.memory?.some ?? featMap[192]?.data?.memory;

  const parts = [
    synthesizeEncryptionPosture(deps),
    synthesizeContainerSizing(deps),
    synthesizeNetworkSecurity(deps),
    synthesizePowerBudget(deps),
    synthesizeDevHealth(deps),
    synthesizeMemorySafety({
      ...deps,
      thp: deps.thp ?? thpFeat,
      ksm: deps.ksm ?? ksmFeat,
      psi: deps.psi ?? { memory: psiFeat },
    }),
    await synthesizeMigrationReadiness(deps),
    matchIncidentPlaybooks({ ...deps, snapshots, signals }),
    scoreCarbonEfficiency(deps),
    await analyzeTrends(deps),
  ];

  const features = {};
  let available = false;
  for (const part of parts) {
    if (part?.available) available = true;
    Object.assign(features, part.features ?? {});
  }

  const health = buildCrossSubsystemHealth([{ features }, ...snapshots]);
  const aggregate = aggregateHealth(
    Object.entries(features).map(([id, feat]) => ({
      id,
      status: feat.status,
      label: feat.narrative,
    })),
  );

  return {
    available: available || snapshots.length > 0,
    features,
    moduleKey: 'cross-subsystem-v3',
    health,
    aggregate,
    signals,
  };
}