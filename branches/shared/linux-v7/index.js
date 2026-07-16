// Linux-v7 diagnostics orchestrator — 200 developer-tools features across 20 subsystems
// (process/syscall, perf, eBPF, ftrace, systemd, journal/coredump, debuggers, memory,
// cgroups, namespaces, security controls, sandboxing, networking, storage, LVM/crypto,
// filesystems, boot/kernel, hardware, containers/packaging).

import {
  countImplemented, LINUX_V7_FEATURES, getFeatureById, listBySubsystem, SUBSYSTEMS,
} from './feature-catalog.js';
import { collectProcSyscallIntelligence } from './proc-syscall-intelligence.js';
import { collectPerfToolingIntelligence } from './perf-tooling-intelligence.js';
import { collectEbpfBccIntelligence } from './ebpf-bcc-intelligence.js';
import { collectKernelTracingIntelligence } from './kernel-tracing-intelligence.js';
import { collectSystemdDevIntelligence } from './systemd-dev-intelligence.js';
import { collectJournalCoredumpIntelligence } from './journal-coredump-intelligence.js';
import { collectDebuggersIntelligence } from './debuggers-intelligence.js';
import { collectMemoryAllocIntelligence } from './memory-alloc-intelligence.js';
import { collectCgroupsDevIntelligence } from './cgroups-dev-intelligence.js';
import { collectNamespacesIntelligence } from './namespaces-intelligence.js';
import { collectSecurityControlsIntelligence } from './security-controls-intelligence.js';
import { collectSandboxingIntelligence } from './sandboxing-intelligence.js';
import { collectNetDiagIntelligence } from './net-diag-intelligence.js';
import { collectNetAdvancedIntelligence } from './net-advanced-intelligence.js';
import { collectStorageBlockIntelligence } from './storage-block-intelligence.js';
import { collectLvmCryptDmIntelligence } from './lvm-crypt-dm-intelligence.js';
import { collectFsDevIntelligence } from './fs-dev-intelligence.js';
import { collectBootKernelIntelligence } from './boot-kernel-intelligence.js';
import { collectHwDevIntelligence } from './hw-dev-intelligence.js';
import { collectContainersPkgIntelligence } from './containers-pkg-intelligence.js';
import { collectCrossSubsystemV7Intelligence, explainV7Query } from './cross-subsystem-v7-intelligence.js';

export {
  countImplemented, LINUX_V7_FEATURES, getFeatureById, listBySubsystem, SUBSYSTEMS,
};
export * from './helpers.js';
export * from './feature-catalog.js';
export * from './cross-subsystem-v7-intelligence.js';

const MODULE_COLLECTORS = Object.freeze([
  { moduleKey: 'proc-syscall', collect: collectProcSyscallIntelligence },
  { moduleKey: 'perf-tooling', collect: collectPerfToolingIntelligence },
  { moduleKey: 'ebpf-bcc', collect: collectEbpfBccIntelligence },
  { moduleKey: 'kernel-tracing', collect: collectKernelTracingIntelligence },
  { moduleKey: 'systemd-dev', collect: collectSystemdDevIntelligence },
  { moduleKey: 'journal-coredump', collect: collectJournalCoredumpIntelligence },
  { moduleKey: 'debuggers', collect: collectDebuggersIntelligence },
  { moduleKey: 'memory-alloc', collect: collectMemoryAllocIntelligence },
  { moduleKey: 'cgroups-dev', collect: collectCgroupsDevIntelligence },
  { moduleKey: 'namespaces', collect: collectNamespacesIntelligence },
  { moduleKey: 'security-controls', collect: collectSecurityControlsIntelligence },
  { moduleKey: 'sandboxing', collect: collectSandboxingIntelligence },
  { moduleKey: 'net-diag', collect: collectNetDiagIntelligence },
  { moduleKey: 'net-advanced', collect: collectNetAdvancedIntelligence },
  { moduleKey: 'storage-block', collect: collectStorageBlockIntelligence },
  { moduleKey: 'lvm-crypt-dm', collect: collectLvmCryptDmIntelligence },
  { moduleKey: 'fs-dev', collect: collectFsDevIntelligence },
  { moduleKey: 'boot-kernel', collect: collectBootKernelIntelligence },
  { moduleKey: 'hw-dev', collect: collectHwDevIntelligence },
  { moduleKey: 'containers-pkg', collect: collectContainersPkgIntelligence },
]);

export class LinuxV7Service {
  async getSnapshot(options = {}) {
    const timestamp = Date.now();
    const moduleResults = await Promise.all(
      MODULE_COLLECTORS.map(async ({ moduleKey, collect }) => {
        try {
          const result = await collect(options);
          return { moduleKey, available: Boolean(result?.available), features: result?.features ?? {} };
        } catch (error) {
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
    for (const mod of moduleResults) Object.assign(features, mod.features ?? {});

    for (const meta of LINUX_V7_FEATURES) {
      if (!features[meta.id]) {
        features[meta.id] = {
          status: 'unavailable',
          data: { moduleKey: meta.moduleKey, collector: meta.collector },
          narrative: `${meta.title} collector did not emit a result`,
          recommendations: [],
        };
      }
    }

    const cross = await collectCrossSubsystemV7Intelligence({
      snapshots: moduleResults,
      query: options.query,
    });

    const catalog = countImplemented();
    return {
      timestamp,
      available: moduleResults.some(m => m.available) || cross.available,
      catalog,
      featureMeta: LINUX_V7_FEATURES.map(f => ({
        id: f.id,
        subsystem: f.subsystem,
        title: f.title,
        complexity: f.complexity,
      })),
      featureCount: Object.keys(features).length,
      modules: moduleResults.map(m => ({
        moduleKey: m.moduleKey,
        available: m.available,
        featureIds: Object.keys(m.features ?? {}).map(Number.parseInt),
        error: m.error,
      })),
      features,
      crossSubsystem: cross,
    };
  }

  async explain(query) {
    const snap = await this.getSnapshot({ query });
    return explainV7Query(query, snap.features ?? {});
  }
}

export async function getLinuxV7Snapshot(options) {
  return new LinuxV7Service().getSnapshot(options);
}

export function createLinuxV7Service(options) {
  return new LinuxV7Service(options);
}

export default LinuxV7Service;
