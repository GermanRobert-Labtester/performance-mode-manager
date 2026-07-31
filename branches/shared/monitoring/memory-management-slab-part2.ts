// Slab helpers (part 2) — cgroup memory limits and KSM stats.
type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function integerValue(value: unknown): number | null {
  if (typeof value === 'number') return Number.isSafeInteger(value) ? value : null;
  if (typeof value !== 'string' || !/^-?\d+$/.test(value.trim())) return null;
  const number = Number.parseInt(value, 10);
  return Number.isSafeInteger(number) ? number : null;
}

export interface CgroupMemoryLimit {
  readonly path: string;
  readonly name: string;
  readonly memoryCurrent: number | null;
  readonly memoryHigh: number | null;
  readonly memoryMax: number | null;
  readonly memorySwapMax: number | null;
  readonly usagePct: number | null;
  readonly nearLimit: boolean;
}

export function parseCgroupMemoryLimits(cgroups: unknown): CgroupMemoryLimit[] {
  if (!Array.isArray(cgroups)) return [];
  const rows: CgroupMemoryLimit[] = [];
  for (const cgroup of cgroups) {
    if (!isRecord(cgroup)) continue;
    const current = integerValue(cgroup.memoryCurrent);
    const high = integerValue(cgroup.memoryHigh);
    const max = integerValue(cgroup.memoryMax);
    const swapMax = integerValue(cgroup.memorySwapMax);
    const usagePct = max != null && max > 0 && current != null
      ? Math.round((current / max) * 100)
      : null;
    rows.push({
      path: typeof cgroup.path === 'string' ? cgroup.path : '',
      name: typeof cgroup.name === 'string' ? cgroup.name : '',
      memoryCurrent: current,
      memoryHigh: high,
      memoryMax: max,
      memorySwapMax: swapMax,
      usagePct,
      nearLimit: usagePct != null && usagePct >= 85,
    });
  }
  return rows;
}

export interface KsmStats {
  readonly run: boolean;
  readonly pagesShared: number | null;
  readonly pagesSharing: number | null;
  readonly pagesUnshared: number | null;
  readonly pagesVolatile: number | null;
  readonly fullScans: number | null;
  readonly sleepMillisecs: number | null;
  readonly pagesToScan: number | null;
  readonly sharedMb: number | null;
  readonly useful: boolean;
}

export function parseKsmStats(text: unknown): KsmStats {
  const input = String(text ?? '');
  const read = (key: string): number | null => integerValue(new RegExp(`^${key}\\s+(\\d+)`, 'm').exec(input)?.[1]);
  const pagesShared = read('pages_shared');
  const pagesSharing = read('pages_sharing');
  const pagesUnshared = read('pages_unshared');
  const pagesVolatile = read('pages_volatile');
  const fullScans = read('full_scans');
  const run = read('run');
  const sleepMillisecs = read('sleep_millisecs');
  const pagesToScan = read('pages_to_scan');
  const sharedMb = pagesShared == null ? null : Math.round((pagesShared * 4096) / (1024 * 1024));
  return {
    run: run === 1,
    pagesShared,
    pagesSharing,
    pagesUnshared,
    pagesVolatile,
    fullScans,
    sleepMillisecs,
    pagesToScan,
    sharedMb,
    useful: pagesSharing != null && pagesSharing > 1000,
  };
}
