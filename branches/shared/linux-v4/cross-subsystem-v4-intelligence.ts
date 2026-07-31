// Cross-subsystem V4 synthesis — risk dashboard, NL signals, defence depth.
// Thin wrappers over shared cross-subsystem-common helpers.

import { makeFeature, type RuntimeFeature } from './helpers.js';
import {
  finalizeCrossCollect,
  aggregateHealth,
  deriveSignalsFromSnapshots,
  explainQuery,
  type ModuleResult,
} from '../linux-deep/cross-subsystem-common.js';

export type V4ModuleResult = ModuleResult;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function dataArray(feature: RuntimeFeature | undefined, key: string): unknown[] {
  if (!isRecord(feature?.data)) return [];
  const value = feature.data[key];
  return Array.isArray(value) ? value : [];
}

export function aggregateV4Health(features: unknown = {}) {
  return aggregateHealth(features);
}

export { deriveSignalsFromSnapshots };

export function explainV4Query(query: unknown = '', features: unknown = {}) {
  return explainQuery(query, features, 'No matching V4 narratives for query.', 15);
}

export function synthesizeSandboxPosture(snapshots: readonly V4ModuleResult[] = []) {
  const landlock = snapshots.find(s => s.moduleKey === 'landlock');
  const seccomp = snapshots.find(s => s.moduleKey === 'seccomp');
  const lsm = snapshots.find(s => s.moduleKey === 'lsm-stacking');
  const depth = landlock?.features?.[8];
  const nnp = seccomp?.features?.[19];
  const stack = lsm?.features?.[83];
  const gaps: string[] = [];
  if (depth?.status === 'warning') gaps.push('Shallow process sandbox depth');
  if (nnp?.status === 'warning') gaps.push('Processes missing no_new_privs');
  if (stack && !dataArray(stack, 'lsms').includes('landlock')) gaps.push('Landlock not in LSM stack');
  const score = Math.max(20, 100 - gaps.length * 20);
  return makeFeature(
    gaps.length ? 'warning' : 'ok',
    { gaps, score, lsms: dataArray(stack, 'lsms') },
    gaps.length ? `Sandbox posture gaps: ${gaps.join('; ')}` : 'Sandbox posture looks reasonable',
    gaps,
  );
}

export function synthesizeTimingPosture(snapshots: readonly V4ModuleResult[] = []) {
  const ptp = snapshots.find(s => s.moduleKey === 'ptp');
  const hw = ptp?.features?.[33];
  const fw = ptp?.features?.[42];
  const capable = dataArray(hw, 'interfaces').some(i => isRecord(i) && i.hardwareCapable === true);
  const gaps: string[] = [];
  if (!capable) gaps.push('No hardware timestamping NIC');
  if (fw?.status === 'warning') gaps.push('PTP firewall ports not clearly open');
  return makeFeature(
    gaps.length ? 'info' : 'ok',
    { capable, gaps },
    gaps.length ? `PTP posture: ${gaps.join('; ')}` : 'PTP hardware path looks available',
    gaps,
  );
}

export function synthesizeTlsPosture(snapshots: readonly V4ModuleResult[] = []) {
  const tls = snapshots.find(s => s.moduleKey === 'tls-lifecycle');
  const exp = tls?.features?.[44];
  const keys = tls?.features?.[48];
  const gaps: string[] = [];
  if (exp?.status === 'warning' || exp?.status === 'error') gaps.push('Certificates nearing expiry');
  if (keys?.status === 'error' || keys?.status === 'warning') gaps.push('Private key permission issues');
  const score = keys?.status === 'error' ? 25 : gaps.length ? 60 : 95;
  return makeFeature(
    keys?.status === 'error' ? 'error' : gaps.length ? 'warning' : 'ok',
    { gaps, score, expiring: dataArray(exp, 'alerts').length },
    gaps.length ? `TLS posture: ${gaps.join('; ')}` : 'TLS inventory healthy',
    gaps,
  );
}

export function synthesizeStorageFabricPosture(snapshots: readonly V4ModuleResult[] = []) {
  const stor = snapshots.find(s => s.moduleKey === 'storage-fabrics');
  const mp = stor?.features?.[66];
  const iscsi = stor?.features?.[68];
  return makeFeature(
    'info',
    {
      multipathMaps: dataArray(mp, 'devices').length,
      iscsiSessions: dataArray(iscsi, 'sessions').length,
    },
    `Storage fabrics: ${dataArray(mp, 'devices').length} multipath map(s), ${dataArray(iscsi, 'sessions').length} iSCSI session(s)`,
    [],
  );
}

export async function collectCrossSubsystemV4Intelligence({ snapshots = [], query }: {
  readonly snapshots?: readonly V4ModuleResult[];
  readonly query?: unknown;
} = {}) {
  return finalizeCrossCollect({
    snapshots,
    query,
    emptyExplainLabel: 'No matching V4 narratives for query.',
    maxSignals: 40,
    maxTopSignals: 10,
    maxExplainHits: 15,
    includeModules: false,
    extra: {
      sandbox: synthesizeSandboxPosture(snapshots),
      timing: synthesizeTimingPosture(snapshots),
      tls: synthesizeTlsPosture(snapshots),
      storage: synthesizeStorageFabricPosture(snapshots),
    },
  });
}
