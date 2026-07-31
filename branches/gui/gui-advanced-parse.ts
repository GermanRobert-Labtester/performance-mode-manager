// Advanced kernel/I/O/network tuning: THP, NUMA, realtime sched, modules, TCP, RPS.
export type Severity = 'healthy' | 'warning' | 'critical' | 'info' | 'suggestion';
export type Workload = 'desktop' | 'audio' | 'realtime' | 'database' | 'vm' | 'server';
type ThpPolicy = 'always' | 'madvise' | 'never';
export type AdvancedAction = 'applyThp' | 'applyTcp' | 'applyRealtime' | 'applyIoScheduler' | 'applyReadahead';

export type AdvancedCommand =
  | { readonly action: 'applyThp'; readonly policy: ThpPolicy }
  | { readonly action: 'applyTcp'; readonly algorithm: string }
  | { readonly action: 'applyRealtime'; readonly pid: number; readonly priority: number }
  | { readonly action: 'applyIoScheduler'; readonly device: string; readonly scheduler: string }
  | { readonly action: 'applyReadahead'; readonly device: string; readonly kb: number };

export interface ThpPanel {
  readonly state: {
    readonly policy: string;
    readonly defragPolicy: string;
    readonly khugepagedScan: string;
    readonly khugepagedSleep: string;
  };
  readonly recommended: { readonly policy: ThpPolicy | null; readonly reason: string };
}

export interface RealtimePanel {
  readonly processes: readonly {
    readonly pid: number;
    readonly comm: string;
    readonly policyName: string;
    readonly priority: number | null;
    readonly canApply: boolean;
  }[];
}

export interface NumaPanel {
  readonly relevant: boolean;
  readonly nodes: readonly { readonly line: string; readonly sizeLine: string }[];
}

export interface ModulesPanel {
  readonly suggestions: readonly {
    readonly module: string;
    readonly reason: string;
    readonly grubParam: string;
  }[];
}

interface BlockDevice {
  readonly name: string;
  readonly deviceClass: string;
  readonly scheduler: string;
  readonly nrRequests: number | null;
  readonly ioPoll: boolean;
  readonly readAheadKb: number | null;
  readonly recommendation: { readonly scheduler: string | null; readonly reason: string } | null;
  readonly readaheadRecommendation: { readonly kb: number; readonly reason: string } | null;
}

export interface TcpPanel {
  readonly current: string;
  readonly recommended: string;
  readonly note: string;
  readonly ranked: readonly {
    readonly algorithm: string;
    readonly rttMs: number | null;
    readonly throughputMbps: number | null;
    readonly active: boolean;
  }[];
}

export interface AdvancedSnapshot {
  readonly workload: Workload;
  readonly thp: ThpPanel | null;
  readonly realtime: RealtimePanel;
  readonly numa: NumaPanel;
  readonly modules: ModulesPanel;
  readonly blockIo: { readonly devices: readonly BlockDevice[] };
  readonly tcp: TcpPanel | null;
  readonly rps: { readonly interfaces: readonly { readonly iface: string; readonly note: string; readonly exampleMask: string }[] };
  readonly tiered: { readonly hints: readonly { readonly tech: string; readonly note: string }[] };
  readonly kernelHz: { readonly hz: number | null; readonly nohzFull: boolean; readonly recommendation: string } | null;
  readonly cpuCores: { readonly cores: readonly { readonly cpu: number; readonly currentMhz: number | null; readonly maxMhz: number | null }[] };
  readonly autogroup: { readonly explanation: string };
  readonly irq: { readonly cpus: number; readonly groups: readonly { readonly kind: string; readonly count: number }[] };
}

export interface AdvancedViewOptions {
  readonly getAdvancedTuningSnapshot: (workload: Workload) => Promise<unknown>;
  readonly applyThpPolicy: (policy: ThpPolicy) => Promise<unknown>;
  readonly applyTcpCongestion: (algorithm: string) => Promise<unknown>;
  readonly applyRealtimeSched: (pid: number, priority: number) => Promise<unknown>;
  readonly applyBlockReadahead: (device: string, kb: number) => Promise<unknown>;
  readonly applyIntelligenceFix: (fix: {
    readonly type: 'applyIoScheduler';
    readonly params: { readonly device: string; readonly scheduler: string };
  }) => Promise<unknown>;
  readonly setWorkload: (workload: Workload) => Promise<unknown>;
  readonly notify?: (message: string, level: 'success' | 'error') => void;
}

export const WORKLOADS: readonly Workload[] = ['desktop', 'audio', 'realtime', 'database', 'vm', 'server'];

export function isWorkload(value: unknown): value is Workload {
  return typeof value === 'string' && WORKLOADS.some(workload => workload === value);
}

function isThpPolicy(value: unknown): value is ThpPolicy {
  return value === 'always' || value === 'madvise' || value === 'never';
}

function isSafeToken(value: unknown): value is string {
  return typeof value === 'string' && /^[a-z0-9_-]{1,32}$/.test(value);
}

export function isBlockDevice(value: unknown): value is string {
  return typeof value === 'string' && /^(nvme\d+n\d+|sd[a-z]+|vd[a-z]+|xvd[a-z]+)$/.test(value);
}

function parsePositiveInteger(value: unknown): number | null {
  if (typeof value !== 'string' || !/^\d+$/.test(value)) return null;
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : null;
}

function isReadaheadKb(value: number): boolean {
  return Number.isInteger(value) && value >= 16 && value <= 4096 && (value & (value - 1)) === 0;
}

function parseRealtimeCommand(data: Readonly<Record<string, string | undefined>>): AdvancedCommand | null {
  const pid = parsePositiveInteger(data.pid);
  const priority = parsePositiveInteger(data.priority ?? '80');
  if (pid === null || pid <= 1) return null;
  if (priority === null || priority > 99) return null;
  return { action: 'applyRealtime', pid, priority };
}

export function parseAdvancedCommand(
  action: unknown,
  data: Readonly<Record<string, string | undefined>>,
): AdvancedCommand | null {
  if (typeof action !== 'string') return null;
  const handlers: Record<string, () => AdvancedCommand | null> = {
    applyThp: () => (isThpPolicy(data.policy) ? { action: 'applyThp', policy: data.policy } : null),
    applyTcp: () => (isSafeToken(data.algorithm) ? { action: 'applyTcp', algorithm: data.algorithm } : null),
    applyRealtime: () => parseRealtimeCommand(data),
    applyIoScheduler: () => {
      const ok = isBlockDevice(data.device) && isSafeToken(data.scheduler);
      return ok ? { action: 'applyIoScheduler', device: data.device!, scheduler: data.scheduler! } : null;
    },
    applyReadahead: () => {
      const kb = parsePositiveInteger(data.kb);
      const ok = isBlockDevice(data.device) && kb !== null && isReadaheadKb(kb);
      return ok ? { action: 'applyReadahead', device: data.device!, kb: kb! } : null;
    },
  };
  return handlers[action]?.() ?? null;
}

export {
  parseThp,
  parseRealtime,
  parseNuma,
  parseModules,
  parseBlockIo,
  parseTcp,
  parseRps,
  parseTiered,
  parseKernelHz,
  parseCpuCores,
  parseIrq,
} from './gui-advanced-parse-panels.js';

export {
  actionButton,
  parseActionResult,
  parseAdvancedSnapshot,
  severityBadge,
} from './gui-advanced-snapshot.js';
