// Workload, THP, slab, zswap, cgroup, and KSM helpers for memory management.
import {
  parseMemoryPsi,
  classifyMemoryPressure,
  type MemoryPsi,
  type PsiEntry,
} from './memory-intelligence.js';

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

function nonNegative(value: unknown, fallback: number): number {
  const number = finiteNumber(value);
  return number != null && number >= 0 ? number : fallback;
}

function boundedCount(value: unknown, fallback: number, maximum: number): number {
  const number = integerValue(value);
  if (number == null) return fallback;
  return Math.min(maximum, Math.max(1, number));
}

export type WorkloadClass = 'desktop' | 'database' | 'container_host' | 'compile_farm' | 'zram';

const WORKLOAD_SWAPPINESS: Readonly<Record<WorkloadClass, number>> = Object.freeze({
  desktop: 60,
  database: 10,
  container_host: 30,
  compile_farm: 40,
  zram: 180,
});

const WORKLOAD_CLASS_VALUES: readonly WorkloadClass[] = Object.freeze([
  'desktop', 'database', 'container_host', 'compile_farm', 'zram',
]);

function isWorkloadClass(value: unknown): value is WorkloadClass {
  return typeof value === 'string' && (WORKLOAD_CLASS_VALUES as readonly string[]).includes(value);
}

const WORKLOAD_CLASS_RULES: ReadonlyArray<{
  class: WorkloadClass;
  match: (hints: Record<string, unknown>) => boolean;
}> = [
  { class: 'zram', match: (h) => h.zramActive === true },
  {
    class: 'container_host',
    match: (h) => h.dockerRunning === true || (finiteNumber(h.containerCount) ?? 0) > 2,
  },
  {
    class: 'database',
    match: (h) => h.postgresRunning === true || h.mysqlRunning === true,
  },
  { class: 'compile_farm', match: (h) => (finiteNumber(h.compileProcesses) ?? 0) > 2 },
];

export function detectWorkloadClass(hints: unknown = {}): WorkloadClass {
  if (!isRecord(hints)) return 'desktop';
  return WORKLOAD_CLASS_RULES.find((rule) => rule.match(hints))?.class ?? 'desktop';
}

export function recommendSwappiness({
  current = 60,
  workload = 'desktop',
  psSwapIn = 0,
  psSwapOut = 0,
}: {
  readonly current?: unknown;
  readonly workload?: unknown;
  readonly psSwapIn?: unknown;
  readonly psSwapOut?: unknown;
} = {}) {
  const workloadClass: WorkloadClass = isWorkloadClass(workload) ? workload : 'desktop';
  const currentValue = nonNegative(current, 60);
  const recommended = WORKLOAD_SWAPPINESS[workloadClass];
  const swapIoCost = nonNegative(psSwapIn, 0) + nonNegative(psSwapOut, 0);
  const costLabel = swapIoCost > 5000 ? 'high' : swapIoCost > 1000 ? 'moderate' : 'low';
  return {
    current: currentValue,
    recommended,
    workload: workloadClass,
    swapIoCost,
    costLabel,
    shouldChange: currentValue !== recommended,
    reason: currentValue !== recommended
      ? `Workload class "${workloadClass}" typically uses vm.swappiness=${recommended}.`
      : 'Swappiness matches workload profile.',
  };
}

export function adviseDirtyRatios({
  dirtyRatio = 20,
  dirtyBackgroundRatio = 10,
  writeBurstMb = 0,
}: {
  readonly dirtyRatio?: unknown;
  readonly dirtyBackgroundRatio?: unknown;
  readonly writeBurstMb?: unknown;
} = {}) {
  const dirty = nonNegative(dirtyRatio, 20);
  const background = nonNegative(dirtyBackgroundRatio, 10);
  const burst = nonNegative(writeBurstMb, 0);
  const suggestions: string[] = [];
  let profile = 'balanced';
  if (burst > 512) {
    profile = 'throughput';
    if (dirty < 30) suggestions.push('Raise vm.dirty_ratio toward 30–40 for large write bursts.');
    if (background < 15) suggestions.push('Raise vm.dirty_background_ratio to start writeback earlier.');
  } else if (burst < 64) {
    profile = 'latency';
    if (dirty > 15) suggestions.push('Lower vm.dirty_ratio toward 10–15 to reduce I/O latency spikes.');
  }
  return {
    dirtyRatio: dirty,
    dirtyBackgroundRatio: background,
    profile,
    suggestions,
    simulatedLatencyMs: dirty > 25 ? 'higher-burst-tolerance' : 'lower-latency',
  };
}

