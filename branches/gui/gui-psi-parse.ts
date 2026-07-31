// PSI dashboard: sparklines, slices, Flatpak/cgroup breakdown, triggers, remediation.
export type Resource = 'cpu' | 'memory' | 'io';
export type Metric = 'some' | 'full';
export type PsiLevel = 'ok' | 'warning' | 'critical';
export type Severity = 'healthy' | 'warning' | 'critical' | 'info';
export type NoticeLevel = 'success' | 'warning' | 'error';
export type PsiAction = 'baseline' | 'remediate' | 'toggle-trigger';
type RemediationAction =
  | 'renice_background'
  | 'ionice_idle'
  | 'drop_caches'
  | 'zram_compact'
  | 'oomd_kill';

interface PsiReading {
  readonly avg10: number | null;
}

interface ResourcePressure {
  readonly some: PsiReading | null;
  readonly full: PsiReading | null;
  readonly level: PsiLevel;
}

export interface SystemPressure {
  readonly cpu: ResourcePressure;
  readonly memory: ResourcePressure;
  readonly io: ResourcePressure;
  readonly bottleneck: Resource | null;
}

interface SlicePressure {
  readonly label: string;
  readonly memory: ResourcePressure | null;
  readonly level: PsiLevel;
}

interface RankedPressure {
  readonly name: string;
  readonly appId: string | null;
  readonly peakAvg10: number | null;
  readonly level: PsiLevel;
}

interface PsiAnomaly {
  readonly resource: Resource;
  readonly metric: Metric;
  readonly current: number;
  readonly baselineP99: number;
  readonly severity: 'warning' | 'critical';
}

interface TriggerAdvice {
  readonly resource: Resource;
  readonly metric: Metric;
  readonly recommendedPct: number;
  readonly reason: string;
}

interface PsiTrigger {
  readonly id: string;
  readonly resource: Resource;
  readonly metric: Metric;
  readonly thresholdPct: number;
  readonly windowLabel: 'avg10';
  readonly action: string;
  readonly cooldownSec: number;
  readonly enabled: boolean;
}

interface KernelCorrelation {
  readonly kind: string;
  readonly message: string;
}

interface ProcessSnapshot {
  readonly capturedAt: number;
  readonly topMemory: readonly { readonly name: string }[];
}

export interface PsiSnapshot {
  readonly system: SystemPressure;
  readonly history: SystemPressure[];
  readonly slices: SlicePressure[];
  readonly flatpak: RankedPressure[];
  readonly cgroups: RankedPressure[];
  readonly anomalies: PsiAnomaly[];
  readonly triggerAdvice: TriggerAdvice[];
  readonly triggers: PsiTrigger[];
  readonly kernelCorrelation: KernelCorrelation[];
  readonly snapshots: ProcessSnapshot[];
  readonly note: string;
}

export interface PsiViewOptions {
  readonly getPsiSnapshot: () => Promise<unknown>;
  readonly savePsiTriggers: (triggers: readonly PsiTrigger[]) => Promise<unknown>;
  readonly updatePsiBaseline: () => Promise<unknown>;
  readonly applyPsiRemediation: (action: RemediationAction) => Promise<unknown>;
  readonly authenticateFresh: () => Promise<unknown>;
  readonly notify?: (message: string, level: NoticeLevel) => void;
}

export const RESOURCES: readonly Resource[] = ['cpu', 'memory', 'io'];
const REMEDIATIONS: ReadonlySet<string> = new Set([
  'renice_background', 'ionice_idle', 'drop_caches', 'zram_compact', 'oomd_kill',
]);

export function isRemediationAction(value: unknown): value is RemediationAction {
  return typeof value === 'string' && REMEDIATIONS.has(value);
}

export {
  parseSystemPressure,
  parseHistory,
  parseSlices,
  parseRankedPressure,
  parseAnomalies,
  parseAdvice,
  parseTriggers,
  parseKernelCorrelation,
  parseProcessSnapshots,
} from './gui-psi-parse-panels.js';

export {
  actionError,
  actionSucceeded,
  badge,
  button,
  parsePsiSnapshot,
  psiLevelToSeverity,
  psiSparklineSeries,
} from './gui-psi-snapshot.js';
