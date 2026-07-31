// Cross-subsystem V5 synthesis — health score, signals, NL explain.
// Thin wrappers over shared cross-subsystem-common helpers.

import { makeFeature } from './helpers.js';
import {
  finalizeCrossCollect,
  synthesizeAvailabilityPosture,
  aggregateHealth,
  deriveSignalsFromSnapshots,
  explainQuery,
  type ModuleResult,
} from '../linux-deep/cross-subsystem-common.js';

export type V5ModuleResult = ModuleResult;

export function aggregateV5Health(features: unknown = {}) {
  return aggregateHealth(features);
}

export { deriveSignalsFromSnapshots };

export function explainV5Query(query: unknown = '', features: unknown = {}) {
  return explainQuery(query, features, 'No matching V5 narratives for query.');
}

export function synthesizeStorageFabricPosture(snapshots: readonly V5ModuleResult[] = []) {
  const lvm = snapshots.find(s => s.moduleKey === 'lvm-dm');
  const netfs = snapshots.find(s => s.moduleKey === 'netfs');
  const removable = snapshots.find(s => s.moduleKey === 'removable-media');
  const gaps: string[] = [];
  if (lvm && !lvm.available) gaps.push('LVM not available');
  if (netfs?.features?.[20]?.status === 'warning') gaps.push('Stale remote mounts risk');
  return makeFeature(
    gaps.length ? 'warning' : 'ok',
    { gaps, lvm: lvm?.available, netfs: netfs?.available, removable: removable?.available },
    gaps.length ? `Storage posture: ${gaps.join('; ')}` : 'Storage/netfs posture looks calm',
    gaps,
  );
}

export function synthesizeTrustPosture(snapshots: readonly V5ModuleResult[] = []) {
  return synthesizeAvailabilityPosture(
    snapshots,
    ['keyrings', 'smartcard', 'crypto-policy', 'dbus-polkit'],
    ['keyrings', 'smartcard', 'crypto', 'polkit'],
    'Trust stack: keyrings, smartcard/FIDO, crypto policy, polkit sampled',
  );
}

export async function collectCrossSubsystemV5Intelligence({ snapshots = [], query }: {
  readonly snapshots?: readonly V5ModuleResult[];
  readonly query?: unknown;
} = {}) {
  return finalizeCrossCollect({
    snapshots,
    query,
    emptyExplainLabel: 'No matching V5 narratives for query.',
    extra: {
      storage: synthesizeStorageFabricPosture(snapshots),
      trust: synthesizeTrustPosture(snapshots),
    },
  });
}
