// Linux-v4 diagnostics orchestrator — 110-feature V4 brainstorm
// (Landlock, seccomp, immutable OS, PTP, TLS, networkd, storage fabrics,
// NIC offloads, LSM stacking, eBPF platform, app behaviour).

import {
  countImplemented, LINUX_V4_FEATURES, getFeatureById, listBySubsystem, SUBSYSTEMS,
} from './feature-catalog.js';
import { collectLandlockIntelligence } from './landlock-intelligence.js';
import { collectSeccompIntelligence } from './seccomp-intelligence.js';
import { collectImmutableOsIntelligence } from './immutable-os-intelligence.js';
import { collectPtpIntelligence } from './ptp-intelligence.js';
import { collectTlsLifecycleIntelligence } from './tls-lifecycle-intelligence.js';
import { collectNetworkdIntelligence } from './networkd-intelligence.js';
import { collectStorageFabricsIntelligence } from './storage-fabrics-intelligence.js';
import { collectNicOffloadIntelligence } from './nic-offload-intelligence.js';
import { collectLsmStackingIntelligence } from './lsm-stacking-intelligence.js';
import { collectEbpfPlatformIntelligence } from './ebpf-platform-intelligence.js';
import { collectAppBehaviourIntelligence } from './app-behaviour-intelligence.js';
import { collectCrossSubsystemV4Intelligence, explainV4Query } from './cross-subsystem-v4-intelligence.js';

export {
  countImplemented, LINUX_V4_FEATURES, getFeatureById, listBySubsystem, SUBSYSTEMS,
};
export * from './helpers.js';
export * from './feature-catalog.js';
export * from './landlock-intelligence.js';
export * from './seccomp-intelligence.js';
export * from './immutable-os-intelligence.js';
export * from './ptp-intelligence.js';
export * from './tls-lifecycle-intelligence.js';
export * from './networkd-intelligence.js';
export * from './storage-fabrics-intelligence.js';
export * from './nic-offload-intelligence.js';
export * from './lsm-stacking-intelligence.js';
export * from './ebpf-platform-intelligence.js';
export * from './app-behaviour-intelligence.js';
export * from './cross-subsystem-v4-intelligence.js';

const MODULE_COLLECTORS = Object.freeze([
  { moduleKey: 'landlock', collect: collectLandlockIntelligence },
  { moduleKey: 'seccomp', collect: collectSeccompIntelligence },
  { moduleKey: 'immutable-os', collect: collectImmutableOsIntelligence },
  { moduleKey: 'ptp', collect: collectPtpIntelligence },
  { moduleKey: 'tls-lifecycle', collect: collectTlsLifecycleIntelligence },
  { moduleKey: 'networkd', collect: collectNetworkdIntelligence },
  { moduleKey: 'storage-fabrics', collect: collectStorageFabricsIntelligence },
  { moduleKey: 'nic-offload', collect: collectNicOffloadIntelligence },
  { moduleKey: 'lsm-stacking', collect: collectLsmStackingIntelligence },
  { moduleKey: 'ebpf-platform', collect: collectEbpfPlatformIntelligence },
  { moduleKey: 'app-behaviour', collect: collectAppBehaviourIntelligence },
]);

export class LinuxV4Service {
  async getSnapshot(options = {}) {
    const timestamp = Date.now();
    const moduleResults = await Promise.all(
      MODULE_COLLECTORS.map(async ({ moduleKey, collect }) => {
        try {
          const result = await collect(options);
          return { moduleKey, available: Boolean(result?.available), features: result?.features ?? {} };
        } catch (error) {
          // Surface collector crashes instead of looking like "host unavailable".
          return {
            moduleKey,
            available: false,
            features: {},
            error: error?.message ? String(error.message).slice(0, 240) : 'collector failed',
          };
        }
      }),
    );

    const features = {};
    for (const mod of moduleResults) {
      Object.assign(features, mod.features ?? {});
    }

    // Ensure every catalog id is present even if a collector skipped it
    for (const meta of LINUX_V4_FEATURES) {
      if (!features[meta.id]) {
        features[meta.id] = {
          status: 'unavailable',
          data: { moduleKey: meta.moduleKey, collector: meta.collector },
          narrative: `${meta.title} collector did not emit a result`,
          recommendations: [],
        };
      }
    }

    const cross = await collectCrossSubsystemV4Intelligence({
      snapshots: moduleResults,
      query: options.query,
    });

    const catalog = countImplemented();
    const covered = Object.keys(features).length;

    return {
      timestamp,
      available: moduleResults.some(m => m.available) || cross.available,
      catalog,
      featureMeta: LINUX_V4_FEATURES.map(f => ({
        id: f.id,
        subsystem: f.subsystem,
        title: f.title,
        complexity: f.complexity,
      })),
      featureCount: covered,
      modules: moduleResults.map(m => ({
        moduleKey: m.moduleKey,
        available: m.available,
        featureIds: Object.keys(m.features ?? {}).map(Number.parseInt),
      })),
      features,
      crossSubsystem: cross,
    };
  }

  async explain(query) {
    const snap = await this.getSnapshot({ query });
    return explainV4Query(query, snap.features ?? {});
  }
}

export async function getLinuxV4Snapshot(options) {
  return new LinuxV4Service().getSnapshot(options);
}

export function createLinuxV4Service(options) {
  return new LinuxV4Service(options);
}

export default LinuxV4Service;
