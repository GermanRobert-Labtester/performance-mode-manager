// Cross-subsystem V6 synthesis — health score, peripheral posture, desktop posture.

import {
  finalizeCrossCollect,
  synthesizeAvailabilityPosture,
  synthesizeModulePosture,
  aggregateHealth,
  deriveSignalsFromSnapshots,
  explainQuery,
  type ModuleResult,
} from '../linux-deep/cross-subsystem-common.js';

export type V6ModuleResult = ModuleResult;

export function aggregateV6Health(features: unknown = {}) {
  return aggregateHealth(features);
}

export function deriveSignalsFromSnapshotsV6(moduleResults: readonly V6ModuleResult[] = []) {
  return deriveSignalsFromSnapshots(moduleResults);
}

export { deriveSignalsFromSnapshots };

export function explainV6Query(query: unknown = '', features: unknown = {}) {
  return explainQuery(query, features, 'No matching V6 narratives for query.');
}

export function synthesizePeripheralPosture(snapshots: readonly V6ModuleResult[] = []) {
  return synthesizeModulePosture(
    snapshots,
    ['usb-mgmt', 'thunderbolt-usb4', 'bluetooth-desktop'],
    ['usb', 'thunderbolt', 'bluetooth'],
    'USB / Thunderbolt / Bluetooth posture looks calm',
    'Peripheral posture',
  );
}

export function synthesizeDesktopPosture(snapshots: readonly V6ModuleResult[] = []) {
  return synthesizeAvailabilityPosture(
    snapshots,
    ['xdg-portals', 'a11y-desktop', 'logind-seats', 'secret-services'],
    ['portals', 'a11y', 'logind', 'secrets'],
    'Desktop posture: portals, a11y bus, logind seats, secret service sampled',
  );
}

export async function collectCrossSubsystemV6Intelligence({ snapshots = [], query }: {
  readonly snapshots?: readonly V6ModuleResult[];
  readonly query?: unknown;
} = {}) {
  return finalizeCrossCollect({
    snapshots,
    query,
    emptyExplainLabel: 'No matching V6 narratives for query.',
    extra: {
      peripherals: synthesizePeripheralPosture(snapshots),
      desktop: synthesizeDesktopPosture(snapshots),
    },
  });
}
