// Systemd timer visualization, watchdog coverage, and service resilience templates.

export interface SystemdTimerRow {
  unit: string;
  next: string;
  left: string;
  last: string;
  missed: boolean;
}

const TIMER_COLUMNS = ['NEXT', 'LEFT', 'LAST', 'PASSED', 'UNIT', 'ACTIVATES'] as const;
type TimerColumn = typeof TIMER_COLUMNS[number];

function timerColumnPositions(header: string): Array<{ name: TimerColumn; index: number }> {
  return TIMER_COLUMNS
    .map(name => ({ name, index: header.indexOf(name) }))
    .filter(column => column.index >= 0)
    .sort((a, b) => a.index - b.index);
}

function timerColumnValues(
  line: string,
  positions: ReadonlyArray<{ name: TimerColumn; index: number }>,
): Partial<Record<TimerColumn, string>> {
  const values: Partial<Record<TimerColumn, string>> = {};
  positions.forEach((column, index) => {
    const end = positions[index + 1]?.index ?? line.length;
    values[column.name] = line.slice(column.index, end).trim();
  });
  return values;
}

function parseTimersFromColumns(
  lines: readonly string[],
  startIndex: number,
  positions: ReadonlyArray<{ name: TimerColumn; index: number }>,
): SystemdTimerRow[] {
  const timers: SystemdTimerRow[] = [];
  for (const line of lines.slice(startIndex)) {
    if (!line.trim() || /^\s*\d+\s+timers?\s+listed/i.test(line)) continue;
    const values = timerColumnValues(line, positions);
    const unit = values.UNIT ?? '';
    if (!unit.endsWith('.timer')) continue;
    const next = values.NEXT || 'n/a';
    const left = values.LEFT || 'n/a';
    const last = values.LAST || 'n/a';
    timers.push({ unit, next, left, last, missed: next === 'n/a' && last !== 'n/a' });
  }
  return timers;
}

function parseTimersFallback(lines: readonly string[]): SystemdTimerRow[] {
  const timers: SystemdTimerRow[] = [];
  for (const line of lines) {
    const match = /^\s*(\S+\.timer)\s+(\S+)\s+(\S+)\s+(\S+)/.exec(line.trim());
    if (!match?.[1] || !match[2] || !match[3] || !match[4]) continue;
    timers.push({
      unit: match[1],
      next: match[2],
      left: match[3],
      last: match[4],
      missed: match[2] === 'n/a' && match[4] !== 'n/a',
    });
  }
  return timers;
}

export function parseSystemdTimerList(text: unknown): SystemdTimerRow[] {
  const lines = String(text ?? '').split('\n');
  const headerIndex = lines.findIndex(line => /\bUNIT\b/.test(line) && /\b(?:NEXT|LEFT|LAST)\b/.test(line));
  const positions = headerIndex >= 0 ? timerColumnPositions(lines[headerIndex] ?? '') : [];
  if (positions.some(column => column.name === 'UNIT')) {
    return parseTimersFromColumns(lines, headerIndex + 1, positions);
  }
  return parseTimersFallback(lines);
}

export function detectMissedTimerRuns(timers: readonly SystemdTimerRow[] = []): SystemdTimerRow[] {
  return timers.filter(t => t.missed || (t.next === 'n/a' && t.last !== 'n/a'));
}

export interface WatchdogUnit {
  name: string;
  watchdogSec?: number | null;
  runtimeWatchdogSec?: number | null;
  longRunning?: boolean;
}

export function analyzeWatchdogCoverage(units: readonly WatchdogUnit[] = []) {
  const withWatchdog: WatchdogUnit[] = [];
  const without: WatchdogUnit[] = [];
  for (const u of units) {
    if ((u.watchdogSec ?? 0) > 0 || (u.runtimeWatchdogSec ?? 0) > 0) withWatchdog.push(u);
    else if (u.longRunning) without.push(u);
  }
  return {
    covered: withWatchdog.length,
    uncovered: without.length,
    coveragePercent: units.length ? Math.round((withWatchdog.length / units.length) * 100) : 0,
    uncoveredUnits: without.slice(0, 10).map(u => u.name),
  };
}

