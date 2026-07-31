// PSI parsing, classification, cgroup/slice analysis, baselines, triggers.
import { parseMemoryPsi, type MemoryPsi, type PsiEntry } from './memory-intelligence.js';

export type PsiResource = 'cpu' | 'memory' | 'io';
export type PsiMetric = 'some' | 'full';
export type PsiWindow = 'avg10' | 'avg60' | 'avg300';
export type PsiLevel = 'ok' | 'warning' | 'critical';

export const PSI_RESOURCES: readonly PsiResource[] = Object.freeze(['cpu', 'memory', 'io']);
export const PSI_METRICS: readonly PsiMetric[] = Object.freeze(['some', 'full']);
export const PSI_STALL_WARN = 1;
export const PSI_STALL_CRITICAL = 5;

export interface SliceCgroupPath {
  readonly id: string;
  readonly label: string;
  readonly path: string;
}

export const SLICE_CGROUP_PATHS: readonly SliceCgroupPath[] = Object.freeze([
  { id: 'system', label: 'System services', path: '/sys/fs/cgroup/system.slice' },
  { id: 'user', label: 'User session', path: '/sys/fs/cgroup/user.slice' },
  { id: 'machine', label: 'VMs / containers', path: '/sys/fs/cgroup/machine.slice' },
]);

export interface PsiTrigger {
  readonly id?: string;
  readonly resource: PsiResource;
  readonly metric: PsiMetric;
  readonly thresholdPct: number;
  readonly windowLabel?: PsiWindow;
  readonly action: string;
  readonly cooldownSec?: number;
  readonly enabled: boolean;
}

export const DEFAULT_PSI_TRIGGERS: readonly PsiTrigger[] = Object.freeze([
  {
    id: 'mem-some-warn',
    resource: 'memory',
    metric: 'some',
    thresholdPct: 5,
    windowLabel: 'avg10',
    action: 'notify',
    cooldownSec: 60,
    enabled: true,
  },
  {
    id: 'mem-full-crit',
    resource: 'memory',
    metric: 'full',
    thresholdPct: 10,
    windowLabel: 'avg10',
    action: 'snapshot',
    cooldownSec: 120,
    enabled: true,
  },
  {
    id: 'io-some-warn',
    resource: 'io',
    metric: 'some',
    thresholdPct: 5,
    windowLabel: 'avg10',
    action: 'notify',
    cooldownSec: 90,
    enabled: true,
  },
]);

export interface PsiRemediationAction {
  readonly label: string;
  readonly requiresAuth: boolean;
}

export const PSI_REMEDIATION_ACTIONS: Readonly<Record<string, PsiRemediationAction>> = Object.freeze({
  notify: { label: 'Desktop notification', requiresAuth: false },
  snapshot: { label: 'Capture process snapshot', requiresAuth: false },
  renice_background: { label: 'Renice background tasks +5', requiresAuth: false },
  ionice_idle: { label: 'Set idle I/O class on background tasks', requiresAuth: false },
  drop_caches: { label: 'Drop clean page caches', requiresAuth: true },
  zram_compact: { label: 'Trigger zram compaction hint', requiresAuth: true },
  oomd_kill: { label: 'Terminate lowest-priority memory hog', requiresAuth: false },
});

export interface ResourcePsiSummary {
  readonly resource: PsiResource;
  readonly some: PsiEntry | null;
  readonly full: PsiEntry | null;
  readonly peakAvg10: number | null;
  readonly level: PsiLevel;
}

export interface SystemPsiSummary {
  readonly cpu: ResourcePsiSummary;
  readonly memory: ResourcePsiSummary;
  readonly io: ResourcePsiSummary;
  readonly bottleneck: PsiResource | null;
}

interface BaselineMetric {
  readonly resource: PsiResource;
  readonly metric: PsiMetric;
  readonly mean: number;
  readonly p95: number;
  readonly p99: number;
  readonly count: number;
}

export interface PsiBaseline {
  readonly metrics: BaselineMetric[];
  readonly sampleCount: number;
  readonly computedAt: number;
}

export interface PsiAnomaly {
  readonly resource: PsiResource;
  readonly metric: PsiMetric;
  readonly current: number;
  readonly baselineP99: number;
  readonly severity: 'warning' | 'critical';
}

export interface CgroupPressureRow {
  readonly path: string;
  readonly name: string;
  readonly psi?: MemoryPsi;
  readonly cpu?: MemoryPsi | null;
  readonly memory?: MemoryPsi | null;
  readonly io?: MemoryPsi | null;
  readonly peakAvg10: number | null;
  readonly id?: string;
  readonly label?: string;
  readonly appId?: string | null;
  readonly level?: PsiLevel;
}

export {
  parsePressureFile,
  normalizePsiTrigger,
  classifyPsiStall,
  summarizeResourcePsi,
  buildSystemPsiSummary,
  buildSparklineSeries,
  buildTriggerKernelString,
  thresholdPctToKernelTrigger,
  evaluateTrigger,
  parseCgroupPressure,
  isFlatpakCgroupPath,
  flatpakAppIdFromPath,
  rankCgroupsByPressure,
  buildSliceSummary,
} from './psi-core.js';

export {
  correlateKernelEvents,
  normalizePsiBaseline,
  computePsiBaseline,
  detectPsiAnomalies,
  recommendTriggerThresholds,
  buildPsiMotdLine,
  buildPsiReportSection,
  pickOomdKillCandidate,
  type KernelPsiEvent,
  type OomKillCandidate,
} from './psi-analysis.js';
