// Cross-subsystem V7 synthesis — developer tooling posture.

import {
  finalizeCrossCollect,
  synthesizeAvailabilityPosture,
  synthesizeModulePosture,
  aggregateHealth,
  deriveSignalsFromSnapshots,
  explainQuery,
  type ModuleResult,
} from '../linux-deep/cross-subsystem-common.js';

export type V7ModuleResult = ModuleResult;

export function aggregateV7Health(features: unknown = {}) {
  return aggregateHealth(features);
}

export { deriveSignalsFromSnapshots };

export function explainV7Query(query: unknown = '', features: unknown = {}) {
  return explainQuery(query, features, 'No matching V7 narratives for query.');
}

export function synthesizeTracingPosture(snapshots: readonly V7ModuleResult[] = []) {
  return synthesizeModulePosture(
    snapshots,
    ['perf-tooling', 'ebpf-bcc', 'kernel-tracing'],
    ['perf', 'ebpf', 'tracing'],
    'perf / eBPF / ftrace tooling posture looks calm',
    'Tracing posture',
  );
}

export function synthesizeDevSandboxPosture(snapshots: readonly V7ModuleResult[] = []) {
  return synthesizeAvailabilityPosture(
    snapshots,
    ['namespaces', 'cgroups-dev', 'security-controls', 'sandboxing'],
    ['namespaces', 'cgroups', 'security', 'sandboxing'],
    'Dev sandbox posture: namespaces, cgroups, capabilities/seccomp, sandbox tools sampled',
  );
}

export async function collectCrossSubsystemV7Intelligence({ snapshots = [], query }: {
  readonly snapshots?: readonly V7ModuleResult[];
  readonly query?: unknown;
} = {}) {
  return finalizeCrossCollect({
    snapshots,
    query,
    emptyExplainLabel: 'No matching V7 narratives for query.',
    extra: {
      tracing: synthesizeTracingPosture(snapshots),
      sandbox: synthesizeDevSandboxPosture(snapshots),
    },
  });
}
