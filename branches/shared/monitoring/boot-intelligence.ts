// Pure boot timeline parsing, diffing, and optimization hints.

interface BootServiceHint {
  action: 'mask' | 'mask-timer' | 'disable' | 'review';
  estimatedSavingSec: number;
  reason: string;
  tradeoff: string;
}

export const BOOT_SERVICE_HINTS: Readonly<Record<string, BootServiceHint>> = Object.freeze({
  'NetworkManager-wait-online.service': {
    action: 'mask',
    estimatedSavingSec: 4,
    reason: 'Blocks login until the network is up — often unnecessary on laptops with Wi-Fi.',
    tradeoff: 'Boot proceeds before network; offline apps may start without connectivity.',
  },
  'dnf-makecache.service': {
    action: 'mask-timer',
    estimatedSavingSec: 8,
    reason: 'Refreshes package metadata at boot — defer to manual dnf when needed.',
    tradeoff: 'First dnf command after boot may take longer while metadata refreshes.',
  },
  'plocate-updatedb.service': {
    action: 'disable',
    estimatedSavingSec: 12,
    reason: 'Rebuilds the locate database at boot — schedule off-peak instead.',
    tradeoff: 'locate/plocate results stay stale until the timer runs.',
  },
  'systemd-binfmt.service': {
    action: 'review',
    estimatedSavingSec: 3,
    reason: 'Registers binary formats — only needed when using misc binaries (Wine/QEMU binfmt).',
    tradeoff: 'Disabling can break binfmt-assisted emulators.',
  },
});

export interface BootBlameRow {
  durationSec: number;
  unit: string;
  service: string | null;
}

export interface BootSnapshot {
  recordedAt: number;
  kernel: string | null;
  timing: BootTiming;
  blame: BootBlameRow[];
}

export interface BootTiming {
  readonly segments: Record<string, number>;
  readonly totalSec: number | null;
  readonly userspaceSec: number | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function finiteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function normalizeBootSegments(raw: unknown): Record<string, number> {
  const segments: Record<string, number> = {};
  if (!isRecord(raw)) return segments;
  for (const [key, candidate] of Object.entries(raw)) {
    const number = finiteNumber(candidate);
    if (number != null && key.length <= 80) segments[key] = number;
  }
  return segments;
}

function normalizeBootBlame(raw: unknown): BootBlameRow[] {
  if (!Array.isArray(raw)) return [];
  const blame: BootBlameRow[] = [];
  for (const candidate of raw) {
    if (!isRecord(candidate) || typeof candidate.unit !== 'string') continue;
    const durationSec = finiteNumber(candidate.durationSec);
    if (durationSec == null || durationSec < 0) continue;
    blame.push({
      durationSec,
      unit: candidate.unit,
      service: typeof candidate.service === 'string' ? candidate.service : null,
    });
  }
  return blame.slice(0, 500);
}

export function normalizeBootSnapshot(value: unknown): BootSnapshot | null {
  if (!isRecord(value)) return null;
  const recordedAt = finiteNumber(value.recordedAt);
  const timing = isRecord(value.timing) ? value.timing : null;
  const blameOk = Array.isArray(value.blame);
  if (recordedAt == null || recordedAt < 0 || !timing || !blameOk) return null;
  return {
    recordedAt,
    kernel: typeof value.kernel === 'string' ? value.kernel : null,
    timing: {
      segments: normalizeBootSegments(timing.segments),
      totalSec: finiteNumber(timing.totalSec),
      userspaceSec: finiteNumber(timing.userspaceSec),
    },
    blame: normalizeBootBlame(value.blame),
  };
}

export interface BootSuggestion {
  unit: string;
  durationSec: number;
  action: 'mask' | 'mask-timer' | 'disable' | 'review';
  estimatedSavingSec: number;
  reason: string;
  tradeoff: string;
}


export {
  parseSystemdAnalyzeTime,
  parseSystemdAnalyzeBlame,
  buildBootSnapshot,
  diffBootSnapshots,
  suggestBootOptimizations,
  parseInitrdImageInfo,
} from './boot-parse.js';
