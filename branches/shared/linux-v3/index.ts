// Linux-v3 diagnostics orchestrator — 204-feature V3 brainstorm (architecture, containers, DNS, …).

import {
  countImplemented, LINUX_V3_FEATURES, getFeatureById, listBySubsystem, SUBSYSTEMS,
} from './feature-catalog.js';
import { collectArchitectureIntelligence } from './architecture-intelligence.js';
import { collectContainerIntelligence } from './container-intelligence.js';
import { collectDnsIntelligence } from './dns-intelligence.js';
import { collectKernelModuleIntelligence } from './kernel-module-intelligence.js';
import { collectMemoryCompressionIntelligence } from './memory-compression-intelligence.js';
import { collectCgroupGovernanceIntelligence } from './cgroup-governance-intelligence.js';
import { collectPowerDeepIntelligence } from './power-deep-intelligence.js';
import { collectLuksTpmIntelligence } from './luks-tpm-intelligence.js';
import { collectHomedUserIntelligence } from './homed-user-intelligence.js';
import { collectXdpEbpfIntelligence } from './xdp-ebpf-intelligence.js';
import { collectFilesystemDeepIntelligence } from './filesystem-deep-intelligence.js';
import { collectHardwareDriverIntelligence } from './hardware-driver-intelligence.js';
import { collectBackupRecoveryIntelligence } from './backup-recovery-intelligence.js';
import { collectDeveloperToolchainIntelligence } from './developer-toolchain-intelligence.js';
import { collectQolEnhancementsIntelligence } from './qol-enhancements-intelligence.js';
import { collectEmergingForwardIntelligence } from './emerging-forward-intelligence.js';
import { collectCrossSubsystemV3Intelligence } from './cross-subsystem-v3-intelligence.js';
import { linuxV3Bus } from './data-bus.js';
import { createPollManager } from './poll-manager.js';
import type { DataBus } from './data-bus.js';
import type { PollManager } from './poll-manager.js';
import type { CollectorResult, FeatureMap } from './helpers.js';
import { mapFeatureMeta, mapModuleSummaries } from '../linux-deep/snapshot-meta.js';

export {
  countImplemented, LINUX_V3_FEATURES, getFeatureById, listBySubsystem, SUBSYSTEMS,
};
export * from './helpers.js';
export * from './feature-catalog.js';
export * from './feature-manifest.js';
export * from './poll-manager.js';
export * from './data-bus.js';
export * from './distro-abstraction.js';
export * from './health-score-aggregator.js';
// Avoid star-export collisions on shared helpers like recordValue.
export { collectArchitectureIntelligence } from './architecture-intelligence.js';
export { collectContainerIntelligence } from './container-intelligence.js';
export { collectDnsIntelligence } from './dns-intelligence.js';
export { collectKernelModuleIntelligence } from './kernel-module-intelligence.js';
export { collectMemoryCompressionIntelligence } from './memory-compression-intelligence.js';
export { collectCgroupGovernanceIntelligence } from './cgroup-governance-intelligence.js';
export { collectPowerDeepIntelligence } from './power-deep-intelligence.js';
export { collectLuksTpmIntelligence } from './luks-tpm-intelligence.js';
export { collectHomedUserIntelligence } from './homed-user-intelligence.js';
export { collectXdpEbpfIntelligence } from './xdp-ebpf-intelligence.js';
export { collectFilesystemDeepIntelligence } from './filesystem-deep-intelligence.js';
export { collectHardwareDriverIntelligence } from './hardware-driver-intelligence.js';
export { collectBackupRecoveryIntelligence } from './backup-recovery-intelligence.js';
export { collectDeveloperToolchainIntelligence } from './developer-toolchain-intelligence.js';
export { collectQolEnhancementsIntelligence } from './qol-enhancements-intelligence.js';
export { collectEmergingForwardIntelligence } from './emerging-forward-intelligence.js';
export { collectCrossSubsystemV3Intelligence } from './cross-subsystem-v3-intelligence.js';

const MODULE_COLLECTORS = Object.freeze([
  { moduleKey: 'architecture', collect: collectArchitectureIntelligence },
  { moduleKey: 'container-oci', collect: collectContainerIntelligence },
  { moduleKey: 'dns', collect: collectDnsIntelligence },
  { moduleKey: 'kernel-modules', collect: collectKernelModuleIntelligence },
  { moduleKey: 'memory-compression', collect: collectMemoryCompressionIntelligence },
  { moduleKey: 'cgroup-governance', collect: collectCgroupGovernanceIntelligence },
  { moduleKey: 'power-deep', collect: collectPowerDeepIntelligence },
  { moduleKey: 'luks-tpm', collect: collectLuksTpmIntelligence },
  { moduleKey: 'homed-user', collect: collectHomedUserIntelligence },
  { moduleKey: 'xdp-ebpf', collect: collectXdpEbpfIntelligence },
  { moduleKey: 'filesystem-deep', collect: collectFilesystemDeepIntelligence },
  { moduleKey: 'hardware-driver', collect: collectHardwareDriverIntelligence },
  { moduleKey: 'backup-recovery', collect: collectBackupRecoveryIntelligence },
  { moduleKey: 'developer-toolchain', collect: collectDeveloperToolchainIntelligence },
  { moduleKey: 'qol-enhancements', collect: collectQolEnhancementsIntelligence },
  { moduleKey: 'emerging-forward', collect: collectEmergingForwardIntelligence },
]);

type LinuxV3Options = Readonly<Record<string, unknown>>;
type LinuxV3Collector = (options?: LinuxV3Options) => Promise<CollectorResult>;
interface LinuxV3ServiceOptions {
  readonly bus?: DataBus;
  readonly pollManager?: PollManager | null;
}

export class LinuxV3Service {
  readonly bus: DataBus;
  readonly pollManager: PollManager;

  constructor({ bus = linuxV3Bus, pollManager = null }: LinuxV3ServiceOptions = {}) {
    this.bus = bus;
    this.pollManager = pollManager ?? createPollManager({ bus });
  }

  async getSnapshot(options: LinuxV3Options = {}) {
    const timestamp = Date.now();
    const moduleResults = await Promise.all(
      MODULE_COLLECTORS.map(async ({ moduleKey, collect }) => {
        const result = await (collect as LinuxV3Collector)(options);
        this.bus.emit(`snapshot:${moduleKey}`, result);
        return { moduleKey, ...result };
      }),
    );

    const features: FeatureMap = {};
    for (const mod of moduleResults) {
      Object.assign(features, mod.features ?? {});
    }

    const cross = await collectCrossSubsystemV3Intelligence({
      snapshots: moduleResults,
      ...options,
    });
    Object.assign(features, cross.features ?? {});
    this.bus.emit('snapshot:cross-subsystem-v3', cross);

    const catalog = countImplemented();
    const covered = Object.keys(features).length;

    return {
      timestamp,
      available: moduleResults.some(m => m.available) || cross.available,
      catalog,
      featureMeta: mapFeatureMeta(LINUX_V3_FEATURES),
      featureCount: covered,
      modules: mapModuleSummaries(moduleResults),
      features,
      crossSubsystem: cross,
    };
  }
}

export async function getLinuxV3Snapshot(options: LinuxV3Options = {}) {
  return new LinuxV3Service().getSnapshot(options);
}

export function createLinuxV3Service(options: LinuxV3ServiceOptions = {}) {
  return new LinuxV3Service(options);
}
