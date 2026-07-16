// Cross-subsystem V6 synthesis — health score, peripheral posture, desktop posture.

import { makeFeature } from './helpers.js';

export function aggregateV6Health(features = {}) {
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

export function explainV6Query(query = '', features = {}) {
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
      : 'No matching V6 narratives for query.',
    hits: hits.slice(0, 20),
  };
}

export function synthesizePeripheralPosture(snapshots = []) {
  const usb = snapshots.find(s => s.moduleKey === 'usb-mgmt');
  const tb = snapshots.find(s => s.moduleKey === 'thunderbolt-usb4');
  const bt = snapshots.find(s => s.moduleKey === 'bluetooth-desktop');
  const warnings = [];
  for (const mod of [usb, tb, bt]) {
    for (const feat of Object.values(mod?.features ?? {})) {
      if (feat.status === 'warning' || feat.status === 'error') warnings.push(feat.narrative);
    }
  }
  return makeFeature(
    warnings.length ? 'warning' : 'ok',
    { usb: usb?.available, thunderbolt: tb?.available, bluetooth: bt?.available, warnings: warnings.slice(0, 8) },
    warnings.length ? `Peripheral posture: ${warnings.length} signal(s)` : 'USB / Thunderbolt / Bluetooth posture looks calm',
    warnings.slice(0, 3),
  );
}

export function synthesizeDesktopPosture(snapshots = []) {
  const portals = snapshots.find(s => s.moduleKey === 'xdg-portals');
  const a11y = snapshots.find(s => s.moduleKey === 'a11y-desktop');
  const logind = snapshots.find(s => s.moduleKey === 'logind-seats');
  const secrets = snapshots.find(s => s.moduleKey === 'secret-services');
  return makeFeature(
    'info',
    {
      portals: portals?.available,
      a11y: a11y?.available,
      logind: logind?.available,
      secrets: secrets?.available,
    },
    'Desktop posture: portals, a11y bus, logind seats, secret service sampled',
    [],
  );
}

export async function collectCrossSubsystemV6Intelligence({ snapshots = [], query } = {}) {
  const allFeatures = {};
  for (const mod of snapshots) Object.assign(allFeatures, mod.features ?? {});
  const signals = deriveSignalsFromSnapshots(snapshots);
  const health = aggregateV6Health(allFeatures);
  const peripherals = synthesizePeripheralPosture(snapshots);
  const desktop = synthesizeDesktopPosture(snapshots);
  return {
    available: true,
    features: {},
    health,
    signals: signals.slice(0, 60),
    peripherals,
    desktop,
    explain: query ? explainV6Query(query, allFeatures) : null,
    aggregate: {
      health,
      warningCount: signals.filter(s => s.status === 'warning').length,
      errorCount: signals.filter(s => s.status === 'error').length,
      topSignals: signals.slice(0, 15),
      modules: snapshots.map(s => s.moduleKey),
    },
  };
}
