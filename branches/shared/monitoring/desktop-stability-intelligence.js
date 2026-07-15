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

export function parseSysctlValue(raw) {
  const text = String(raw ?? '').trim();
  if (text === '0' || text === '1') return Number.parseInt(text, 10);
  const n = Number.parseInt(text, 10);
  return Number.isFinite(n) ? n : text;
}

export function recommendWatchdogProfile(workload = 'desktop') {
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

export function parseOomJournalLine(line) {
  const text = String(line ?? '');
  const killedFmt = /Killed process (\d+) \(([^)]+)\)/.exec(text);
  if (killedFmt) {
    return {
      pid: Number.parseInt(killedFmt[1], 10),
      comm: killedFmt[2],
      raw: text.slice(0, 200),
    };
  }
  const oomKill = /oom-kill:.*task_mem=(\d+).*process=(\d+).*comm=([^\s]+)/.exec(text);
  if (oomKill) {
    return {
      pid: Number.parseInt(oomKill[2], 10),
      comm: oomKill[3],
      raw: text.slice(0, 200),
    };
  }
  return null;
}

export function parseHungTaskLine(line) {
  const text = String(line ?? '');
  const blocked = /task ([^:]+):(\d+) blocked for more than (\d+) seconds/.exec(text);
  if (!blocked) return null;
  return {
    comm: blocked[1].trim(),
    pid: Number.parseInt(blocked[2], 10),
    seconds: Number.parseInt(blocked[3], 10),
    raw: text.slice(0, 240),
  };
}

export function parseKdumpStatus(text) {
  const raw = String(text ?? '');
  const operational = /operational/i.test(raw) || /ready to kdump/i.test(raw);
  return {
    operational,
    raw: raw.trim().split('\n').slice(0, 8).join('\n'),
  };
}

export function parseProcIonice(pid, ioPriority) {
  const n = Number.parseInt(ioPriority, 10);
  if (!Number.isFinite(n)) return { class: null, level: null };
  const cls = (n >> 13) & 0xff;
  const level = n & 0xff;
  const classNames = { 0: 'None', 1: 'Real-Time', 2: 'Best-Effort', 3: 'Idle' };
  return { class: cls, className: classNames[cls] ?? 'unknown', level, raw: n };
}

export function ioniceFromNice(nice) {
  const n = Number.parseInt(nice, 10);
  if (!Number.isFinite(n)) return null;
  return Math.min(7, Math.max(0, Math.floor((n + 20) / 5)));
}

export function matchPriorityRule(comm = '') {
  const name = String(comm);
  for (const rule of PRIORITY_RULES) {
    if (rule.match.test(name)) return rule;
  }
  return null;
}

export function analyzeProcessPriorities(processes = []) {
  return processes.map(proc => {
    const rule = matchPriorityRule(proc.name ?? proc.comm);
    const ionice = parseProcIonice(proc.pid, proc.ioPriority);
    const mismatch = rule && (
      (Number.isFinite(proc.nice) && proc.nice !== rule.nice)
      || (ionice.class != null && rule.ioniceClass != null && ionice.class !== rule.ioniceClass)
    );
    return { ...proc, rule, ionice, mismatch };
  }).filter(row => row.rule || row.mismatch);
}

export function parseCpuidleStates(states = []) {
  const total = states.reduce((sum, s) => sum + (s.timeUs ?? 0), 0) || 1;
  return states.map(s => ({
    ...s,
    residencyPct: ((s.timeUs ?? 0) / total) * 100,
  })).sort((a, b) => b.residencyPct - a.residencyPct);
}

export function analyzeCstateGap(states = []) {
  const deep = states.find(s => /C[6-9]|C10/i.test(s.name ?? ''));
  const shallow = states.find(s => /C[0-2]/i.test(s.name ?? ''));
  const deepPct = deep?.residencyPct ?? 0;
  const issues = [];
  if (deepPct < 50 && shallow) {
    issues.push(`Deep C-state ${deep?.name ?? 'C6+'} only ${deepPct.toFixed(1)}% — macOS-like idle often >90% on same silicon.`);
  }
  return { deepPct, issues, deepState: deep?.name ?? null };
}

export function rankWakeupSources(interrupts = []) {
  return [...interrupts]
    .filter(row => Number.isFinite(row.delta))
    .sort((a, b) => b.delta - a.delta)
    .slice(0, 12);
}

export function detectPowerDaemonConflicts(services = []) {
  const active = POWER_DAEMONS.filter(d => services.some(s => s.name === d.name && s.active));
  const conflicts = [];
  for (const daemon of active) {
    for (const other of daemon.conflicts) {
      if (active.some(a => a.name === other)) {
        conflicts.push({ a: daemon.name, b: other, note: `${daemon.name} and ${other} both active — pick one power stack.` });
      }
    }
  }
  return { active: active.map(d => d.name), conflicts };
}

export function parseSystemConfWatchdog(text) {
  const raw = String(text ?? '');
  const pick = key => {
    const m = new RegExp(`^#?\\s*${key}=(.*)$`, 'm').exec(raw);
    return m ? m[1].trim() : null;
  };
  return {
    runtimeWatchdogSec: pick('RuntimeWatchdogSec'),
    rebootWatchdogSec: pick('RebootWatchdogSec'),
  };
}

export function recommendSystemdWatchdog(workload = 'desktop') {
  if (workload === 'vm') return { runtimeWatchdogSec: '0', rebootWatchdogSec: '0', note: 'Disable hardware watchdog in VMs.' };
  return { runtimeWatchdogSec: '30s', rebootWatchdogSec: '10min', note: 'sp5100_tco on AMD — systemd petting every 30s.' };
}