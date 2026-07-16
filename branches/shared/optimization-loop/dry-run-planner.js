// Dry-run plan viewer — commands, affected services, and rollback actions.

import { explainFix } from './explainability.js';

export function planCommandsForFix(fix) {
  if (!fix || typeof fix !== 'object') return [];
  const params = fix.params ?? {};
  switch (fix.type) {
    case 'applyProfile':
      return [
        { kind: 'profile', command: `applyProfile(${params.profileKey ?? 'unknown'})`, privileged: false },
        { kind: 'systemd', command: 'systemctl restart/disable per profile service map', privileged: true },
      ];
    case 'applySetting':
      return [
        { kind: 'sysctl', command: `sysctl -w ${params.key}=${params.value}`, privileged: true },
      ];
    case 'maskService':
      return [
        { kind: 'systemd', command: `systemctl mask ${params.name}`, privileged: true },
      ];
    case 'setEpp':
      return [
        { kind: 'cpufreq', command: `energy_performance_preference=${params.value}`, privileged: true },
      ];
    case 'setCgroupLimits':
      return [
        { kind: 'cgroup', command: `cgroup v2 limits for pid ${params.pid}`, privileged: true },
      ];
    default:
      return [{ kind: 'action', command: fix.type, privileged: true }];
  }
}

export function buildDryRunPlan(fix, { preSnapshot = null, hardware = null, workload = null } = {}) {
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