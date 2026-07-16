// Cross-subsystem V4 synthesis — risk dashboard, NL signals, defence depth.

import { makeFeature } from './helpers.js';

export function deriveSignalsFromSnapshots(moduleResults = []) {
  const signals = [];
  for (const mod of moduleResults) {
    for (const [id, feat] of Object.entries(mod.features ?? {})) {
      if (feat.status === 'error' || feat.status === 'warning') {
        signals.push({
          moduleKey: mod.moduleKey,
          id: Number.parseInt(id, 10),
          status: feat.status,
          narrative: feat.narrative,
        });
      }
    }
  }
  return signals;
}

export function aggregateV4Health(features = {}) {
  const statuses = Object.values(features).map(f => f.status);
  if (!statuses.length) return { score: 0, level: 'unknown', counts: {} };
  const counts = statuses.reduce((acc, s) => {
    acc[s] = (acc[s] ?? 0) + 1;
    return acc;
  }, {});
  const weights = { ok: 100, info: 88, warning: 55, error: 15, unavailable: 40 };
  const total = statuses.reduce((sum, s) => sum + (weights[s] ?? 50), 0);
  const score = Math.round(total / statuses.length);
  const level = score >= 85 ? 'ok' : score >= 60 ? 'warning' : 'critical';
  return { score, level, counts };
}

export function synthesizeSandboxPosture(snapshots = []) {
  const landlock = snapshots.find(s => s.moduleKey === 'landlock');
  const seccomp = snapshots.find(s => s.moduleKey === 'seccomp');
  const lsm = snapshots.find(s => s.moduleKey === 'lsm-stacking');
  const depth = landlock?.features?.[8];
  const nnp = seccomp?.features?.[19];
  const stack = lsm?.features?.[83];
  const gaps = [];
  if (depth?.status === 'warning') gaps.push('Shallow process sandbox depth');
  if (nnp?.status === 'warning') gaps.push('Processes missing no_new_privs');
  if (stack && !(stack.data?.lsms ?? []).includes('landlock')) gaps.push('Landlock not in LSM stack');
  const score = Math.max(20, 100 - gaps.length * 20);
  return makeFeature(
    gaps.length ? 'warning' : 'ok',
    { gaps, score, lsms: stack?.data?.lsms ?? [] },
    gaps.length ? `Sandbox posture gaps: ${gaps.join('; ')}` : 'Sandbox posture looks reasonable',
    gaps,
  );
}

export function synthesizeTimingPosture(snapshots = []) {
  const ptp = snapshots.find(s => s.moduleKey === 'ptp');
  const hw = ptp?.features?.[33];
  const fw = ptp?.features?.[42];
  const capable = (hw?.data?.interfaces ?? []).some(i => i.hardwareCapable);
  const gaps = [];
  if (!capable) gaps.push('No hardware timestamping NIC');
  if (fw?.status === 'warning') gaps.push('PTP firewall ports not clearly open');
  return makeFeature(
    gaps.length ? 'info' : 'ok',
    { capable, gaps },
    gaps.length ? `PTP posture: ${gaps.join('; ')}` : 'PTP hardware path looks available',
    gaps,
  );
}

export function synthesizeTlsPosture(snapshots = []) {
  const tls = snapshots.find(s => s.moduleKey === 'tls-lifecycle');
  const exp = tls?.features?.[44];
  const keys = tls?.features?.[48];
  const gaps = [];
  if (exp?.status === 'warning' || exp?.status === 'error') gaps.push('Certificates nearing expiry');
  if (keys?.status === 'error' || keys?.status === 'warning') gaps.push('Private key permission issues');
  const score = keys?.status === 'error' ? 25 : gaps.length ? 60 : 95;
  return makeFeature(
    keys?.status === 'error' ? 'error' : gaps.length ? 'warning' : 'ok',
    { gaps, score, expiring: exp?.data?.alerts?.length ?? 0 },
    gaps.length ? `TLS posture: ${gaps.join('; ')}` : 'TLS inventory healthy',
    gaps,
  );
}

export function synthesizeStorageFabricPosture(snapshots = []) {
  const stor = snapshots.find(s => s.moduleKey === 'storage-fabrics');
  const mp = stor?.features?.[66];
  const iscsi = stor?.features?.[68];
  return makeFeature(
    'info',
    {
      multipathMaps: mp?.data?.devices?.length ?? 0,
      iscsiSessions: iscsi?.data?.sessions?.length ?? 0,
    },
    `Storage fabrics: ${mp?.data?.devices?.length ?? 0} multipath map(s), ${iscsi?.data?.sessions?.length ?? 0} iSCSI session(s)`,
    [],
  );
}

export function explainV4Query(query = '', features = {}) {
  const tokens = String(query).toLowerCase().split(/\s+/).filter(t => t.length > 2);
  if (!tokens.length) return { summary: 'Empty query', hits: [] };
  const hits = [];
  for (const [id, feat] of Object.entries(features)) {
    const blob = `${feat.narrative} ${JSON.stringify(feat.data)}`.toLowerCase();
    if (tokens.some(t => blob.includes(t))) {
      hits.push({ id: Number.parseInt(id, 10), status: feat.status, narrative: feat.narrative });
    }
  }
  return {
    summary: hits.length
      ? hits.slice(0, 5).map(h => `[${h.id}] ${h.narrative}`).join(' ')
      : 'No matching V4 narratives for query.',
    hits: hits.slice(0, 15),
  };
}

export async function collectCrossSubsystemV4Intelligence({ snapshots = [], query } = {}) {
  const signals = deriveSignalsFromSnapshots(snapshots);
  const allFeatures = {};
  for (const mod of snapshots) {
    Object.assign(allFeatures, mod.features ?? {});
  }

  const sandbox = synthesizeSandboxPosture(snapshots);
  const timing = synthesizeTimingPosture(snapshots);
  const tls = synthesizeTlsPosture(snapshots);
  const storage = synthesizeStorageFabricPosture(snapshots);
  const health = aggregateV4Health(allFeatures);

  const features = {
    // Surface synthesis under dedicated keys consumed by diagnosis / UI
  };

  const explain = query ? explainV4Query(query, allFeatures) : null;

  return {
    available: true,
    features,
    health,
    signals: signals.slice(0, 40),
    sandbox,
    timing,
    tls,
    storage,
    explain,
    aggregate: {
      health,
      warningCount: signals.filter(s => s.status === 'warning').length,
      errorCount: signals.filter(s => s.status === 'error').length,
      topSignals: signals.slice(0, 10),
    },
  };
}
