// Coredump, SMART, package cache, and MOTD helpers.

import {
  parsedInteger,
  type CoredumpListEntry,
} from './system-health-intelligence.js';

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
export function parseCoredumpList(text: unknown) {
  const lines = String(text ?? '').trim().split('\n').slice(1);
  const entries = lines.map(line => {
    const cols = line.trim().split(/\s+/);
    if (cols.length < 5) return null;
    return {
      time: `${cols[0]} ${cols[1]}`,
      pid: cols[2],
      uid: cols[3],
      signal: cols[4],
      comm: cols.slice(5, -2).join(' ') || cols[5] || '',
      size: cols.at(-1) ?? '',
    };
  }).filter((entry): entry is CoredumpListEntry => entry !== null);
  return { count: entries.length, entries: entries.slice(0, 50) };
}

export function parseCoredumpConf(text: unknown) {
  const raw = String(text ?? '');
  const pick = (key: string): string | null => {
    const m = new RegExp(`^#?\\s*${key}=(.*)$`, 'm').exec(raw);
    return m ? m[1].trim() : null;
  };
  return {
    processSizeMax: pick('ProcessSizeMax'),
    externalSizeMax: pick('ExternalSizeMax'),
    maxUse: pick('MaxUse'),
    keepFree: pick('KeepFree'),
  };
}

export function parseSmartctlSummary(text: unknown) {
  const raw = String(text ?? '');
  const reallocated = parsedInteger(/Reallocated_Sector_Ct.*?(\d+)\s*$/m.exec(raw)?.[1]);
  const pending = parsedInteger(/Current_Pending_Sector.*?(\d+)\s*$/m.exec(raw)?.[1]);
  const powerOn = parsedInteger(/Power_On_Hours.*?(\d+)\s*$/m.exec(raw)?.[1]);
  const temp = parsedInteger(/Temperature_Celsius.*?(\d+)\s*$/m.exec(raw)?.[1]);
  const health = /SMART overall-health self-assessment test result:\s*(\w+)/i.exec(raw)?.[1] ?? null;
  const level = (reallocated != null && reallocated > 0)
    || (pending != null && pending > 0)
    || (health && !/passed/i.test(health)) ? 'warning' : 'healthy';
  return { health, reallocated, pending, powerOnHours: powerOn, temperatureC: temp, level };
}

export function parseNvmeSmartLog(text: unknown) {
  const raw = String(text ?? '');
  const pctUsed = parsedInteger(/percentage_used\s*:\s*(\d+)%/i.exec(raw)?.[1]);
  const mediaErrors = parsedInteger(/media_errors\s*:\s*(\d+)/i.exec(raw)?.[1]);
  const powerHours = parsedInteger(/power_on_hours\s*:\s*(\d+)/i.exec(raw)?.[1]);
  const temp = parsedInteger(/temperature\s*:\s*(\d+)/i.exec(raw)?.[1]);
  const level = (pctUsed != null && pctUsed >= 80) || (mediaErrors != null && mediaErrors > 0)
    ? 'warning' : 'healthy';
  return { percentageUsed: pctUsed, mediaErrors, powerOnHours: powerHours, temperatureC: temp, level };
}

export interface PackageCacheRow {
  readonly bytes?: number | null;
  readonly [key: string]: unknown;
}

export function parsePackageCacheBreakdown(rows: readonly PackageCacheRow[] = []) {
  const total = rows.reduce((sum, row) => sum + (row.bytes ?? 0), 0);
  return { rows, totalBytes: total };
}

export function parseLogrotateFile(name: string, text: unknown) {
  const raw = String(text ?? '');
  const rotate = Number.parseInt(/\brotate\s+(\d+)/i.exec(raw)?.[1] ?? '', 10);
  const frequency = /\b(daily|weekly|monthly|yearly)\b/i.exec(raw)?.[1]?.toLowerCase() ?? 'unknown';
  let compress = false;
  for (const line of raw.split('\n')) {
    const directive = line.replace(/#.*/, '').trim().toLowerCase();
    if (/^compress\b/.test(directive)) compress = true;
    if (/^nocompress\b/.test(directive)) compress = false;
  }
  const missingok = /\bmissingok\b/i.test(raw);
  const issues: string[] = [];
  if (Number.isFinite(rotate) && rotate > 52) issues.push('Excessive retention — consider lowering rotate count.');
  if (!compress && raw.length > 40) issues.push('Compression disabled — logs may grow quickly.');
  return { name, rotate, frequency, compress, missingok, issues };
}

export function parseEnvironmentLine(line: unknown, source: string) {
  const trimmed = String(line ?? '').trim();
  if (!trimmed || trimmed.startsWith('#')) return null;
  const exportMatch = /^export\s+([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(trimmed);
  const plainMatch = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(trimmed);
  const m = exportMatch ?? plainMatch;
  if (!m) return null;
  const value = m[2];
  const quoted = value.length >= 2
    && ((value.startsWith('"') && value.endsWith('"'))
      || (value.startsWith("'") && value.endsWith("'")));
  return { name: m[1], value: quoted ? value.slice(1, -1) : value, source };
}


export {
  parseLocalectlStatus,
  parseTimedatectlStatus,
  parseResolvedConf,
  recommendDnsOverTls,
  parseFlatpakOverrides,
  analyzeCacheDirectory,
  buildTimerGanttSlots,
  analyzeServiceRestartPolicy,
  categorizeKernelMessages,
  detectDeepMetricsTooling,
  buildMotdHealthScript,
  type TimerGanttInput,
  type MotdHealthSnapshot,
} from './system-health-locale.js';
