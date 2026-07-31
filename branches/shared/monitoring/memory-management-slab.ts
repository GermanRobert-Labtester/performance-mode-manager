// Slab, zswap, cgroup, and KSM helpers.
import { parseMemoryPsi, classifyMemoryPressure, type MemoryPsi, type PsiEntry } from './memory-intelligence.js';

export interface SlabCache {
  readonly name: string;
  readonly activeObjs: number;
  readonly numObjs: number;
  readonly objsize: number;
  readonly sizeKb: number;
  readonly pagesperslab: number;
  readonly objperslab: number;
}

function boundedCount(value: unknown, fallback: number, maximum: number): number {
  const number = typeof value === 'number' && Number.isFinite(value)
    ? Math.floor(value)
    : typeof value === 'string' && /^-?\d+$/.test(value.trim())
      ? Number.parseInt(value, 10)
      : null;
  if (number == null || !Number.isSafeInteger(number)) return fallback;
  return Math.min(maximum, Math.max(1, number));
}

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
export function parseSlabinfo(text: unknown, limit: unknown = 10): {
  readonly top: SlabCache[];
  readonly unusual: SlabCache[];
  readonly totalCaches: number;
} {
  const lines = String(text ?? '').trim().split('\n').slice(2);
  const caches: SlabCache[] = [];
  for (const line of lines) {
    const columns = line.trim().split(/\s+/);
    const name = columns[0];
    const activeObjs = integerValue(columns[1]);
    const numObjs = integerValue(columns[2]);
    const objsize = integerValue(columns[3]);
    const objperslab = integerValue(columns[4]);
    const pagesperslab = integerValue(columns[5]);
    const missingCounts = activeObjs == null || numObjs == null || objsize == null;
    const missingLayout = objperslab == null || pagesperslab == null;
    if (!name || missingCounts || missingLayout) continue;
    const sizeKb = Math.round((numObjs * objsize) / 1024);
    caches.push({ name, activeObjs, numObjs, objsize, sizeKb, pagesperslab, objperslab });
  }
  caches.sort((left, right) => right.sizeKb - left.sizeKb);
  const top = caches.slice(0, boundedCount(limit, 10, 1000));
  const unusual = top.filter(cache => cache.numObjs > 0
    && cache.activeObjs / cache.numObjs < 0.1 && cache.sizeKb > 1024);
  return { top, unusual, totalCaches: caches.length };
}

export function analyzeZswapZramPolicy({
  zswapEnabled = false,
  zswapParams = {},
  zramDevices = [],
}: {
  readonly zswapEnabled?: boolean;
  readonly zswapParams?: unknown;
  readonly zramDevices?: unknown;
} = {}) {
  const devices = Array.isArray(zramDevices) ? zramDevices : [];
  const advice: string[] = [];
  if (zswapEnabled && devices.length > 0) {
    advice.push('zswap and zram both active — disable one to avoid competing swap layers.');
  }
  const maxPool = isRecord(zswapParams) ? finiteNumber(zswapParams.max_pool_percent) : null;
  if (maxPool != null && maxPool > 50) {
    advice.push(`zswap max_pool_percent=${maxPool} is high — may retain too much compressed data in RAM.`);
  }
  return {
    zswapEnabled,
    zswapParams: isRecord(zswapParams) ? zswapParams : {},
    zramDevices: devices,
    advice,
    backends: [
      ...(zswapEnabled ? ['zswap'] : []),
      ...devices.map(device => isRecord(device) && typeof device.name === 'string' ? device.name : 'zram'),
    ],
  };
}

function normalizePsiEntry(value: unknown): PsiEntry | null {
  if (!isRecord(value)) return null;
  const entry: PsiEntry = {};
  const keys: readonly (keyof PsiEntry)[] = ['avg10', 'avg60', 'avg300', 'total'];
  for (const key of keys) {
    const number = finiteNumber(value[key]);
    if (number != null && number >= 0) entry[key] = number;
  }
  return Object.keys(entry).length > 0 ? entry : null;
}

function normalizeMemoryPsi(value: unknown): MemoryPsi {
  if (typeof value === 'string') return parseMemoryPsi(value);
  if (!isRecord(value)) return { some: null, full: null };
  return { some: normalizePsiEntry(value.some), full: normalizePsiEntry(value.full) };
}

export function classifyMemoryPressureEvents(psiInput: unknown) {
  const psi = normalizeMemoryPsi(psiInput);
  const classified = classifyMemoryPressure(psi);
  const notifications = classified.level === 'critical' || classified.level === 'warning'
    ? [{
        level: classified.level,
        title: 'Memory pressure detected',
        suggestions: classified.suggestions,
        psi,
      }]
    : [];
  return { ...classified, notifications };
}

export {
  parseCgroupMemoryLimits,
  parseKsmStats,
  type CgroupMemoryLimit,
  type KsmStats,
} from './memory-management-slab-part2.js';
