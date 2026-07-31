// Pure normalisation of declarative app-optimisation rules.
import path from 'path';

export const ALLOCATORS = Object.freeze({
  none: null,
  jemalloc: ['/usr/lib64/libjemalloc.so.2', '/usr/lib/x86_64-linux-gnu/libjemalloc.so.2', '/usr/lib/libjemalloc.so.2'],
  mimalloc: ['/usr/lib64/libmimalloc.so.2', '/usr/lib/x86_64-linux-gnu/libmimalloc.so.2', '/usr/lib/libmimalloc.so.2'],
  tcmalloc: ['/usr/lib64/libtcmalloc.so.4', '/usr/lib/x86_64-linux-gnu/libtcmalloc.so.4', '/usr/lib/libtcmalloc.so.4'],
} as const);

export type AllocatorName = keyof typeof ALLOCATORS;

export interface AppTmpfsConfig {
  readonly path: string;
  readonly sizeMb: number;
  readonly noSwap: boolean;
}

export interface AppNumaConfig {
  readonly cpuNodes: string | null;
  readonly memoryNodes: string | null;
}

export interface AppOptimizationRule {
  readonly id: string;
  readonly executable: string;
  readonly allocator: AllocatorName;
  readonly affinity: string | null;
  readonly numa: AppNumaConfig | null;
  readonly oomScoreAdj: number | null;
  readonly tmpfs: AppTmpfsConfig | null;
  readonly enabled: boolean;
  readonly updatedAt: number;
}

const SAFE_EXECUTABLE = /^[A-Za-z0-9][A-Za-z0-9._+-]{0,127}$/;
const SAFE_TMPFS_PREFIXES = [`/tmp/`, `/run/user/${process.getuid?.() ?? 0}/`];

function isCpuList(value: unknown): value is string {
  return typeof value === 'string' && /^\d+(?:-\d+)?(?:,\d+(?:-\d+)?)*$/.test(value) && value.length <= 128;
}

function parseExecutable(raw: unknown): string | null {
  const rawExecutable = typeof raw === 'string' ? raw.trim() : '';
  // Accept a real absolute executable path for convenience, but never turn a
  // relative/path-traversal string into a trusted basename.
  const hasSlash = rawExecutable.includes('/');
  const unsafePath =
    hasSlash &&
    (!path.posix.isAbsolute(rawExecutable) || rawExecutable.split('/').includes('..'));
  if (unsafePath) return null;
  const executable = rawExecutable ? path.posix.basename(rawExecutable) : '';
  return SAFE_EXECUTABLE.test(executable) ? executable : null;
}

function parseNuma(raw: unknown): AppNumaConfig | null | undefined {
  if (!raw || typeof raw !== 'object') return null;
  const numaRaw = raw as Record<string, unknown>;
  const numa: AppNumaConfig = {
    cpuNodes: numaRaw.cpuNodes == null || numaRaw.cpuNodes === '' ? null : String(numaRaw.cpuNodes),
    memoryNodes: numaRaw.memoryNodes == null || numaRaw.memoryNodes === '' ? null : String(numaRaw.memoryNodes),
  };
  const badCpu = Boolean(numa.cpuNodes && !isCpuList(numa.cpuNodes));
  const badMem = Boolean(numa.memoryNodes && !isCpuList(numa.memoryNodes));
  if (badCpu || badMem) return undefined;
  return numa;
}

function parseOomScoreAdj(raw: unknown): number | null | undefined {
  if (raw == null || raw === '') return null;
  const oomScoreAdj = Number(raw);
  const invalid =
    !Number.isInteger(oomScoreAdj) ||
    oomScoreAdj < -1000 ||
    oomScoreAdj > 1000;
  return invalid ? undefined : oomScoreAdj;
}

function parseTmpfs(raw: unknown): AppTmpfsConfig | null | undefined {
  if (!raw || typeof raw !== 'object') return null;
  const tmpfsRaw = raw as Record<string, unknown>;
  const mountPath = typeof tmpfsRaw.path === 'string' ? path.posix.normalize(tmpfsRaw.path) : '';
  const sizeMb = Number(tmpfsRaw.sizeMb);
  const badPrefix = !SAFE_TMPFS_PREFIXES.some(prefix => mountPath.startsWith(prefix));
  const badPath = mountPath.includes('..');
  const badSize = !Number.isInteger(sizeMb) || sizeMb < 16 || sizeMb > 65_536;
  if (badPrefix || badPath || badSize) return undefined;
  return { path: mountPath, sizeMb, noSwap: tmpfsRaw.noSwap === true };
}

function parseRuleId(row: Record<string, unknown>, existingId: string | null): string {
  if (existingId) return existingId;
  if (typeof row.id === 'string' && /^[a-z0-9-]{8,64}$/.test(row.id)) return row.id;
  return `app-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function normaliseRule(
  input: unknown,
  { existingId = null }: { existingId?: string | null } = {},
): AppOptimizationRule | null {
  if (!input || typeof input !== 'object') return null;
  const row = input as Record<string, unknown>;
  const executable = parseExecutable(row.executable);
  const allocator = (row.allocator ?? 'none') as string;
  const affinity = row.affinity == null || row.affinity === '' ? null : String(row.affinity);
  const numa = parseNuma(row.numa);
  const oomScoreAdj = parseOomScoreAdj(row.oomScoreAdj);
  const tmpfs = parseTmpfs(row.tmpfs);
  const checks = [
    Boolean(executable),
    Object.hasOwn(ALLOCATORS, allocator),
    !affinity || isCpuList(affinity),
    numa !== undefined,
    oomScoreAdj !== undefined,
    tmpfs !== undefined,
  ];
  if (checks.some(ok => !ok)) return null;

  return {
    id: parseRuleId(row, existingId),
    executable: executable as string,
    allocator: allocator as AllocatorName,
    affinity,
    numa: numa as AppNumaConfig | null,
    oomScoreAdj: oomScoreAdj as number | null,
    tmpfs: tmpfs as AppTmpfsConfig | null,
    enabled: row.enabled !== false,
    updatedAt: Date.now(),
  };
}
