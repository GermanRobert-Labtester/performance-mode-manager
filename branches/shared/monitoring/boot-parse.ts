// Boot timeline parsing helpers.
import {
  type BootTiming,
  type BootBlameRow,
  type BootSnapshot,
} from './boot-intelligence.js';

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
export function parseSystemdAnalyzeTime(text: unknown): BootTiming {
  const raw = String(text ?? '');
  const segments: Record<string, number> = {};
  for (const match of raw.matchAll(/([\d.]+)(ms|s)\s+\((\w+)\)/g)) {
    const value = Number.parseFloat(match[1] ?? '');
    const unit = match[2];
    const key = match[3];
    if (!unit || !key) continue;
    segments[key] = unit === 'ms' ? value / 1000 : value;
  }
  const totalMatch = /= ([\d.]+)s/.exec(raw);
  const graphicalMatch = /graphical\.target reached after ([\d.]+)s/.exec(raw);
  return {
    segments,
    totalSec: totalMatch ? Number.parseFloat(totalMatch[1]) : null,
    userspaceSec: graphicalMatch ? Number.parseFloat(graphicalMatch[1]) : segments.userspace ?? null,
  };
}

export function parseSystemdAnalyzeBlame(text: unknown): BootBlameRow[] {
  return String(text ?? '')
    .trim()
    .split('\n')
    .map(line => {
      const match = /^([\d.]+)(ms|s)\s+(.+)$/.exec(line.trim());
      if (!match) return null;
      const durationText = match[1];
      const durationUnit = match[2];
      const rawUnit = match[3];
      if (!durationText || !durationUnit || !rawUnit) return null;
      const durationSec = durationUnit === 'ms'
        ? Number.parseFloat(durationText) / 1000
        : Number.parseFloat(durationText);
      const unit = rawUnit.trim();
      return {
        durationSec: Number.isFinite(durationSec) ? durationSec : 0,
        unit,
        service: unit.endsWith('.service') ? unit : null,
      };
    })
    .filter((row): row is BootBlameRow => row !== null)
    .sort((a, b) => b.durationSec - a.durationSec);
}

export function buildBootSnapshot({
  timeText,
  blameText,
  kernel,
  recordedAt = Date.now(),
}: { timeText: unknown; blameText: unknown; kernel?: string | null; recordedAt?: number }): BootSnapshot {
  return {
    recordedAt,
    kernel: kernel ?? null,
    timing: parseSystemdAnalyzeTime(timeText),
    blame: parseSystemdAnalyzeBlame(blameText),
  };
}


export {
  diffBootSnapshots,
  suggestBootOptimizations,
  parseInitrdImageInfo,
} from './boot-diff.js';