export const RESILIENCE_TEMPLATES = Object.freeze({
  daemon: {
    Restart: 'on-failure',
    RestartSec: '5s',
    WatchdogSec: '30s',
    StartLimitBurst: 5,
    StartLimitIntervalSec: 300,
  },
  oneshot: {
    Restart: 'no',
    RemainAfterExit: 'yes',
  },
  socketActivated: {
    Restart: 'on-failure',
    SocketActivation: true,
  },
});
export type ResilienceTemplateType = keyof typeof RESILIENCE_TEMPLATES;

export function suggestServiceResilience(
  unitName: string = '',
  unitType: ResilienceTemplateType = 'daemon',
) {
  const template = RESILIENCE_TEMPLATES[unitType];
  const dropin = Object.entries(template)
    .filter(([k]) => k !== 'SocketActivation')
    .map(([k, v]) => `${k}=${v}`)
    .join('\n');
  return {
    unit: unitName,
    unitType,
    template,
    dropinPreview: `[Service]\n${dropin}`,
    socketActivation: 'SocketActivation' in template ? template.SocketActivation : false,
    confidence: 0.8,
    sideEffects: ['Watchdog requires daemon sd_notify support'],
  };
}

function systemdDurationSeconds(value: string | null): number {
  if (!value || value === 'infinity') return 0;
  const units: Readonly<Record<string, number>> = {
    us: 1 / 1_000_000,
    ms: 1 / 1_000,
    s: 1,
    min: 60,
    h: 3_600,
    d: 86_400,
  };
  let total = 0;
  let matched = false;
  for (const match of value.matchAll(/(\d+(?:\.\d+)?)\s*(us|ms|s|min|h|d)\b/g)) {
    const amount = Number(match[1]);
    const multiplier = match[2] ? units[match[2]] : undefined;
    if (!Number.isFinite(amount) || multiplier === undefined) continue;
    total += amount * multiplier;
    matched = true;
  }
  if (matched) return total;
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : 0;
}

export function parseUnitWatchdogProps(text: unknown) {
  const raw = String(text ?? '');
  const runtime = /RuntimeWatchdogU?Sec=(.+)$/m.exec(raw)?.[1]?.trim() ?? null;
  const reboot = /RebootWatchdogU?Sec=(.+)$/m.exec(raw)?.[1]?.trim() ?? null;
  const restart = /Restart=(\S+)/.exec(raw)?.[1] ?? null;
  const restartSec = /RestartU?Sec=(.+)$/m.exec(raw)?.[1]?.trim() ?? null;
  const watchdogSecRaw = /^WatchdogU?Sec=(.+)$/m.exec(raw)?.[1]?.trim() ?? null;
  return {
    runtimeWatchdogSec: systemdDurationSeconds(runtime),
    rebootWatchdogSec: systemdDurationSeconds(reboot),
    restart,
    restartSec,
    watchdogSec: systemdDurationSeconds(watchdogSecRaw),
  };
}

export interface FailedUnitRow {
  unit: string;
  load: string;
  active: string | null;
  sub: string | null;
  description: string;
}

export function parseFailedUnits(text: unknown): FailedUnitRow[] {
  const units: FailedUnitRow[] = [];
  for (const line of String(text ?? '').split('\n').slice(1)) {
    const cols = line.trim().split(/\s+/);
    if (cols.length < 2 || cols[0] === 'UNIT') continue;
    const unit = cols[0];
    const load = cols[1];
    if (!unit || !load) continue;
    units.push({ unit, load, active: cols[2] ?? null, sub: cols[3] ?? null, description: cols.slice(4).join(' ') });
  }
  return units;
}

export function parseJournalDiskUsage(text: unknown) {
  const archived = /Archived and active journals take up (\S+) in the file system/.exec(String(text ?? ''));
  return {
    usage: archived?.[1] ?? null,
    suggestion: archived ? 'Tune SystemMaxUse in /etc/systemd/journald.conf if disk pressure is high.' : null,
  };
}

export interface SocketCandidateService {
  name: string;
  active: boolean;
  socketActivated?: boolean;
}

export function findSocketActivationCandidates(services: readonly SocketCandidateService[] = []) {
  return services
    .filter(s => s.active && !s.socketActivated && /ssh|cups|nginx|apache|docker/i.test(s.name))
    .slice(0, 5)
    .map(s => ({
      service: s.name,
      socketUnit: `${s.name.replace(/\.service$/, '')}.socket`,
      benefit: 'Start on first connection — reduces boot-time work.',
    }));
}
