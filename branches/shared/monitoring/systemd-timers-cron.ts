// Systemd timer and cron parsing helpers.

import type { SystemdTimerRow } from './systemd-intelligence.js';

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
export function parseSystemdTimers(text: unknown): SystemdTimerRow[] {
  const timers: SystemdTimerRow[] = [];
  for (const line of String(text ?? '').trim().split('\n').slice(1)) {
    const cols = line.trim().split(/\s{2,}/);
    if (cols.length < 2) continue;
    timers.push({
      next: cols[0] ?? null,
      left: cols[1] ?? null,
      last: cols[2] ?? null,
      passed: cols[3] ?? null,
      unit: cols[cols.length - 1] ?? null,
    });
  }
  return timers;
}

export function analyzeTimerCollisions(timers: readonly SystemdTimerRow[] = []) {
  const byMinute = new Map<string, Array<string | null>>();
  for (const timer of timers) {
    const key = timer.next ?? timer.left ?? 'unknown';
    const units = byMinute.get(key);
    const unit = timer.unit ?? null;
    if (units) units.push(unit);
    else byMinute.set(key, [unit]);
  }
  const collisions: Array<{ slot: string; units: Array<string | null>; count: number }> = [];
  for (const [slot, units] of byMinute.entries()) {
    if (units.length > 1) collisions.push({ slot, units, count: units.length });
  }
  collisions.sort((a, b) => b.count - a.count);
  return {
    collisions,
    suggestions: collisions.length
      ? ['Add RandomizedDelaySec= to stagger timers that fire at the same calendar point.']
      : [],
  };
}

export interface TimerRunSummary {
  readonly unit: string;
  runs: number;
  failures: number;
  lastStatus: string | null;
}

export function parseJournalTimerRuns(text: unknown): TimerRunSummary[] {
  const runs: Array<{ unit: string; status: string }> = [];
  for (const line of String(text ?? '').split('\n')) {
    const match = /(\S+\.timer).*?(started|finished|failed|Succeeded|Failed)/i.exec(line);
    if (!match) continue;
    runs.push({ unit: match[1], status: match[2] });
  }
  const byUnit = new Map<string, TimerRunSummary>();
  for (const run of runs) {
    const row = byUnit.get(run.unit) ?? { unit: run.unit, runs: 0, failures: 0, lastStatus: null };
    row.runs += 1;
    if (/fail/i.test(run.status)) row.failures += 1;
    row.lastStatus = run.status;
    byUnit.set(run.unit, row);
  }
  return [...byUnit.values()].sort((a, b) => b.failures - a.failures || b.runs - a.runs);
}

export const CRON_FIELD = /^(\*|\*\/\d+|\d+(-\d+)?(,\d+(-\d+)?)*|\d+)$/;
export const CRON_USER = /^[a-z_][a-z0-9_-]{0,31}$/i;
export const CRON_DOW_NAMES = Object.freeze(['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const);

export interface CronFields {
  minute: string;
  hour: string;
  dayOfMonth: string;
  month: string;
  dayOfWeek: string;
  user: string | null;
}

export interface CronEntry {
  id: string;
  source: string;
  schedule: string;
  command: string;
  user: string | null;
  special: boolean;
  fields?: CronFields;
}

export function cronSourceHasUserField(source: unknown): boolean {
  const s = String(source ?? '');
  return s.startsWith('/etc/crontab') || s.includes('/cron.d/');
}

export function padCronPart(value: string | null | undefined): string | null | undefined {
  if (value == null || value === '*' || /[*/,-]/.test(value)) return value;
  return String(value).padStart(2, '0');
}

export function cronTimeToSystemd(hour: string, minute: string): string {
  if (String(minute).startsWith('*/')) {
    const step = String(minute).slice(2);
    const h = hour === '*' ? '*' : padCronPart(hour);
    return `${h}:0/${step}:00`;
  }
  return `${padCronPart(hour)}:${padCronPart(minute)}:00`;
}


export {
  parseCronFields,
  parseCronLine,
  cronScheduleToOnCalendar,
  buildCronMigrationUnits,
  detectMacFromFiles,
  parseAppArmorStatus,
  parseCriticalChain,
  type AppArmorStatusRow,
} from './systemd-cron.js';
