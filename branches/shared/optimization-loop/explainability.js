// Optimization explainability — benefit, risk, reversibility, and evidence.

export const RISK_LEVELS = Object.freeze(['low', 'medium', 'high', 'boot']);

const FIX_META = Object.freeze({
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

export function explainFix(fix, { hardware = null, workload = null } = {}) {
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

export function rankRecommendations(items = []) {
  const weight = { high: 0, medium: 1, low: 2, info: 3 };
  return [...items].sort((a, b) => {
    const sa = weight[a.severity] ?? 2;
    const sb = weight[b.severity] ?? 2;
    if (sa !== sb) return sa - sb;
    return (b.confidence ?? 0) - (a.confidence ?? 0);
  });
}