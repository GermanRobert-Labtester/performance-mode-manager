// Kernel preemption, compiler flags, scheduler tunables, simplified KconfigTune.

export const PREEMPTION_MODELS = Object.freeze([
  {
    id: 'none',
    config: 'CONFIG_PREEMPT_NONE',
    label: 'No preemption (throughput)',
    latency: 'worst',
    throughput: 'best',
    desktopFit: 'servers, compile farms',
  },
  {
    id: 'voluntary',
    config: 'CONFIG_PREEMPT_VOLUNTARY',
    label: 'Voluntary preemption (distro default)',
    latency: 'medium',
    throughput: 'good',
    desktopFit: 'general-purpose distros',
  },
  {
    id: 'full',
    config: 'CONFIG_PREEMPT',
    label: 'Full preemption (desktop)',
    latency: 'best',
    throughput: 'good',
    desktopFit: 'desktops, laptops, low-latency UI',
  },
  {
    id: 'rt',
    config: 'CONFIG_PREEMPT_RT',
    label: 'PREEMPT_RT (real-time)',
    latency: 'best',
    throughput: 'lower',
    desktopFit: 'audio production, JACK/PipeWire pro audio',
  },
]);

export const COMPILER_FLAG_GUIDE = Object.freeze([
  { flag: 'CC_OPTIMIZE_FOR_PERFORMANCE', gcc: '-O2', note: 'Fedora/RHEL default — balanced.' },
  { flag: 'CC_OPTIMIZE_FOR_PERFORMANCE_O3', gcc: '-O3', note: 'Higher performance, larger kernel; arch-limited on some targets.' },
  { flag: 'CC_OPTIMIZE_FOR_SIZE', gcc: '-Os', note: 'Smaller image; embedded and memory-constrained systems.' },
  { flag: 'CONFIG_CC_VERSION_TEXT', gcc: '-march=native', note: 'Custom builds only — CPU-specific ISA; breaks portability.' },
  { flag: 'CONFIG_LTO_CLANG', gcc: 'LTO', note: 'Link-time optimization — longer builds, potential 1-3% gains.' },
  { flag: 'CONFIG_GCC_PLUGINS', gcc: '-fipa-pta', note: 'Advanced IPA; custom kernel toolchain only.' },
]);

export const SCHEDULER_TUNABLES = Object.freeze([
  { key: 'sched_latency_ns', path: '/proc/sys/kernel/sched_latency_ns', min: 1_000_000, max: 40_000_000, default: 24_000_000, unit: 'ns', note: 'Target scheduling latency for CFS/EEVDF.' },
  { key: 'sched_min_granularity_ns', path: '/proc/sys/kernel/sched_min_granularity_ns', min: 1_000_000, max: 10_000_000, default: 3_000_000, unit: 'ns', note: 'Minimum time slice length.' },
  { key: 'sched_wakeup_granularity_ns', path: '/proc/sys/kernel/sched_wakeup_granularity_ns', min: 1_000_000, max: 20_000_000, default: 4_000_000, unit: 'ns', note: 'Wake-up preemption granularity.' },
  { key: 'sched_migration_cost_ns', path: '/proc/sys/kernel/sched_migration_cost_ns', min: 0, max: 500_000, default: 500_000, unit: 'ns', note: 'Cost of migrating tasks between CPUs.' },
  { key: 'sched_child_runs_first', path: '/proc/sys/kernel/sched_child_runs_first', min: 0, max: 1, default: 0, unit: 'bool', note: 'fork(): child runs before parent when 1.' },
]);

export const KCONFIG_TUNE_CANDIDATES = Object.freeze([
  { key: 'CONFIG_HZ_1000', category: 'timer', impact: 'lower latency, slightly higher timer overhead' },
  { key: 'CONFIG_NO_HZ_FULL', category: 'timer', impact: 'idle CPUs skip ticks — good for workstations' },
  { key: 'CONFIG_IRQ_TIME_ACCOUNTING', category: 'accounting', impact: 'finer IRQ time stats; small overhead' },
  { key: 'CONFIG_SCHED_AUTOGROUP', category: 'scheduler', impact: 'desktop session autogrouping (usually keep on)' },
  { key: 'CONFIG_CC_OPTIMIZE_FOR_PERFORMANCE_O3', category: 'compiler', impact: 'O3 kernel build' },
]);

export function parseKernelConfigText(text) {
  const options = {};
  for (const line of String(text ?? '').split('\n')) {
    const m = /^(CONFIG_\S+)=(y|m|n|".*"|0x[0-9a-f]+|\d+)$/i.exec(line.trim());
    if (m) options[m[1]] = m[2];
  }
  return options;
}

export function detectPreemptionModel(config = {}) {
  if (config.CONFIG_PREEMPT_RT === 'y') return PREEMPTION_MODELS.find(p => p.id === 'rt');
  if (config.CONFIG_PREEMPT === 'y') return PREEMPTION_MODELS.find(p => p.id === 'full');
  if (config.CONFIG_PREEMPT_VOLUNTARY === 'y') return PREEMPTION_MODELS.find(p => p.id === 'voluntary');
  if (config.CONFIG_PREEMPT_NONE === 'y') return PREEMPTION_MODELS.find(p => p.id === 'none');
  return null;
}

export function recommendPreemption({ workload = 'desktop', current = null } = {}) {
  if (workload === 'audio') return PREEMPTION_MODELS.find(p => p.id === 'rt');
  if (workload === 'desktop') return PREEMPTION_MODELS.find(p => p.id === 'full');
  if (workload === 'server') return PREEMPTION_MODELS.find(p => p.id === 'none');
  return current ?? PREEMPTION_MODELS.find(p => p.id === 'voluntary');
}

export function generateKernelConfigDiff(targetId = 'full', current = {}) {
  const target = PREEMPTION_MODELS.find(p => p.id === targetId);
  if (!target) return { lines: [], note: 'Unknown preemption target' };
  const lines = [
    '# PMM suggested .config diff — custom kernel build only',
    'CONFIG_PREEMPT_NONE=n',
    'CONFIG_PREEMPT_VOLUNTARY=n',
    'CONFIG_PREEMPT=n',
    'CONFIG_PREEMPT_RT=n',
    `${target.config}=y`,
  ];
  const currentModel = detectPreemptionModel(current);
  return {
    lines,
    current: currentModel?.id ?? 'unknown',
    target: targetId,
    note: 'Apply when building a custom kernel; distro kernels cannot switch preemption at runtime.',
  };
}

export function validateSchedulerValue(tunable, value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  if (tunable.unit === 'bool') {
    if (n !== 0 && n !== 1) return null;
    return n;
  }
  if (n < tunable.min || n > tunable.max) return null;
  return Math.round(n);
}

export function planKconfigTuneIteration(history = [], candidates = KCONFIG_TUNE_CANDIDATES) {
  const tried = new Set((history ?? []).map(h => h.candidateKey));
  const next = candidates.find(c => !tried.has(c.key)) ?? candidates[0];
  const best = [...(history ?? [])].sort((a, b) => (b.score ?? 0) - (a.score ?? 0))[0] ?? null;
  return {
    next,
    best,
    iteration: (history?.length ?? 0) + 1,
    note: 'Simplified Bayesian-style loop: benchmark → record score → try next untested Kconfig candidate.',
  };
}