export function analyzeHugepageSizing({
  meminfo = '',
  cpuinfo = '',
  numaNodes = 1,
}: {
  readonly meminfo?: unknown;
  readonly cpuinfo?: unknown;
  readonly numaNodes?: unknown;
} = {}) {
  const memoryText = String(meminfo ?? '');
  const cpuText = String(cpuinfo ?? '');
  const hugePagesTotal = integerValue(/HugePages_Total:\s+(\d+)/.exec(memoryText)?.[1]) ?? 0;
  const hugePagesFree = integerValue(/HugePages_Free:\s+(\d+)/.exec(memoryText)?.[1]) ?? 0;
  const hugepagesizeKb = integerValue(/Hugepagesize:\s+(\d+)/.exec(memoryText)?.[1]) ?? 2048;
  const nodes = Math.max(1, integerValue(numaNodes) ?? 1);
  const has1G = /pdpe1gb|1GB|1gb/i.test(cpuText);
  const has2M = hugepagesizeKb === 2048 || /pdpe1gb|pse/i.test(cpuText);
  return {
    hugePagesTotal,
    hugePagesFree,
    hugepagesizeKb,
    hugepagesizeMb: hugepagesizeKb / 1024,
    supports2M: has2M,
    supports1G: has1G,
    numaNodes: nodes,
    tlbBenefit: hugePagesFree > 0 ? 'moderate' : 'potential',
    recommendation: hugePagesFree === 0 && nodes > 1
      ? 'Allocate hugepages per NUMA node for VM/database workloads.'
      : hugePagesFree === 0
        ? 'Consider nr_hugepages for KVM or DPDK workloads.'
        : 'Hugepages allocated — verify guest mapping.',
  };
}

export function adviseNumaHugepageAllocation({
  nodeId = 0,
  freeMb = 0,
  requestedPages = 0,
  pageSizeMb = 1024,
}: {
  readonly nodeId?: unknown;
  readonly freeMb?: unknown;
  readonly requestedPages?: unknown;
  readonly pageSizeMb?: unknown;
} = {}) {
  const node = Math.max(0, integerValue(nodeId) ?? 0);
  const free = nonNegative(freeMb, 0);
  const requested = Math.max(0, integerValue(requestedPages) ?? 0);
  const pageSize = Math.max(1, integerValue(pageSizeMb) ?? 1024);
  const neededMb = requested * pageSize;
  const canAllocate = free >= neededMb * 1.1;
  return {
    nodeId: node,
    freeMb: free,
    requestedPages: requested,
    pageSizeMb: pageSize,
    canAllocate,
    reason: canAllocate
      ? `Node ${node} has enough contiguous memory for ${requested} × ${pageSize}MB pages.`
      : `Node ${node} may fail runtime allocation — only ${free}MB free, need ~${neededMb}MB.`,
    sysfsPath: `/sys/devices/system/node/node${node}/hugepages/hugepages-${pageSize}MB/nr_hugepages`,
  };
}

type ThpVmstatKey = 'thp_fault_alloc' | 'thp_collapse_alloc' | 'thp_deferred_split'
  | 'thp_split_page' | 'thp_zero_page_alloc' | 'thp_zero_page_alloc_failed';

const THP_VMSTAT_KEYS: readonly ThpVmstatKey[] = Object.freeze([
  'thp_fault_alloc',
  'thp_collapse_alloc',
  'thp_deferred_split',
  'thp_split_page',
  'thp_zero_page_alloc',
  'thp_zero_page_alloc_failed',
]);

function isThpVmstatKey(value: unknown): value is ThpVmstatKey {
  return typeof value === 'string' && (THP_VMSTAT_KEYS as readonly string[]).includes(value);
}

export function parseThpVmstat(text: unknown): Partial<Record<ThpVmstatKey, number>> {
  const stats: Partial<Record<ThpVmstatKey, number>> = {};
  for (const line of String(text ?? '').split('\n')) {
    const match = /^(\S+)\s+(\d+)/.exec(line.trim());
    const key = match?.[1];
    const value = integerValue(match?.[2]);
    if (isThpVmstatKey(key) && value != null) stats[key] = value;
  }
  return stats;
}

export function summarizeThpActivity(
  vmstat: Readonly<Partial<Record<ThpVmstatKey, number>>> = {},
  processThp: unknown = [],
) {
  const faults = finiteNumber(vmstat.thp_fault_alloc) ?? 0;
  const splits = finiteNumber(vmstat.thp_split_page) ?? 0;
  const ratio = faults > 0 ? splits / faults : 0;
  const thrashing = ratio > 0.3 && splits > 100;
  return {
    vmstat,
    thrashing,
    topProcesses: Array.isArray(processThp) ? processThp.slice(0, 10) : [],
    hint: thrashing
      ? 'High THP split rate — workload may not benefit from transparent hugepages.'
      : faults > 0 ? 'THP actively allocating — monitor for latency spikes.' : 'Low THP activity.',
  };
}

export function computeMinFreeKbytesSafety({
  minFreeKbytes = 0,
  ramMb = 0,
  numaNodes = 1,
}: {
  readonly minFreeKbytes?: unknown;
  readonly ramMb?: unknown;
  readonly numaNodes?: unknown;
} = {}) {
  const ramKb = nonNegative(ramMb, 0) * 1024;
  const nodes = Math.max(1, integerValue(numaNodes) ?? 1);
  const recommended = Math.max(67584, Math.round(ramKb * 0.01), nodes * 32768);
  const current = nonNegative(minFreeKbytes, 0);
  const safe = current >= recommended * 0.8;
  return {
    current,
    recommended,
    safe,
    level: safe ? 'ok' : current < recommended * 0.5 ? 'critical' : 'warning',
    message: safe
      ? 'min_free_kbytes reserve is adequate for allocation bursts.'
      : `Raise vm.min_free_kbytes toward ${recommended} to avoid direct-reclaim stalls.`,
  };
}


export {
  parseSlabinfo,
  analyzeZswapZramPolicy,
  classifyMemoryPressureEvents,
  parseCgroupMemoryLimits,
  parseKsmStats,
  type SlabCache,
  type CgroupMemoryLimit,
  type KsmStats,
} from './memory-management-slab.js';
