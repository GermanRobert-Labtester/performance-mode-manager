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
] as const);
export type PreemptionModel = typeof PREEMPTION_MODELS[number];

type CompilerFlagEntry = { readonly flag: string; readonly gcc: string; readonly note: string };

function compilerFlag(flag: string, gcc: string, note: string): CompilerFlagEntry {
  return Object.freeze({ flag, gcc, note });
}

export const COMPILER_FLAG_GUIDE: readonly CompilerFlagEntry[] = Object.freeze([
  compilerFlag('CC_OPTIMIZE_FOR_PERFORMANCE', '-O2', 'Fedora/RHEL default — balanced.'),
  compilerFlag('CC_OPTIMIZE_FOR_PERFORMANCE_O3', '-O3', 'Higher performance, larger kernel; arch-limited on some targets.'),
  compilerFlag('CC_OPTIMIZE_FOR_SIZE', '-Os', 'Smaller image; embedded and memory-constrained systems.'),
  compilerFlag('CONFIG_CC_VERSION_TEXT', '-march=native', 'Custom builds only — CPU-specific ISA; breaks portability.'),
  compilerFlag('CONFIG_LTO_CLANG', 'LTO', 'Link-time optimization — longer builds, potential 1-3% gains.'),
  compilerFlag('CONFIG_GCC_PLUGINS', '-fipa-pta', 'Advanced IPA; custom kernel toolchain only.'),
]);

export const SCHEDULER_TUNABLES = Object.freeze([
  { key: 'sched_latency_ns', path: '/proc/sys/kernel/sched_latency_ns', min: 1_000_000, max: 40_000_000, default: 24_000_000, unit: 'ns', note: 'Target scheduling latency for CFS/EEVDF.' },
  { key: 'sched_min_granularity_ns', path: '/proc/sys/kernel/sched_min_granularity_ns', min: 1_000_000, max: 10_000_000, default: 3_000_000, unit: 'ns', note: 'Minimum time slice length.' },
  { key: 'sched_wakeup_granularity_ns', path: '/proc/sys/kernel/sched_wakeup_granularity_ns', min: 1_000_000, max: 20_000_000, default: 4_000_000, unit: 'ns', note: 'Wake-up preemption granularity.' },
  { key: 'sched_migration_cost_ns', path: '/proc/sys/kernel/sched_migration_cost_ns', min: 0, max: 500_000, default: 500_000, unit: 'ns', note: 'Cost of migrating tasks between CPUs.' },
  { key: 'sched_child_runs_first', path: '/proc/sys/kernel/sched_child_runs_first', min: 0, max: 1, default: 0, unit: 'bool', note: 'fork(): child runs before parent when 1.' },
] as const);
export type SchedulerTunable = typeof SCHEDULER_TUNABLES[number];

export const KCONFIG_TUNE_CANDIDATES = Object.freeze([
  { key: 'CONFIG_HZ_1000', category: 'timer', impact: 'lower latency, slightly higher timer overhead' },
  { key: 'CONFIG_NO_HZ_FULL', category: 'timer', impact: 'idle CPUs skip ticks — good for workstations' },
  { key: 'CONFIG_IRQ_TIME_ACCOUNTING', category: 'accounting', impact: 'finer IRQ time stats; small overhead' },
  { key: 'CONFIG_SCHED_AUTOGROUP', category: 'scheduler', impact: 'desktop session autogrouping (usually keep on)' },
  { key: 'CONFIG_CC_OPTIMIZE_FOR_PERFORMANCE_O3', category: 'compiler', impact: 'O3 kernel build' },
] as const);
export type KconfigTuneCandidate = typeof KCONFIG_TUNE_CANDIDATES[number];

export function parseKernelConfigText(text: unknown) {
  const options: Record<string, string> = {};
  for (const line of String(text ?? '').split('\n')) {
    const m = /^(CONFIG_\S+)=(y|m|n|".*"|0x[0-9a-f]+|\d+)$/i.exec(line.trim());
    if (m?.[1] && m[2]) options[m[1]] = m[2];
  }
  return options;
}

export function detectPreemptionModel(
  config: Readonly<Record<string, unknown>> = {},
): PreemptionModel | null {
  if (config.CONFIG_PREEMPT_RT === 'y') return PREEMPTION_MODELS.find(p => p.id === 'rt') ?? null;
  if (config.CONFIG_PREEMPT === 'y') return PREEMPTION_MODELS.find(p => p.id === 'full') ?? null;
  if (config.CONFIG_PREEMPT_VOLUNTARY === 'y') return PREEMPTION_MODELS.find(p => p.id === 'voluntary') ?? null;
  if (config.CONFIG_PREEMPT_NONE === 'y') return PREEMPTION_MODELS.find(p => p.id === 'none') ?? null;
  return null;
}

export function recommendPreemption({
  workload = 'desktop',
  current = null,
}: { workload?: string; current?: PreemptionModel | null } = {}): PreemptionModel | null {
  if (workload === 'audio') return PREEMPTION_MODELS.find(p => p.id === 'rt') ?? null;
  if (workload === 'desktop') return PREEMPTION_MODELS.find(p => p.id === 'full') ?? null;
  if (workload === 'server') return PREEMPTION_MODELS.find(p => p.id === 'none') ?? null;
  return current ?? PREEMPTION_MODELS.find(p => p.id === 'voluntary') ?? null;
}

export function generateKernelConfigDiff(
  targetId: string = 'full',
  current: Readonly<Record<string, unknown>> = {},
) {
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

export function validateSchedulerValue(tunable: SchedulerTunable, value: unknown): number | null {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  if (tunable.unit === 'bool') {
    if (n !== 0 && n !== 1) return null;
    return n;
  }
  if (n < tunable.min || n > tunable.max) return null;
  return Math.round(n);
}

export interface KconfigTuneHistory {
  candidateKey: string;
  score?: number | null;
}

export function planKconfigTuneIteration(
  history: readonly KconfigTuneHistory[] = [],
  candidates: readonly KconfigTuneCandidate[] = KCONFIG_TUNE_CANDIDATES,
) {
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
