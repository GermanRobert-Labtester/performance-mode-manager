// Network / package intelligence — features 108–125.
import { cmd, readSys, makeFeature, type FeatureMap, collectMerged } from './helpers.js';
import { parseProcNetTcp, TCP_STATE_LABELS } from '../codex/network-diagnostics-intelligence.js';
import {
  parseNicErrors,
  aggregateTcpStates,
  parseConntrackCount,
  parseSnmpRetransmit,
  parsePackageList,
  parseSnapList,
  detectOrphanedPackages,
} from './network-package-pure.js';
export * from './network-package-pure.js';
import {
  nicErrorCounters,
  tcpStateBreakdown,
  conntrackHealth,
  retransmitMonitor,
  unifiedPackageInventory,
  orphanedPackages,
  snapConfinement,
} from './network-package-collectors.js';
export {
  nicErrorCounters,
  tcpStateBreakdown,
  conntrackHealth,
  retransmitMonitor,
  unifiedPackageInventory,
  orphanedPackages,
  snapConfinement,
} from './network-package-collectors.js';

export async function collectNetworkPackageIntelligence() {
  return collectMerged(
    nicErrorCounters,
    tcpStateBreakdown,
    conntrackHealth,
    retransmitMonitor,
    unifiedPackageInventory,
    orphanedPackages,
    snapConfinement,
  );
}

