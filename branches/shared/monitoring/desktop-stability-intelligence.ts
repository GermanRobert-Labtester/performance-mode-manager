// Watchdog, OOM, panic/kdump, hung tasks, scheduler presets, priorities, C-states, power conflicts.

export const WATCHDOG_SYSCTLS = Object.freeze([
  { key: 'watchdog', path: '/proc/sys/kernel/watchdog', type: 'bool', desktop: 1, vm: 1 },
  { key: 'softlockup_panic', path: '/proc/sys/kernel/softlockup_panic', type: 'bool', desktop: 1, vm: 0 },
  { key: 'nmi_watchdog', path: '/proc/sys/kernel/nmi_watchdog', type: 'bool', desktop: 1, vm: 0 },
  { key: 'watchdog_thresh', path: '/proc/sys/kernel/watchdog_thresh', type: 'int', desktop: 10, vm: 30 },
  { key: 'hung_task_timeout_secs', path: '/proc/sys/kernel/hung_task_timeout_secs', type: 'int', desktop: 120, vm: 120 },
]);

export const PANIC_SYSCTLS = Object.freeze([
  { key: 'panic', path: '/proc/sys/kernel/panic', type: 'int', note: 'Seconds before reboot after panic (0=halt).' },
  { key: 'panic_on_oops', path: '/proc/sys/kernel/panic_on_oops', type: 'bool' },
  { key: 'panic_on_warn', path: '/proc/sys/kernel/panic_on_warn', type: 'bool' },
  { key: 'unknown_nmi_panic', path: '/proc/sys/kernel/unknown_nmi_panic', type: 'bool' },
]);

export const SCHEDULER_PRESETS = Object.freeze({
  balanced: {
    label: 'Balanced',
    values: {
      sched_latency_ns: 24_000_000,
      sched_min_granularity_ns: 3_000_000,
      sched_wakeup_granularity_ns: 4_000_000,
      sched_migration_cost_ns: 500_000,
    },
  },
  'zen-desktop': {
    label: 'Zen Desktop',
    values: {
      sched_latency_ns: 12_000_000,
      sched_min_granularity_ns: 1_500_000,
      sched_wakeup_granularity_ns: 2_000_000,
      sched_migration_cost_ns: 200_000,
    },
  },
  'server-throughput': {
    label: 'Server Throughput',
    values: {
      sched_latency_ns: 36_000_000,
      sched_min_granularity_ns: 6_000_000,
      sched_wakeup_granularity_ns: 8_000_000,
      sched_migration_cost_ns: 500_000,
    },
  },
});
export type SchedulerPresetId = keyof typeof SCHEDULER_PRESETS;

export const PRIORITY_RULES = Object.freeze([
  { match: /kwin_wayland|kwin_x11|kwin/i, nice: -10, ioniceClass: 2, ioniceLevel: 0, label: 'Compositor' },
  { match: /pipewire|wireplumber|jack/i, nice: -10, ioniceClass: 2, ioniceLevel: 0, label: 'Audio' },
  { match: /chrome|chromium|firefox|electron/i, nice: 5, ioniceClass: 2, ioniceLevel: 5, label: 'Browser' },
  { match: /dnf|packagekit|flatpak/i, nice: 10, ioniceClass: 3, ioniceLevel: 7, label: 'Package manager' },
  { match: /make|ninja|gcc|g\+\+|rustc|cargo/i, nice: 5, ioniceClass: 2, ioniceLevel: 6, label: 'Compile' },
  { match: /tracker|baloo|updatedb|locate/i, nice: 15, ioniceClass: 3, ioniceLevel: 7, label: 'Indexer' },
]);

export const POWER_DAEMONS = Object.freeze([
  { name: 'tlp', service: 'tlp.service', conflicts: ['auto-cpufreq', 'power-profiles-daemon'] },
  { name: 'auto-cpufreq', service: 'auto-cpufreq.service', conflicts: ['tlp', 'power-profiles-daemon'] },
  { name: 'power-profiles-daemon', service: 'power-profiles-daemon.service', conflicts: ['tlp', 'auto-cpufreq'] },
  { name: 'tuned', service: 'tuned.service', conflicts: ['tlp'] },
]);

export function parseSysctlValue(raw: unknown): number | string {
  const text = String(raw ?? '').trim();
  if (text === '0' || text === '1') return Number.parseInt(text, 10);
  const n = Number.parseInt(text, 10);
  return Number.isFinite(n) ? n : text;
}

