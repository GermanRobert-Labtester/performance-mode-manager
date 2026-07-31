// Dry-run plan viewer — commands, affected services, and rollback actions.

import { explainFix } from './explainability.js';
import type {
  HardwareProfile,
  OptimizationFix,
  PreActionSnapshotLike,
  WorkloadAssessment,
} from './contracts.js';

export interface PlannedCommand {
  readonly kind: 'profile' | 'systemd' | 'sysctl' | 'cpufreq' | 'cgroup' | 'action';
  readonly command: string;
  readonly privileged: boolean;
}

const FIX_COMMAND_PLANS: Readonly<Record<string, (params: Readonly<Record<string, unknown>>) => PlannedCommand[]>> = {
  applyProfile: (params) => [
    { kind: 'profile', command: `applyProfile(${params.profileKey ?? 'unknown'})`, privileged: false },
    { kind: 'systemd', command: 'systemctl restart/disable per profile service map', privileged: true },
  ],
  applySetting: (params) => [
    { kind: 'sysctl', command: `sysctl -w ${params.key}=${params.value}`, privileged: true },
  ],
  maskService: (params) => [
    { kind: 'systemd', command: `systemctl mask ${params.name}`, privileged: true },
  ],
  setEpp: (params) => [
    { kind: 'cpufreq', command: `energy_performance_preference=${params.value}`, privileged: true },
  ],
  setCgroupLimits: (params) => [
    { kind: 'cgroup', command: `cgroup v2 limits for pid ${params.pid}`, privileged: true },
  ],
};

export function planCommandsForFix(fix: OptimizationFix | null | undefined): PlannedCommand[] {
  if (!fix || typeof fix !== 'object') return [];
  const planner = FIX_COMMAND_PLANS[fix.type];
  return planner ? planner(fix.params ?? {}) : [{ kind: 'action', command: fix.type, privileged: true }];
}

export function buildDryRunPlan(
  fix: OptimizationFix,
  {
    preSnapshot = null,
    hardware = null,
    workload = null,
  }: {
    readonly preSnapshot?: PreActionSnapshotLike | null;
    readonly hardware?: HardwareProfile | null;
    readonly workload?: WorkloadAssessment | null;
  } = {},
) {
  const commands = planCommandsForFix(fix);
  const services = commands
    .filter(c => c.kind === 'systemd' || c.kind === 'profile')
    .map(c => c.command);
  const rollback = preSnapshot?.values
    ? Object.entries(preSnapshot.values).map(([key, value]) => ({
      action: 'restore',
      target: key,
      value,
    }))
    : [{ action: 'undoLastAction', note: 'Uses pre-action snapshot when available.' }];
  const explanation = explainFix(fix, { hardware, workload });
  return {
    fix,
    commands,
    affectedServices: services,
    rollbackPlan: rollback,
    explanation,
    requiresReboot: fix.type === 'applyKernelParam' || Boolean(preSnapshot?.deferred),
    summary: `${commands.length} command(s), ${rollback.length} rollback step(s)`,
  };
}
