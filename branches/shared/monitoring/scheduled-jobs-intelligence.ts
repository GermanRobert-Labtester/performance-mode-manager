// Cron vs systemd timer audit and job success verification.

export interface CronEntry {
  schedule: string;
  command: string;
  source: string;
}

export interface TimerEntry {
  unit?: string;
}

export type JobOverlap =
  | { type: 'duplicate'; cron: CronEntry; timer: string }
  | { type: 'possible-duplicate'; cron: CronEntry; hint: string };

export function parseCrontabEntries(text: unknown, source = 'user'): CronEntry[] {
  const entries: CronEntry[] = [];
  for (const line of String(text ?? '').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const m = /^(\S+\s+\S+\s+\S+\s+\S+\s+\S+)\s+(.+)$/.exec(trimmed);
    if (m?.[1] && m[2]) entries.push({ schedule: m[1], command: m[2], source });
  }
  return entries;
}

export function detectJobOverlap({
  cron = [],
  timers = [],
}: { cron?: readonly CronEntry[]; timers?: readonly TimerEntry[] } = {}) {
  const overlaps: JobOverlap[] = [];
  const timerCommands = new Set(timers.flatMap((timer) => {
    const command = timer.unit?.replace(/\.timer$/, '');
    return command ? [command] : [];
  }));
  for (const entry of cron) {
    const commandBase = entry.command.split(/\s+/)[0] ?? '';
    for (const timer of timers) {
      if (timer.unit && entry.command.includes(timer.unit.replace('.timer', ''))) {
        overlaps.push({ type: 'duplicate', cron: entry, timer: timer.unit });
      }
    }
    if (timerCommands.has(commandBase)) overlaps.push({ type: 'possible-duplicate', cron: entry, hint: commandBase });
  }
  return overlaps;
}

export function suggestCronMigration(cronEntry: CronEntry) {
  return {
    from: cronEntry,
    suggestedTimer: `${cronEntry.command.split(/\s+/)[0].replace(/[^\w-]/g, '')}.timer`,
    onCalendar: 'map-from-cron-schedule',
    confidence: 0.65,
    benefits: ['Journal logging', 'dependency control', 'missed-run visibility'],
  };
}

export function verifyTimerJobSuccess({
  lastStatus,
  durationMs,
  historicalDurations = [],
}: {
  lastStatus?: number | null;
  durationMs?: number;
  historicalDurations?: readonly number[];
} = {}) {
  const failed = lastStatus != null && lastStatus !== 0;
  let slow = false;
  if (historicalDurations.length >= 3 && typeof durationMs === 'number' && Number.isFinite(durationMs)) {
    const sorted = [...historicalDurations].sort((a, b) => a - b);
    const p90 = sorted[Math.floor(sorted.length * 0.9)];
    slow = p90 !== undefined && durationMs > p90 * 1.5;
  }
  return {
    success: !failed,
    failed,
    slow,
    durationMs,
    level: failed ? 'critical' : slow ? 'warning' : 'ok',
  };
}
