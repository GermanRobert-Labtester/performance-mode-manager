// Real-time sched, THP, NUMA, modules, I/O deep, network deep, sparklines.

export const SCHED_POLICIES = Object.freeze({
  SCHED_OTHER: 0,
  SCHED_FIFO: 1,
  SCHED_RR: 2,
  SCHED_BATCH: 3,
  SCHED_IDLE: 5,
  SCHED_DEADLINE: 6,
} as const);

export const POLICY_NAMES: Readonly<Record<number, string>> = Object.freeze({
  0: 'SCHED_OTHER',
  1: 'SCHED_FIFO',
  2: 'SCHED_RR',
  3: 'SCHED_BATCH',
  5: 'SCHED_IDLE',
  6: 'SCHED_DEADLINE',
});

export const AUDIO_PROCESS_PATTERNS = Object.freeze([
  /pipewire/i, /jack/i, /pulseaudio/i, /ardour/i, /carla/i, /zrythm/i, /reaper/i, /bitwig/i,
]);

export interface HardwareCapabilities {
  hasNvidiaDriver?: boolean;
  hasFloppy?: boolean;
}

export interface RealtimeProcess {
  pid: number;
  comm: string;
  policy?: number | null;
  policyName?: string;
  isAudio: boolean;
}

interface ModuleBlacklistCandidate {
  module: string;
  when: (hardware: HardwareCapabilities) => boolean;
  reason: string;
}

export const MODULE_BLACKLIST_CANDIDATES: readonly ModuleBlacklistCandidate[] = Object.freeze([
  { module: 'nouveau', when: ({ hasNvidiaDriver }: HardwareCapabilities) => !hasNvidiaDriver, reason: 'Use the proprietary NVIDIA stack — nouveau conflicts with the NVIDIA driver.' },
  { module: 'sp5100_tco', when: () => true, reason: 'AMD watchdog timer — safe to blacklist if hardware watchdog unused.' },
  { module: 'floppy', when: ({ hasFloppy }: HardwareCapabilities) => !hasFloppy, reason: 'Legacy floppy controller not present.' },
  { module: 'pcspkr', when: () => true, reason: 'PC speaker module — optional on desktop/laptop.' },
]);

export const THP_POLICIES = Object.freeze(['always', 'madvise', 'never'] as const);
export type ThpPolicy = typeof THP_POLICIES[number];

export function parseLsmod(text: unknown): string[] {
  return String(text ?? '')
    .trim()
    .split('\n')
    .slice(1)
    .map(line => line.trim().split(/\s+/)[0])
    .filter(Boolean);
}

export function suggestModuleBlacklists(
  loadedModules: readonly string[] = [],
  hardware: HardwareCapabilities = {},
) {
  const loaded = new Set(loadedModules);
  return MODULE_BLACKLIST_CANDIDATES
    .filter(entry => loaded.has(entry.module) && entry.when(hardware))
    .map(entry => ({
      module: entry.module,
      reason: entry.reason,
      grubParam: `modprobe.blacklist=${entry.module}`,
      dropIn: `blacklist ${entry.module}`,
    }));
}

export function parseThpState({
  enabled,
  defrag,
  khugepagedScan = null,
  khugepagedSleep = null,
}: {
  enabled?: unknown;
  defrag?: unknown;
  khugepagedScan?: string | null;
  khugepagedSleep?: string | null;
} = {}) {
  const policy = String(enabled ?? '').match(/\[(always|madvise|never)\]/)?.[1]
    ?? String(enabled ?? '').trim();
  const defragPolicy = String(defrag ?? '').match(/\[(always|defer|defer\+madvise|madvise|never)\]/)?.[1]
    ?? String(defrag ?? '').trim();
  return { policy, defragPolicy, khugepagedScan, khugepagedSleep };
}

export function recommendThpPolicy(workload: string = 'desktop') {
  if (workload === 'realtime' || workload === 'audio') {
    return { policy: 'never', defrag: 'never', reason: 'Latency-sensitive audio/real-time — avoid khugepaged defrag spikes.' };
  }
  if (workload === 'database' || workload === 'vm') {
    return { policy: 'always', defrag: 'defer', reason: 'Memory-heavy workloads benefit from THP with deferred defrag.' };
  }
  return { policy: 'madvise', defrag: 'madvise', reason: 'General desktop default — apps opt-in via madvise.' };
}

export function parseNumactlHardware(text: unknown) {
  const nodes: Array<{ node: number; line: string; sizeLine?: string }> = [];
  let nodeCount = 0;
  for (const line of String(text ?? '').split('\n')) {
    const nodeMatch = /^node (\d+) cpus:/.exec(line.trim());
    if (nodeMatch) {
      nodeCount = Math.max(nodeCount, Number.parseInt(nodeMatch[1], 10) + 1);
      nodes.push({ node: Number.parseInt(nodeMatch[1], 10), line: line.trim() });
    }
    const sizeMatch = /^node (\d+) size:/.exec(line.trim());
    if (sizeMatch) {
      const node = Number.parseInt(sizeMatch[1], 10);
      const row = nodes.find(n => n.node === node);
      if (row) row.sizeLine = line.trim();
    }
  }
  return {
    nodeCount: nodeCount || (nodes.length ? nodes.length : 1),
    nodes,
    relevant: nodeCount > 1,
  };
}

export function parseRealtimeProcess(line: unknown, policyField: unknown = ''): RealtimeProcess | null {
  const cols = String(line ?? '').trim().split(/\s+/);
  if (cols.length < 2) return null;
  const pid = Number.parseInt(cols[0], 10);
  const comm = cols.slice(1).join(' ').replace(/^\(|\)$/g, '');
  if (!Number.isFinite(pid)) return null;
  const policy = Number.parseInt(String(policyField ?? ''), 10);
  return {
    pid,
    comm,
    policy: Number.isFinite(policy) ? policy : null,
    policyName: POLICY_NAMES[policy] ?? 'unknown',
    isAudio: AUDIO_PROCESS_PATTERNS.some(p => p.test(comm)),
  };
}

export function recommendRealtimePolicy(proc: RealtimeProcess, workload: string = 'audio') {
  if (!proc?.isAudio && workload === 'audio') return null;
  if (workload === 'audio') {
    return {
      pid: proc.pid,
      comm: proc.comm,
      suggested: 'SCHED_FIFO',
      priority: 80,
      command: `chrt -f -p 80 ${proc.pid}`,
      note: 'Pin audio threads away from SCHED_OTHER; verify RT limits (ulimit -r).',
    };
  }
  if (workload === 'deadline') {
    return {
      pid: proc.pid,
      suggested: 'SCHED_DEADLINE',
      note: 'Use sched_setattr() with runtime/deadline/period for guaranteed WCET.',
    };
  }
  return null;
}


export {
  parseBlockQueueSysfs,
  recommendIoScheduler,
  parseTcpCongestionAvailable,
  rankTcpCongestionAlgorithms,
  parseRpsCpus,
  recommendRpsAffinity,
  parseKernelHzConfig,
  renderSparkline,
  SEMANTIC_SEVERITY,
  severityLevel,
  type TcpCongestionResult,
  type KernelHzOptions,
  type SemanticSeverity,
} from './advanced-tuning-more.js';
