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
import type { CollectorResult, FeatureMap } from './helpers.js';
import { mapFeatureMeta, mapModuleSummaries } from './snapshot-meta.js';
import type { DeepCrossDependencies, DeepModuleSnapshot, WorkloadSignals } from './cross-subsystem-intelligence.js';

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

interface LinuxDeepOptions extends Omit<DeepCrossDependencies, 'window' | 'snapshots'> {
  readonly regressionWindow?: DeepCrossDependencies['window'];
}

interface ModuleCollector {
  readonly moduleKey: string;
  readonly collect: () => Promise<CollectorResult>;
}

const MODULE_COLLECTORS: readonly ModuleCollector[] = Object.freeze([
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
  async getSnapshot(options: LinuxDeepOptions = {}) {
    const timestamp = Date.now();
    const moduleResults: DeepModuleSnapshot[] = await Promise.all(
      MODULE_COLLECTORS.map(async ({ moduleKey, collect }) => {
        const result = await collect();
        return { moduleKey, ...result };
      }),
    );

    const features: FeatureMap = {};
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
      featureMeta: mapFeatureMeta(LINUX_DEEP_FEATURES),
      featureCount: covered,
      modules: mapModuleSummaries(moduleResults),
      features,
      crossSubsystem: cross,
    };
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function dataRecord(features: FeatureMap, id: number): Record<string, unknown> {
  const value = features[id]?.data;
  return isRecord(value) ? value : {};
}

function arrayLength(value: unknown): number {
  return Array.isArray(value) ? value.length : 0;
}

function deriveSignals(moduleResults: readonly DeepModuleSnapshot[]): WorkloadSignals {
  const features = Object.assign({}, ...moduleResults.map(m => m.features ?? {}));
  const scheduleData = dataRecord(features, 1);
  const sched = isRecord(scheduleData.mix) ? scheduleData.mix : {};
  return {
    rtCount: typeof sched.rtCount === 'number' ? sched.rtCount : 0,
    ioHeavy: arrayLength(dataRecord(features, 77).candidates),
    netSockets: typeof dataRecord(features, 109).total === 'number' ? dataRecord(features, 109).total as number : 0,
    memPsi: typeof dataRecord(features, 98).psiMemory === 'string' ? dataRecord(features, 98).psiMemory as string : null,
  };
}

export async function getLinuxDeepSnapshot(options: LinuxDeepOptions = {}) {
  return new LinuxDeepService().getSnapshot(options);
}
