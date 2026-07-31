// Boot snapshot diff and optimization hints.
import {
  BOOT_SERVICE_HINTS,
  type BootSnapshot,
  type BootBlameRow,
  type BootSuggestion,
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
export function diffBootSnapshots(previous: BootSnapshot | null, current: BootSnapshot | null) {
  if (!previous || !current) return { regressions: [], improvements: [], newUnits: [], removedUnits: [] };
  const prevMap = new Map((previous.blame ?? []).map(row => [row.unit, row.durationSec]));
  const currMap = new Map((current.blame ?? []).map(row => [row.unit, row.durationSec]));
  const regressions: Array<{ unit: string; deltaSec: number; durationSec: number }> = [];
  const improvements: Array<{ unit: string; deltaSec: number; durationSec: number }> = [];
  const newUnits: Array<{ unit: string; durationSec: number }> = [];
  const removedUnits: Array<{ unit: string; durationSec: number }> = [];

  for (const [unit, duration] of currMap.entries()) {
    if (!prevMap.has(unit)) {
      newUnits.push({ unit, durationSec: duration });
      continue;
    }
    const delta = duration - (prevMap.get(unit) ?? 0);
    if (delta >= 0.5) regressions.push({ unit, deltaSec: delta, durationSec: duration });
    if (delta <= -0.5) improvements.push({ unit, deltaSec: delta, durationSec: duration });
  }
  for (const unit of prevMap.keys()) {
    if (!currMap.has(unit)) removedUnits.push({ unit, durationSec: prevMap.get(unit) ?? 0 });
  }

  const totalDelta = (current.timing?.totalSec ?? 0) - (previous.timing?.totalSec ?? 0);
  regressions.sort((a, b) => b.deltaSec - a.deltaSec);
  improvements.sort((a, b) => a.deltaSec - b.deltaSec);
  return { regressions, improvements, newUnits, removedUnits, totalDeltaSec: totalDelta };
}

export function suggestBootOptimizations(blameRows: readonly BootBlameRow[] = []) {
  const suggestions: BootSuggestion[] = [];
  for (const row of blameRows ?? []) {
    const hint = BOOT_SERVICE_HINTS[row.unit];
    if (!hint || row.durationSec < 1) continue;
    suggestions.push({
      unit: row.unit,
      durationSec: row.durationSec,
      ...hint,
    });
  }
  return suggestions.sort((a, b) => b.durationSec - a.durationSec);
}

export function parseInitrdImageInfo({
  imagePath,
  sizeBytes,
  moduleCount = null,
}: { imagePath?: string | null; sizeBytes?: number | null; moduleCount?: number | null }) {
  return {
    imagePath: imagePath ?? null,
    sizeBytes: typeof sizeBytes === 'number' && Number.isFinite(sizeBytes) ? sizeBytes : null,
    sizeMb: typeof sizeBytes === 'number' && Number.isFinite(sizeBytes) ? sizeBytes / (1024 * 1024) : null,
    moduleCount: typeof moduleCount === 'number' && Number.isFinite(moduleCount) ? moduleCount : null,
    hint: typeof sizeBytes === 'number' && Number.isFinite(sizeBytes) && sizeBytes > 80 * 1024 * 1024
      ? 'Initrd exceeds ~80MB — review unused drivers with lsinitrd and dracut modules.'
      : null,
  };
}
