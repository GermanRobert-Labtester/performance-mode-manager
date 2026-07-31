// Cron parsing and migration helpers.

import {
  CRON_FIELD,
  CRON_USER,
  CRON_DOW_NAMES,
  cronSourceHasUserField,
  padCronPart,
  cronTimeToSystemd,
  type CronFields,
  type CronEntry,
} from './systemd-timers-cron.js';

type UnknownRecord = Record<string, unknown>;
export function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
export function finiteNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string' || value.trim() === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}
export function integerValue(value: unknown): number | null {
  if (typeof value === 'number') return Number.isSafeInteger(value) ? value : null;
  if (typeof value !== 'string' || !/^-?\d+$/.test(value.trim())) return null;
  const number = Number.parseInt(value, 10);
  return Number.isSafeInteger(number) ? number : null;
}
export function parseCronFields(expression: unknown): CronFields | null {
  const parts = String(expression ?? '').trim().split(/\s+/);
  if (parts.length < 5 || parts.length > 6) return null;
  const [minute, hour, dayOfMonth, month, dayOfWeek, user] = parts.length === 6
    ? [parts[1], parts[2], parts[3], parts[4], parts[5], parts[0]]
    : parts;
  if (![minute, hour, dayOfMonth, month, dayOfWeek].every(f => CRON_FIELD.test(f))) return null;
  return { minute, hour, dayOfMonth, month, dayOfWeek, user: user ?? null };
}

function parseSpecialCronLine(raw: string, source: string): CronEntry | null {
  const special = /^(@reboot|@yearly|@annually|@monthly|@weekly|@daily|@hourly)\s+(.+)$/.exec(raw);
  if (!special) return null;
  return {
    id: `${source}:${raw.slice(0, 40)}`,
    source,
    schedule: special[1],
    command: special[2].trim(),
    user: null,
    special: true,
  };
}

function resolveCronUserAndCommand(
  rest: string,
  source: string,
): { user: string | null; command: string } | null {
  if (cronSourceHasUserField(source)) {
    const split = /^(\S+)\s+(.+)$/.exec(rest);
    if (!split || !CRON_USER.test(split[1]) || /[/.]/.test(split[1])) return null;
    return { user: split[1], command: split[2].trim() };
  }
  const spoolUser = /^crontab:([^:]+):/.exec(String(source));
  if (spoolUser) return { user: spoolUser[1], command: rest };
  // Ambiguous source (tests / callers): split only when the first token is a
  // username and the remainder looks like a command path.
  const split = /^(\S+)\s+(.+)$/.exec(rest);
  const looksLikeUser = Boolean(split && CRON_USER.test(split[1]) && !/[/.]/.test(split[1]));
  const looksLikeCmd = Boolean(split && /^[/~.]/.test(split[2]));
  if (looksLikeUser && looksLikeCmd) {
    return { user: split![1], command: split![2].trim() };
  }
  return { user: null, command: rest };
}

function parseStandardCronLine(raw: string, source: string): CronEntry | null {
  // Five schedule fields, then either "user command" (system crontab / cron.d)
  // or just "command" (user crontab spool — no user column).
  const match = /^(\S+\s+\S+\s+\S+\s+\S+\s+\S+)\s+(.+)$/.exec(raw);
  if (!match) return null;
  const fields = parseCronFields(match[1]);
  if (!fields) return null;

  const resolved = resolveCronUserAndCommand(match[2].trim(), source);
  if (!resolved) return null;
  const { user, command } = resolved;
  if (!command || /[\0\n\r]/.test(command)) return null;

  return {
    id: `${source}:${fields.minute}-${fields.hour}-${command.slice(0, 24)}`,
    source,
    schedule: `${fields.minute} ${fields.hour} ${fields.dayOfMonth} ${fields.month} ${fields.dayOfWeek}`,
    command,
    user: user ?? 'root',
    special: false,
    fields,
  };
}

export function parseCronLine(line: unknown, source = 'unknown'): CronEntry | null {
  const raw = String(line ?? '').trim();
  if (!raw || raw.startsWith('#')) return null;
  return parseSpecialCronLine(raw, source) ?? parseStandardCronLine(raw, source);
}

export function cronScheduleToOnCalendar(entry: CronEntry): string {
  if (entry.special) {
    const map: Readonly<Record<string, string>> = {
      '@reboot': 'OnBootSec=5min',
      '@yearly': 'OnCalendar=yearly',
      '@annually': 'OnCalendar=yearly',
      '@monthly': 'OnCalendar=monthly',
      '@weekly': 'OnCalendar=weekly',
      '@daily': 'OnCalendar=daily',
      '@hourly': 'OnCalendar=hourly',
    };
    return map[entry.schedule] ?? 'OnCalendar=daily';
  }
  const { minute, hour, dayOfMonth, month, dayOfWeek } = entry.fields ?? {};
  if (minute == null || hour == null) return 'OnCalendar=daily';
  const time = cronTimeToSystemd(hour, minute);

  // Weekly (DOW set, DOM/month wildcards): preserve weekday.
  if (dayOfMonth === '*' && month === '*' && dayOfWeek !== '*') {
    const n = Number(dayOfWeek);
    if (Number.isFinite(n) && n >= 0 && n <= 7) {
      return `OnCalendar=${CRON_DOW_NAMES[n % 7] ?? 'Sun'} *-*-* ${time}`;
    }
  }

  // Daily / every calendar day.
  if (dayOfMonth === '*' && month === '*' && dayOfWeek === '*') {
    return `OnCalendar=*-*-* ${time}`;
  }

  // Specific month and/or day-of-month (systemd: *-MM-DD).
  const mon = month === '*' ? '*' : padCronPart(month);
  const day = dayOfMonth === '*' ? '*' : padCronPart(dayOfMonth);
  return `OnCalendar=*-${mon}-${day} ${time}`;
}

