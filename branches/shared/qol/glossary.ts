// Typed inline kernel parameter / sysctl glossary (bundled data).

export interface GlossaryEntry {
  readonly title: string;
  readonly description: string;
  readonly safeRange: string;
  readonly distroDefault: string;
  readonly docUrl: string;
}

export const GLOSSARY: Readonly<Record<string, GlossaryEntry>> = Object.freeze({
  'vm.swappiness': {
    title: 'Swappiness',
    description: 'Controls tendency to swap anonymous memory vs drop cache. Lower = prefer RAM.',
    safeRange: '0–100',
    distroDefault: '60',
    docUrl: 'https://docs.kernel.org/admin-guide/sysctl/vm.html',
  },
  'vm.vfs_cache_pressure': {
    title: 'VFS cache pressure',
    description: 'How aggressively the kernel reclaims dentry/inode cache.',
    safeRange: '0–500',
    distroDefault: '100',
    docUrl: 'https://docs.kernel.org/admin-guide/sysctl/vm.html',
  },
  'net.core.rmem_max': {
    title: 'Max receive socket buffer',
    description: 'Upper bound for TCP/UDP receive buffer sizes.',
    safeRange: '212992–134217728',
    distroDefault: '212992',
    docUrl: 'https://docs.kernel.org/networking/ip-sysctl.html',
  },
  'kernel.sched_migration_cost_ns': {
    title: 'Scheduler migration cost',
    description: 'Estimated cost of migrating a task between CPUs (nanoseconds).',
    safeRange: '0–5000000',
    distroDefault: '500000',
    docUrl: 'https://docs.kernel.org/scheduler/sched-design-CFS.html',
  },
  'zram-generator.service': {
    title: 'Zram generator',
    description: 'Systemd unit that configures compressed swap devices at boot.',
    safeRange: 'active/inactive',
    distroDefault: 'inactive',
    docUrl: 'https://fedoraproject.org/wiki/ZRAM',
  },
  'vm.dirty_ratio': {
    title: 'Dirty ratio',
    description: 'Percentage of system memory that can be filled with dirty pages before processes are forced to write out dirty data.',
    safeRange: '5–40',
    distroDefault: '20',
    docUrl: 'https://docs.kernel.org/admin-guide/sysctl/vm.html',
  },
  'vm.dirty_background_ratio': {
    title: 'Dirty background ratio',
    description: 'Percentage of system memory at which background writeback of dirty pages starts.',
    safeRange: '1–20',
    distroDefault: '10',
    docUrl: 'https://docs.kernel.org/admin-guide/sysctl/vm.html',
  },
  'kernel.nmi_watchdog': {
    title: 'NMI watchdog',
    description: 'Enables the NMI watchdog which detects hard lockups. Costs a small amount of performance.',
    safeRange: '0–1',
    distroDefault: '1',
    docUrl: 'https://docs.kernel.org/admin-guide/sysctl/kernel.html',
  },
  'net.ipv4.tcp_congestion_control': {
    title: 'TCP congestion control',
    description: 'Algorithm used for TCP congestion control (e.g. cubic, bbr, reno).',
    safeRange: 'cubic|bbr|reno|vegas',
    distroDefault: 'cubic',
    docUrl: 'https://docs.kernel.org/networking/ip-sysctl.html',
  },
  'kernel.sched_autogroup_enabled': {
    title: 'Autogroup scheduling',
    description: 'Automatically groups tasks by TTY session for fairer desktop interactivity.',
    safeRange: '0–1',
    distroDefault: '1',
    docUrl: 'https://docs.kernel.org/scheduler/sched-design-CFS.html',
  },
  'transparent_hugepage': {
    title: 'Transparent Huge Pages',
    description: 'THP mode (always/madvise/never). Aggressive THP can hurt latency-sensitive workloads.',
    safeRange: 'always|madvise|never',
    distroDefault: 'madvise',
    docUrl: 'https://docs.kernel.org/admin-guide/mm/transhuge.html',
  },
  'energy_performance_preference': {
    title: 'Energy Performance Preference (EPP)',
    description: 'Hints the CPU P-state driver toward power vs performance (power, balance_power, balance_performance, performance).',
    safeRange: 'power|balance_power|balance_performance|performance',
    distroDefault: 'balance_performance',
    docUrl: 'https://docs.kernel.org/admin-guide/pm/intel_pstate.html',
  },
});

export function lookupGlossary(key: string): GlossaryEntry | null {
  return GLOSSARY[key] ?? null;
}

export function formatTooltip(key: string, { currentValue, recommended, reason }: {
  readonly currentValue?: unknown;
  readonly recommended?: unknown;
  readonly reason?: unknown;
} = {}) {
  const entry = lookupGlossary(key);
  if (!entry) return { key, available: false };
  return {
    key,
    available: true,
    title: entry.title,
    description: entry.description,
    safeRange: entry.safeRange,
    distroDefault: entry.distroDefault,
    currentValue: currentValue ?? 'unknown',
    recommended: recommended ?? null,
    reason: reason ?? null,
    docUrl: entry.docUrl,
    text: [
      entry.title,
      entry.description,
      `Safe range: ${entry.safeRange}`,
      `Distro default: ${entry.distroDefault}`,
      currentValue != null ? `Current: ${currentValue}` : null,
      recommended != null ? `Recommended: ${recommended}` : null,
      reason ? `Why: ${reason}` : null,
      entry.docUrl,
    ].filter(Boolean).join('\n'),
  };
}

export function searchGlossary(query: unknown) {
  const q = String(query ?? '').toLowerCase();
  return Object.entries(GLOSSARY)
    .filter(([key, e]) => key.includes(q) || e.title.toLowerCase().includes(q) || e.description.toLowerCase().includes(q))
    .map(([key, entry]) => ({ key, ...entry }));
}

export default { GLOSSARY, lookupGlossary, formatTooltip, searchGlossary };
