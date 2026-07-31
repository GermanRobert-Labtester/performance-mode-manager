// Pure memory/swap/zram/PSI parsing and recommendations (no I/O).

export const ZRAM_OPTIMAL_SWAPPINESS = 180;
export const ZRAM_OPTIMAL_PAGE_CLUSTER = 0;
export const PSI_SOME_WARN = 25;
export const PSI_SOME_CRITICAL = 50;
export const PSI_FULL_WARN = 10;
export const PSI_FULL_CRITICAL = 25;

const SIZE_SUFFIX: Readonly<Record<string, number>> = {
  K: 1024,
  M: 1024 ** 2,
  G: 1024 ** 3,
  T: 1024 ** 4,
  P: 1024 ** 5,
  E: 1024 ** 6,
};

export function parseSizeToken(token: unknown): number | null {
  if (token == null || token === '' || token === '0' || token === '0B') return 0;
  const raw = String(token).trim();
  const match = /^(\d+(?:\.\d+)?)([KMGTPE])?(?:i?B)?$/i.exec(raw);
  if (!match) return null;
  const value = Number.parseFloat(match[1] ?? '');
  if (!Number.isFinite(value)) return null;
  const suffix = match[2]?.toUpperCase();
  return suffix ? value * (SIZE_SUFFIX[suffix] ?? 1) : value;
}

export interface ZramDevice {
  name: string;
  algorithm: string;
  diskBytes: number | null;
  dataBytes: number | null;
  comprBytes: number | null;
  compRatio: number | null;
  mountpoint: string | null;
  memorySavedBytes: number | null;
}

const ZRAM_ALGORITHMS = new Set(['lzo', 'lzo-rle', 'lz4', 'lz4hc', 'deflate', '842', 'zstd']);

function zramColumns(header: string, row: string) {
  const headers = header.trim().split(/\s+/).map(column => column.toUpperCase());
  const columns = row.trim().split(/\s+/);
  const algorithmIndex = columns.findIndex(column => ZRAM_ALGORITHMS.has(column.toLowerCase()));
  const get = (name: string): string | null => {
    const index = headers.indexOf(name);
    return index >= 0 && headers.length === columns.length ? columns[index] ?? null : null;
  };
  const mountpoint = columns.at(-1);
  const hasMountpoint = Boolean(mountpoint && (/^\[.*\]$/.test(mountpoint) || mountpoint.startsWith('/')));
  const ratioCandidate = headers.includes('COMP-RATIO')
    ? columns.at(hasMountpoint ? -2 : -1) ?? null
    : null;
  return {
    name: get('NAME') ?? columns[0] ?? null,
    algorithm: get('ALGORITHM') ?? (algorithmIndex >= 0 ? columns[algorithmIndex] ?? null : null),
    diskSize: get('DISKSIZE') ?? (algorithmIndex === 1 ? columns[2] ?? null : columns[1] ?? null),
    data: get('DATA') ?? (algorithmIndex === 1 ? columns[3] ?? null : columns[2] ?? null),
    compressed: get('COMPR') ?? (algorithmIndex === 1 ? columns[4] ?? null : columns[3] ?? null),
    ratio: get('COMP-RATIO') ?? ratioCandidate,
    mountpoint: get('MOUNTPOINT') ?? (hasMountpoint ? mountpoint ?? null : null),
  };
}

export function parseZramctlOutput(text: unknown): ZramDevice[] {
  const lines = String(text ?? '').trim().split('\n').filter(Boolean);
  if (lines.length < 2) return [];
  const header = lines[0] ?? '';
  const devices: ZramDevice[] = [];
  for (const line of lines.slice(1)) {
    const row = zramColumns(header, line);
    if (!row.name || !row.algorithm) continue;
    const compRatio = Number.parseFloat(row.ratio ?? '');
    const diskBytes = parseSizeToken(row.diskSize);
    const dataBytes = parseSizeToken(row.data);
    const comprBytes = parseSizeToken(row.compressed);
    devices.push({
      name: row.name,
      algorithm: row.algorithm,
      diskBytes,
      dataBytes,
      comprBytes,
      compRatio: Number.isFinite(compRatio) ? compRatio : null,
      mountpoint: row.mountpoint,
      memorySavedBytes: dataBytes !== null && comprBytes !== null
        ? Math.max(0, dataBytes - comprBytes)
        : null,
    });
  }
  return devices;
}

export interface SwapEntry {
  filename: string;
  type: string;
  sizeKb: number;
  usedKb: number;
  priority: number;
  isZram: boolean;
}

export function parseProcSwaps(text: unknown): SwapEntry[] {
  const lines = String(text ?? '').trim().split('\n').slice(1);
  return lines.map(line => {
    const cols = line.trim().split(/\s+/);
    if (cols.length < 5) return null;
    const filename = cols[0];
    const type = cols[1];
    const sizeKb = Number.parseInt(cols[2] ?? '', 10);
    const usedKb = Number.parseInt(cols[3] ?? '', 10);
    const priority = Number.parseInt(cols[4] ?? '', 10);
    if (!filename || !type || ![sizeKb, usedKb, priority].every(Number.isFinite)) return null;
    return {
      filename,
      type,
      sizeKb,
      usedKb,
      priority,
      isZram: /zram/i.test(filename),
    };
  }).filter((entry): entry is SwapEntry => entry !== null);
}

export interface PsiEntry {
  avg10?: number;
  avg60?: number;
  avg300?: number;
  total?: number;
}

export interface MemoryPsi {
  some: PsiEntry | null;
  full: PsiEntry | null;
}

export function parseMemoryPsi(text: unknown): MemoryPsi {
  const result: MemoryPsi = { some: null, full: null };
  for (const line of String(text ?? '').trim().split('\n')) {
    const kind = line.startsWith('some') ? 'some' : line.startsWith('full') ? 'full' : null;
    if (!kind) continue;
    const entry: PsiEntry = {};
    for (const match of line.matchAll(/(avg10|avg60|avg300|total)=([\d.]+)/g)) {
      const key = match[1];
      const value = Number.parseFloat(match[2] ?? '');
      const knownKey = key === 'avg10' || key === 'avg60' || key === 'avg300' || key === 'total';
      if (Number.isFinite(value) && knownKey) {
        entry[key] = value;
      }
    }
    result[kind] = entry;
  }
  return result;
}


export {
  detectZswapZramConflict,
  recommendZramAlgorithm,
  zramVmTuningRecommendation,
  classifyMemoryPressure,
  summarizeZramDevices,
  type MemoryPressureLevel,
} from './memory-intelligence-pressure.js';
