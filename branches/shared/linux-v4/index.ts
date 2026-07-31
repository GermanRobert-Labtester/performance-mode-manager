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
import type { CollectorResult, FeatureMap } from './helpers.js';
import { fillMissingFeatures, mapFeatureMeta, mapModuleSummaries } from '../linux-deep/snapshot-meta.js';
import type { V4ModuleResult } from './cross-subsystem-v4-intelligence.js';
import { sanitizeErrorMessage } from '../safe-error.js';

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

interface V4Options {
  readonly query?: string;
  readonly pid?: unknown;
  readonly processName?: string;
}

interface ModuleCollector {
  readonly moduleKey: string;
  readonly collect: (options?: V4Options) => Promise<CollectorResult>;
}

const MODULE_COLLECTORS: readonly ModuleCollector[] = Object.freeze([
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
  async getSnapshot(options: V4Options = {}) {
    const timestamp = Date.now();
    const moduleResults: V4ModuleResult[] = await Promise.all(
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
            error: sanitizeErrorMessage(error).slice(0, 240) || 'collector failed',
          };
        }
      }),
    );

    const features: FeatureMap = {};
    for (const mod of moduleResults) {
      Object.assign(features, mod.features ?? {});
    }

    // Ensure every catalog id is present even if a collector skipped it
    fillMissingFeatures(features as Record<number, unknown>, LINUX_V4_FEATURES);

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
      featureMeta: mapFeatureMeta(LINUX_V4_FEATURES),
      featureCount: covered,
      modules: mapModuleSummaries(moduleResults),
      features,
      crossSubsystem: cross,
    };
  }

  async explain(query: unknown) {
    const normalizedQuery = typeof query === 'string' ? query : String(query ?? '');
    const snap = await this.getSnapshot({ query: normalizedQuery });
    return explainV4Query(query, snap.features ?? {});
  }
}

export async function getLinuxV4Snapshot(options: V4Options = {}) {
  return new LinuxV4Service().getSnapshot(options);
}

export function createLinuxV4Service(_options?: V4Options): LinuxV4Service {
  return new LinuxV4Service();
}

export default LinuxV4Service;