export function recommendWatchdogProfile(workload: string = 'desktop') {
  const vm = workload === 'vm' || workload === 'server';
  return WATCHDOG_SYSCTLS.map(row => ({
    key: row.key,
    recommended: vm ? row.vm : row.desktop,
    reason: row.key === 'softlockup_panic' && vm
      ? 'VMs may spuriously trip soft lockup — keep panic off.'
      : row.key === 'softlockup_panic'
        ? 'Desktop: reboot on soft lockup instead of hanging on driver deadlocks (i2c timeouts).'
        : null,
  }));
}

export interface OomJournalEvent {
  pid: number;
  comm: string;
  raw: string;
}

export function parseOomJournalLine(line: unknown): OomJournalEvent | null {
  const text = String(line ?? '');
  const killedFmt = /Killed process (\d+) \(([^)]+)\)/.exec(text);
  if (killedFmt?.[1] && killedFmt[2]) {
    return {
      pid: Number.parseInt(killedFmt[1], 10),
      comm: killedFmt[2],
      raw: text.slice(0, 200),
    };
  }
  const oomKill = /oom-kill:.*task_mem=(\d+).*process=(\d+).*comm=([^\s]+)/.exec(text);
  if (oomKill?.[2] && oomKill[3]) {
    return {
      pid: Number.parseInt(oomKill[2], 10),
      comm: oomKill[3],
      raw: text.slice(0, 200),
    };
  }
  return null;
}

export interface HungTaskEvent {
  comm: string;
  pid: number;
  seconds: number;
  raw: string;
}

export function parseHungTaskLine(line: unknown): HungTaskEvent | null {
  const text = String(line ?? '');
  const blocked = /task ([^:]+):(\d+) blocked for more than (\d+) seconds/.exec(text);
  if (!blocked?.[1] || !blocked[2] || !blocked[3]) return null;
  return {
    comm: blocked[1].trim(),
    pid: Number.parseInt(blocked[2], 10),
    seconds: Number.parseInt(blocked[3], 10),
    raw: text.slice(0, 240),
  };
}

export function parseKdumpStatus(text: unknown) {
  const raw = String(text ?? '');
  const operational = /operational/i.test(raw) || /ready to kdump/i.test(raw);
  return {
    operational,
    raw: raw.trim().split('\n').slice(0, 8).join('\n'),
  };
}

export function parseProcIonice(_pid: unknown, ioPriority: unknown) {
  const n = Number.parseInt(typeof ioPriority === 'string' ? ioPriority : '', 10);
  if (!Number.isFinite(n)) return { class: null, level: null };
  const cls = (n >> 13) & 0xff;
  const level = n & 0xff;
  const classNames = ['None', 'Real-Time', 'Best-Effort', 'Idle'] as const;
  return { class: cls, className: classNames[cls] ?? 'unknown', level, raw: n };
}

export function parseIoniceCommandOutput(text: unknown) {
  const raw = String(text ?? '').trim();
  const match = /^(none|real[- ]?time|best-effort|idle):?(?:\s+prio\s+(\d+))?/i.exec(raw);
  const classLabel = match?.[1]?.toLowerCase();
  const classId = classLabel === 'real-time' || classLabel === 'realtime' ? 1
    : classLabel === 'best-effort' ? 2
      : classLabel === 'idle' ? 3
        : classLabel === 'none' ? 0 : null;
  if (classId == null) return { class: null, level: null, raw: null };
  const parsedLevel = Number.parseInt(match?.[2] ?? '0', 10);
  const level = Number.isFinite(parsedLevel) ? Math.min(7, Math.max(0, parsedLevel)) : 0;
  return parseProcIonice(null, String((classId << 13) | level));
}

export function ioniceFromNice(nice: unknown): number | null {
  const n = Number.parseInt(typeof nice === 'number' || typeof nice === 'string' ? String(nice) : '', 10);
  if (!Number.isFinite(n)) return null;
  return Math.min(7, Math.max(0, Math.floor((n + 20) / 5)));
}

export function matchPriorityRule(comm: unknown = '') {
  const name = String(comm);
  for (const rule of PRIORITY_RULES) {
    if (rule.match.test(name)) return rule;
  }
  return null;
}

export interface PriorityProcess {
  pid?: unknown;
  name?: string;
  comm?: string;
  nice?: number | null;
  ioPriority?: unknown;
}


export {
  analyzeProcessPriorities,
  parseCpuidleStates,
  analyzeCstateGap,
  parseProcInterrupts,
  rankWakeupSources,
  detectPowerDaemonConflicts,
  parseSystemConfWatchdog,
  recommendSystemdWatchdog,
  classifySchedulerImplementation,
  type CpuidleStateInput,
  type CpuidleState,
  type WakeupInterrupt,
  type ProcInterrupt,
  type PowerDaemonService,
} from './desktop-stability-more.js';
