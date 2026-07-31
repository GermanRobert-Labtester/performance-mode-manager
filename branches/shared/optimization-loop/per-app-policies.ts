// Per-application resource policies — cgroup, priority, affinity, I/O class.

import type { OptimizationFix, WorkloadAssessment, WorkloadKind } from './contracts.js';

export interface AppPolicy {
  readonly pattern?: string | RegExp;
  readonly match?: string | RegExp;
  readonly cpuMax?: string | null;
  readonly memoryMax?: string | null;
  readonly ioMax?: string | null;
  readonly nice?: number | null;
  readonly ionice?: number | string | null;
  readonly affinity?: string | readonly number[] | null;
  readonly label?: string;
}

export type MatchedAppPolicy = AppPolicy & { readonly matched: string };

export function matchAppPolicy(processName: unknown, rules: readonly AppPolicy[] = []): MatchedAppPolicy | null {
  const name = String(processName ?? '').toLowerCase();
  for (const rule of rules) {
    const pattern = rule.pattern ?? rule.match ?? '';
    if (!pattern) continue;
    const re = pattern instanceof RegExp ? pattern : new RegExp(String(pattern), 'i');
    if (re.test(name)) return { ...rule, matched: name };
  }
  return null;
}

export function buildPolicyFix(rule: AppPolicy | null | undefined, pid: number | null | undefined): OptimizationFix | null {
  if (!rule || pid == null) return null;
  return {
    type: 'setCgroupLimits',
    params: {
      pid,
      cpuMax: rule.cpuMax ?? null,
      memoryMax: rule.memoryMax ?? null,
      ioMax: rule.ioMax ?? null,
      nice: rule.nice ?? null,
      ionice: rule.ionice ?? null,
      affinity: rule.affinity ?? null,
    },
    label: rule.label ?? `Policy for ${rule.pattern}`,
  };
}

export function suggestPoliciesForWorkload(workload: Partial<WorkloadAssessment> = {}): AppPolicy[] {
  const map: Readonly<Partial<Record<WorkloadKind, readonly AppPolicy[]>>> = {
    gaming: [{ pattern: 'steam', cpuMax: '90%', label: 'Cap Steam helper CPU' }],
    compiling: [{ pattern: 'rustc|gcc|clang', nice: 5, label: 'Lower compile priority vs desktop' }],
    meeting: [{ pattern: 'zoom|teams', cpuMax: '70%', label: 'Reserve CPU for conferencing' }],
    rendering: [{ pattern: 'blender|ffmpeg', cpuMax: '95%', label: 'Allow render jobs high CPU' }],
  };
  return workload.primary ? [...(map[workload.primary] ?? [])] : [];
}
