// Linux-deep diagnostics orchestrator — Second 150+ feature brainstorm.

import { countImplemented, LINUX_DEEP_FEATURES, getFeatureById, listBySubsystem } from './feature-catalog.js';
import { collectSchedulingIntelligence } from './scheduling-intelligence.js';
import { collectTracingIntelligence } from './tracing-intelligence.js';
import { collectPamSshIntelligence } from './pam-ssh-intelligence.js';
import { collectQuotaCoredumpIntelligence } from './quota-coredump-intelligence.js';
import { collectQosLoggingIntelligence } from './qos-logging-intelligence.js';
import { collectNumaIoIntelligence } from './numa-io-intelligence.js';
import { collectNetworkPackageIntelligence } from './network-package-intelligence.js';
import { collectHardeningShellIntelligence } from './hardening-shell-intelligence.js';
import { collectCrossSubsystemIntelligence } from './cross-subsystem-intelligence.js';

export { countImplemented, LINUX_DEEP_FEATURES, getFeatureById, listBySubsystem };
export * from './helpers.js';
export * from './feature-catalog.js';
export * from './scheduling-intelligence.js';
export * from './tracing-intelligence.js';
export * from './pam-ssh-intelligence.js';
export * from './quota-coredump-intelligence.js';
export * from './qos-logging-intelligence.js';
export * from './numa-io-intelligence.js';
export * from './network-package-intelligence.js';
export * from './hardening-shell-intelligence.js';
export * from './cross-subsystem-intelligence.js';

const MODULE_COLLECTORS = Object.freeze([
  { moduleKey: 'scheduling', collect: collectSchedulingIntelligence },
  { moduleKey: 'tracing', collect: collectTracingIntelligence },
  { moduleKey: 'pam-ssh', collect: collectPamSshIntelligence },
  { moduleKey: 'quota-coredump', collect: collectQuotaCoredumpIntelligence },
  { moduleKey: 'qos-logging', collect: collectQosLoggingIntelligence },
  { moduleKey: 'numa-io', collect: collectNumaIoIntelligence },
  { moduleKey: 'network-package', collect: collectNetworkPackageIntelligence },
  { moduleKey: 'hardening-shell', collect: collectHardeningShellIntelligence },
]);

export class LinuxDeepService {
  async getSnapshot(options = {}) {
    const timestamp = Date.now();
    const moduleResults = await Promise.all(
      MODULE_COLLECTORS.map(async ({ moduleKey, collect }) => {
        const result = await collect();
        return { moduleKey, ...result };
      }),
    );

    const features = {};
    for (const mod of moduleResults) {
      Object.assign(features, mod.features ?? {});
    }

    const cross = await collectCrossSubsystemIntelligence({
      snapshots: moduleResults,
      window: options.regressionWindow,
      query: options.query,
      change: options.change,
      impactDb: options.impactDb,
      docker: options.docker,
      smart: options.smart,
      firmware: options.firmware,
      signals: options.signals ?? deriveSignals(moduleResults),
    });
    Object.assign(features, cross.features ?? {});

    const catalog = countImplemented();
    const covered = Object.keys(features).length;

    return {
      timestamp,
      available: moduleResults.some(m => m.available) || cross.available,
      catalog,
      featureMeta: LINUX_DEEP_FEATURES.map(f => ({
        id: f.id, subsystem: f.subsystem, title: f.title, complexity: f.complexity,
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
}

function deriveSignals(moduleResults) {
  const features = Object.assign({}, ...moduleResults.map(m => m.features ?? {}));
  const sched = features[1]?.data?.mix ?? {};
  return {
    rtCount: sched.rtCount ?? 0,
    ioHeavy: features[77]?.data?.candidates?.length ?? 0,
    netSockets: features[109]?.data?.total ?? 0,
    memPsi: features[98]?.data?.psiMemory ?? null,
  };
}

export async function getLinuxDeepSnapshot(options) {
  return new LinuxDeepService().getSnapshot(options);
}