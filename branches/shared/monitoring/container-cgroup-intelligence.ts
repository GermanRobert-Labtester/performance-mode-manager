// Containers, namespaces, cgroup v2 resource tree, throttle, OOM attribution.

export interface NamespaceRow {
  type: string;
  nsid: string;
  pid: number;
  command: string;
}

export function parseLsnsOutput(text: unknown) {
  const rows: NamespaceRow[] = [];
  for (const line of String(text ?? '').trim().split('\n').slice(1)) {
    const cols = line.trim().split(/\s+/);
    if (cols.length < 5) continue;
    const [type, nsid, , pidText] = cols;
    if (!type || !nsid || !pidText) continue;
    rows.push({
      type,
      nsid,
      pid: Number.parseInt(pidText, 10),
      command: cols.slice(4).join(' '),
    });
  }
  const byType: Record<string, number> = {};
  for (const row of rows) {
    byType[row.type] = (byType[row.type] ?? 0) + 1;
  }
  return { namespaces: rows.slice(0, 50), byType, total: rows.length };
}

export function parseCpuStat(text: unknown) {
  const stats: Record<string, number> = {};
  for (const line of String(text ?? '').split('\n')) {
    const match = /^(\S+)\s+(\d+)/.exec(line.trim());
    if (match?.[1] && match[2]) stats[match[1]] = Number.parseInt(match[2], 10);
  }
  const throttled = stats.nr_throttled ?? 0;
  const throttledUsec = stats.throttled_usec ?? 0;
  return {
    ...stats,
    throttled,
    throttledUsec,
    heavilyThrottled: throttled > 100 || throttledUsec > 1_000_000,
  };
}

export function detectContainerThrottle(cgroups: ReadonlyArray<{
  path: string;
  name: string;
  cpuStat?: unknown;
}> = []) {
  return cgroups
    .map(cg => {
      const stat = parseCpuStat(cg.cpuStat ?? '');
      return {
        path: cg.path,
        name: cg.name,
        ...stat,
        flagged: stat.heavilyThrottled,
      };
    })
    .filter(row => row.flagged)
    .sort((a, b) => (b.throttledUsec ?? 0) - (a.throttledUsec ?? 0));
}

export function parseCgroupPsi(text: unknown, kind: string = 'some') {
  const entry: Record<string, number> = {};
  for (const match of String(text ?? '').matchAll(/(avg10|avg60|avg300|total)=([\d.]+)/g)) {
    entry[match[1]] = Number.parseFloat(match[2]);
  }
  return { kind, ...entry };
}

export function scoreRootlessContainer(inspect: {
  userNamespace?: boolean;
  runningAsRoot?: boolean;
  capAdd?: readonly string[];
} = {}) {
  let score = 100;
  const issues: string[] = [];
  if (!inspect.userNamespace) { score -= 30; issues.push('No user namespace'); }
  if (inspect.runningAsRoot) { score -= 25; issues.push('Runs as root inside container'); }
  if (inspect.capAdd?.length) { score -= 10 * inspect.capAdd.length; issues.push(`Added caps: ${inspect.capAdd.join(', ')}`); }
  const grade = score >= 80 ? 'A' : score >= 60 ? 'B' : score >= 40 ? 'C' : 'D';
  return { score, grade, issues };
}

export function parseOverlayMount(mountLine: unknown) {
  const text = String(mountLine ?? '');
  const upper = /upperdir=([^,\s]+)/.exec(text)?.[1] ?? null;
  const lower = /lowerdir=([^,\s]+)/.exec(text)?.[1] ?? null;
  const work = /workdir=([^,\s]+)/.exec(text)?.[1] ?? null;
  const layerCount = lower ? lower.split(':').length : 0;
  return { upper, lower, work, layerCount, heavy: layerCount > 20 };
}

export function attributeCgroupOomKill(event: {
  cgroupPath?: string | null;
  pid?: number;
  comm?: string;
  memoryMaxHit?: boolean;
  memoryHighHit?: boolean;
  containerName?: string | null;
  serviceName?: string | null;
} = {}) {
  return {
    cgroupPath: event.cgroupPath ?? null,
    victimPid: event.pid,
    victimComm: event.comm,
    memoryMaxHit: event.memoryMaxHit ?? false,
    memoryHighHit: event.memoryHighHit ?? false,
    containerName: event.containerName ?? null,
    serviceName: event.serviceName ?? null,
  };
}

export function planSliceQuota({
  peakCpuPercent = 50,
  peakMemoryMb = 512,
  headroom = 1.25,
}: { peakCpuPercent?: number; peakMemoryMb?: number; headroom?: number } = {}) {
  const cpuQuota = Math.round(peakCpuPercent * headroom * 1000);
  const memoryMax = Math.round(peakMemoryMb * headroom * 1024 * 1024);
  return {
    cpuQuotaPercent: Math.round(peakCpuPercent * headroom),
    cpuQuotaUsec: `${cpuQuota}`,
    memoryMaxBytes: memoryMax,
    memoryMaxMb: Math.round(memoryMax / (1024 * 1024)),
    ioWeight: peakCpuPercent > 80 ? 200 : 100,
    rationale: `${Math.round((headroom - 1) * 100)}% headroom above observed peak usage.`,
  };
}

function cgroupPath(value: unknown): string | null {
  if (typeof value === 'string') return value;
  if (typeof value !== 'object' || value === null) return null;
  const path = Reflect.get(value, 'path');
  return typeof path === 'string' ? path : null;
}

export function detectCgroupHierarchyDrift(
  baseline: readonly unknown[] = [],
  current: readonly unknown[] = [],
) {
  const baseSet = new Set(baseline.map(cgroupPath).filter((path): path is string => path !== null));
  const curSet = new Set(current.map(cgroupPath).filter((path): path is string => path !== null));
  const added = [...curSet].filter(p => !baseSet.has(p));
  const removed = [...baseSet].filter(p => !curSet.has(p));
  return {
    added,
    removed,
    drifted: added.length > 0 || removed.length > 0,
    level: added.length > 5 ? 'warning' : 'info',
  };
}
