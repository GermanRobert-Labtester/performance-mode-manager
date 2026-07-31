// Optimization explainability — benefit, risk, reversibility, and evidence.

import type {
  HardwareProfile,
  OptimizationFix,
  RecommendationSeverity,
  WorkloadKind,
} from './contracts.js';

export const RISK_LEVELS = Object.freeze(['low', 'medium', 'high', 'boot']);

interface FixMeta {
  readonly benefit: string;
  readonly risk: (typeof RISK_LEVELS)[number];
  readonly reversible: boolean;
  readonly evidence: string;
}

const FIX_META: Readonly<Record<string, FixMeta>> = Object.freeze({
  applyProfile: {
    benefit: 'Aligns services, governor, and sysctl defaults with the chosen workload profile.',
    risk: 'medium',
    reversible: true,
    evidence: 'Profile metadata and current drift from diagnosis findings.',
  },
  applySetting: {
    benefit: 'Tunes a single kernel or service parameter for the reported symptom.',
    risk: 'medium',
    reversible: true,
    evidence: 'Pre-action snapshot captures the previous sysctl or config value.',
  },
  maskService: {
    benefit: 'Prevents a boot-time service from starting, reducing background load.',
    risk: 'medium',
    reversible: true,
    evidence: 'systemd unit state is verified after apply.',
  },
  setEpp: {
    benefit: 'Shifts CPU energy-performance preference for thermals or responsiveness.',
    risk: 'low',
    reversible: true,
    evidence: 'EPP sysfs value and thermal postconditions.',
  },
  setCgroupLimits: {
    benefit: 'Caps CPU, memory, or I/O for a noisy process without killing it.',
    risk: 'low',
    reversible: true,
    evidence: 'cgroup v2 limits with explicit remove/undo path.',
  },
  applyKernelParam: {
    benefit: 'Changes boot cmdline for hardware or scheduler behaviour.',
    risk: 'boot',
    reversible: true,
    evidence: 'Deferred verification until reboot; grub diff in dry-run.',
  },
});

export function explainFix(
  fix: OptimizationFix | null | undefined,
  {
    hardware = null,
    workload = null,
  }: {
    readonly hardware?: HardwareProfile | null;
    readonly workload?: { readonly kind?: WorkloadKind; readonly primary?: WorkloadKind } | null;
  } = {},
) {
  if (!fix || typeof fix !== 'object') {
    return { available: false, reason: 'No fix to explain' };
  }
  const meta = FIX_META[fix.type] ?? {
    benefit: 'Applies the selected optimisation action.',
    risk: 'medium',
    reversible: true,
    evidence: 'Action log and verification contracts when available.',
  };
  const warnings = [];
  if (hardware?.warnings?.length) warnings.push(...hardware.warnings);
  if (workload?.kind === 'meeting' && fix.type === 'applyProfile' && fix.params?.profileKey === 'extreme-performance') {
    warnings.push('Extreme performance may increase fan noise during calls.');
  }
  return {
    available: true,
    fixType: fix.type,
    benefit: meta.benefit,
    risk: meta.risk,
    reversible: meta.reversible,
    evidence: meta.evidence,
    warnings,
    summary: `${meta.benefit} Risk: ${meta.risk}. ${meta.reversible ? 'Reversible via undo or rollback.' : 'Manual recovery may be required.'}`,
  };
}

interface RankedRecommendation {
  readonly severity?: RecommendationSeverity | string;
  readonly confidence?: number;
}

export function rankRecommendations<T extends RankedRecommendation>(items: readonly T[] = []): T[] {
  const weight: Readonly<Record<RecommendationSeverity, number>> = { high: 0, medium: 1, low: 2, info: 3 };
  const severityWeight = (severity: string | undefined): number =>
    severity === 'high' || severity === 'medium' || severity === 'low' || severity === 'info'
      ? weight[severity]
      : 2;
  return [...items].sort((a, b) => {
    const sa = severityWeight(a.severity);
    const sb = severityWeight(b.severity);
    if (sa !== sb) return sa - sb;
    return (b.confidence ?? 0) - (a.confidence ?? 0);
  });
}
