// Cross-subsystem V5 synthesis — health score, signals, NL explain.

import { makeFeature } from './helpers.js';

export function aggregateV5Health(features = {}) {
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

export function explainV5Query(query = '', features = {}) {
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
      : 'No matching V5 narratives for query.',
    hits: hits.slice(0, 20),
  };
}

export function synthesizeStorageFabricPosture(snapshots = []) {
  const lvm = snapshots.find(s => s.moduleKey === 'lvm-dm');
  const netfs = snapshots.find(s => s.moduleKey === 'netfs');
  const removable = snapshots.find(s => s.moduleKey === 'removable-media');
  const gaps = [];
  if (lvm && !lvm.available) gaps.push('LVM not available');
  if (netfs?.features?.[20]?.status === 'warning') gaps.push('Stale remote mounts risk');
  return makeFeature(
    gaps.length ? 'warning' : 'ok',
    { gaps, lvm: lvm?.available, netfs: netfs?.available, removable: removable?.available },
    gaps.length ? `Storage posture: ${gaps.join('; ')}` : 'Storage/netfs posture looks calm',
    gaps,
  );
}

export function synthesizeTrustPosture(snapshots = []) {
  const keys = snapshots.find(s => s.moduleKey === 'keyrings');
  const smart = snapshots.find(s => s.moduleKey === 'smartcard');
  const crypto = snapshots.find(s => s.moduleKey === 'crypto-policy');
  const dbus = snapshots.find(s => s.moduleKey === 'dbus-polkit');
  return makeFeature(
    'info',
    {
      keyrings: keys?.available,
      smartcard: smart?.available,
      crypto: crypto?.available,
      polkit: dbus?.available,
    },
    'Trust stack: keyrings, smartcard/FIDO, crypto policy, polkit sampled',
    [],
  );
}

export async function collectCrossSubsystemV5Intelligence({ snapshots = [], query } = {}) {
  const allFeatures = {};
  for (const mod of snapshots) Object.assign(allFeatures, mod.features ?? {});
  const signals = deriveSignalsFromSnapshots(snapshots);
  const health = aggregateV5Health(allFeatures);
  const storage = synthesizeStorageFabricPosture(snapshots);
  const trust = synthesizeTrustPosture(snapshots);
  return {
    available: true,
    features: {},
    health,
    signals: signals.slice(0, 60),
    storage,
    trust,
    explain: query ? explainV5Query(query, allFeatures) : null,
    aggregate: {
      health,
      warningCount: signals.filter(s => s.status === 'warning').length,
      errorCount: signals.filter(s => s.status === 'error').length,
      topSignals: signals.slice(0, 15),
      modules: snapshots.map(s => s.moduleKey),
    },
  };
}
