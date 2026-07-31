// Process priority, c-state, and watchdog helpers.

import {
  POWER_DAEMONS,
  matchPriorityRule,
  parseProcIonice,
  type PriorityProcess,
} from './desktop-stability-intelligence.js';

type UnknownRecord = Record<string, unknown>;
function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function finiteNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string' || value.trim() === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}
function integerValue(value: unknown): number | null {
  if (typeof value === 'number') return Number.isSafeInteger(value) ? value : null;
  if (typeof value !== 'string' || !/^-?\d+$/.test(value.trim())) return null;
  const number = Number.parseInt(value, 10);
  return Number.isSafeInteger(number) ? number : null;
}
export function analyzeProcessPriorities<T extends PriorityProcess>(processes: readonly T[] = []) {
  return processes.map(proc => {
    const rule = matchPriorityRule(proc.name ?? proc.comm);
    const ionice = parseProcIonice(proc.pid, proc.ioPriority);
    const niceMismatch = typeof proc.nice === 'number'
      && Number.isFinite(proc.nice)
      && proc.nice !== rule?.nice;
    const ioniceMismatch = ionice.class != null
      && rule?.ioniceClass != null
      && ionice.class !== rule.ioniceClass;
    const mismatch = Boolean(rule) && (niceMismatch || ioniceMismatch);
    return { ...proc, rule, ionice, mismatch };
  }).filter(row => row.rule || row.mismatch);
}

export interface CpuidleStateInput {
  name: string;
  timeUs?: unknown;
}

export interface CpuidleState extends CpuidleStateInput {
  timeUs: number;
  residencyPct: number;
}

export function parseCpuidleStates(states: readonly CpuidleStateInput[] = []): CpuidleState[] {
  const normalized = states.map(state => ({
    ...state,
    timeUs: typeof state.timeUs === 'number' && Number.isFinite(state.timeUs) && state.timeUs >= 0
      ? state.timeUs
      : 0,
  }));
  const total = normalized.reduce((sum, state) => sum + state.timeUs, 0) || 1;
  return normalized.map(state => ({
    ...state,
    residencyPct: (state.timeUs / total) * 100,
  })).sort((a, b) => b.residencyPct - a.residencyPct);
}

export function analyzeCstateGap(states: readonly CpuidleState[] = []) {
  const deep = states.find(s => /C[6-9]|C10/i.test(s.name ?? ''));
  const shallow = states.find(s => /C[0-2]/i.test(s.name ?? ''));
  const deepPct = deep?.residencyPct ?? 0;
  const issues: string[] = [];
  if (deepPct < 50 && shallow) {
    issues.push(`Deep C-state ${deep?.name ?? 'C6+'} only ${deepPct.toFixed(1)}% — macOS-like idle often >90% on same silicon.`);
  }
  return { deepPct, issues, deepState: deep?.name ?? null };
}

export interface WakeupInterrupt {
  delta: number;
  [key: string]: unknown;
}

export interface ProcInterrupt extends WakeupInterrupt {
  irq: string;
  label: string;
}

export function parseProcInterrupts(text: unknown): ProcInterrupt[] {
  const lines = String(text ?? '').trim().split('\n');
  const header = lines.shift() ?? '';
  const cpuColumns = header.match(/\bCPU\d+\b/g)?.length ?? 0;
  if (cpuColumns === 0) return [];
  const interrupts: ProcInterrupt[] = [];
  for (const line of lines) {
    const columns = line.trim().split(/\s+/);
    const rawIrq = columns[0];
    if (!rawIrq || columns.length <= cpuColumns) continue;
    const counts = columns.slice(1, cpuColumns + 1).map(value => Number(value));
    if (counts.some(value => !Number.isFinite(value) || value < 0)) continue;
    const label = columns.slice(cpuColumns + 1).join(' ').trim();
    interrupts.push({
      irq: rawIrq.replace(/:$/, ''),
      label,
      delta: counts.reduce((total, value) => total + value, 0),
    });
  }
  return interrupts;
}

export function rankWakeupSources<T extends WakeupInterrupt>(interrupts: readonly T[] = []): T[] {
  return [...interrupts]
    .filter(row => Number.isFinite(row.delta))
    .sort((a, b) => b.delta - a.delta)
    .slice(0, 12);
}

export interface PowerDaemonService {
  name: string;
  active: boolean;
}

export function detectPowerDaemonConflicts(services: readonly PowerDaemonService[] = []) {
  const active = POWER_DAEMONS.filter(d => services.some(s => s.name === d.name && s.active));
  const conflicts: Array<{ a: string; b: string; note: string }> = [];
  const seen = new Set<string>();
  for (const daemon of active) {
    for (const other of daemon.conflicts) {
      if (active.some(a => a.name === other)) {
        const key = [daemon.name, other].sort().join(':');
        if (seen.has(key)) continue;
        seen.add(key);
        conflicts.push({ a: daemon.name, b: other, note: `${daemon.name} and ${other} both active — pick one power stack.` });
      }
    }
  }
  return { active: active.map(d => d.name), conflicts };
}

export function parseSystemConfWatchdog(text: unknown) {
  const raw = String(text ?? '');
  const pick = (key: string): string | null => {
    const m = new RegExp(`^#?\\s*${key}=(.*)$`, 'm').exec(raw);
    return m?.[1]?.trim() ?? null;
  };
  return {
    runtimeWatchdogSec: pick('RuntimeWatchdogSec'),
    rebootWatchdogSec: pick('RebootWatchdogSec'),
  };
}

export function recommendSystemdWatchdog(workload: string = 'desktop') {
  if (workload === 'vm') return { runtimeWatchdogSec: '0', rebootWatchdogSec: '0', note: 'Disable hardware watchdog in VMs.' };
  return { runtimeWatchdogSec: '30s', rebootWatchdogSec: '10min', note: 'sp5100_tco on AMD — systemd petting every 30s.' };
}

export function classifySchedulerImplementation(kernelRelease: unknown): 'EEVDF (6.6+)' | 'CFS' {
  const match = /^(\d+)\.(\d+)/.exec(String(kernelRelease ?? '').trim());
  const major = Number.parseInt(match?.[1] ?? '', 10);
  const minor = Number.parseInt(match?.[2] ?? '', 10);
  if (!Number.isFinite(major) || !Number.isFinite(minor)) return 'CFS';
  return major > 6 || (major === 6 && minor >= 6) ? 'EEVDF (6.6+)' : 'CFS';
}
