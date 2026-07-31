// Automation condition signals and operators.

export const SIGNALS = Object.freeze([
  'time',
  'power_source',
  'battery_percent',
  'temperature',
  'app_running',
  'idle',
  'screen',
  'network',
] as const);

export const POWER_SOURCES = Object.freeze(['ac', 'battery', 'low_battery'] as const);

export const SCREEN_STATES = Object.freeze(['on', 'off', 'locked', 'presentation'] as const);

export const NETWORK_STATES = Object.freeze(['wifi', 'ethernet', 'metered', 'offline'] as const);

export const LOGICAL_OPS = Object.freeze(['and', 'or'] as const);

export type AutomationSignal = (typeof SIGNALS)[number];
export type PowerSource = (typeof POWER_SOURCES)[number];
export type ScreenState = (typeof SCREEN_STATES)[number];
export type NetworkState = (typeof NETWORK_STATES)[number];
export type LogicalOp = (typeof LOGICAL_OPS)[number];

export type AutomationClause =
  | { readonly signal: 'time'; readonly startHour: number; readonly endHour: number; readonly days?: readonly number[] }
  | { readonly signal: 'power_source'; readonly source: PowerSource; readonly lowBelowPercent?: number }
  | { readonly signal: 'battery_percent'; readonly below: number }
  | { readonly signal: 'temperature'; readonly aboveC: number; readonly maxC?: number }
  | { readonly signal: 'app_running'; readonly executables: readonly string[]; readonly executable?: string; readonly app?: string }
  | { readonly signal: 'idle'; readonly seconds: number; readonly minutes?: number }
  | { readonly signal: 'screen'; readonly state: ScreenState }
  | { readonly signal: 'network'; readonly state: NetworkState };

export interface AutomationConditions {
  readonly op: LogicalOp;
  readonly clauses: readonly AutomationClause[];
}

export interface AutomationAction {
  readonly type: 'applyProfile';
  readonly params: { readonly profileKey: string };
}

export interface AutomationRule {
  readonly id: string;
  readonly name: string;
  readonly enabled: boolean;
  readonly priority: number;
  readonly restoreOnExit?: boolean;
  readonly conditions: AutomationConditions;
  readonly action: AutomationAction;
  readonly updatedAt?: number;
}

export interface AutomationContext {
  readonly hour?: number;
  readonly dayOfWeek?: number;
  readonly minute?: number;
  readonly onBattery?: boolean;
  readonly onAc?: boolean;
  readonly hasBattery?: boolean;
  readonly batteryPercent?: number | null;
  readonly batteryStatus?: string | null;
  readonly dischargeW?: number | null;
  readonly lowBatteryThreshold?: number;
  readonly cpuTempC?: number | null;
  readonly tempC?: number | null;
  readonly cpuUsage?: number | null;
  readonly loadOne?: number | null;
  readonly idleSeconds?: number;
  readonly screenState?: ScreenState;
  readonly networkState?: NetworkState;
  readonly runningApps?: readonly string[];
  readonly runningExecutables?: readonly string[];
  readonly timestamp?: number;
}

export interface AutomationState {
  enabled: boolean;
  activeRuleId: string | null;
  restoreStack: string[];
  appRestoreStack: string[];
  activeAppRules: Record<string, boolean>;
  lastAppliedAt: number | null;
  lastContext: Partial<AutomationContext> | null;
}

export interface KnownAppTrigger {
  readonly id: string;
  readonly executables: readonly string[];
  readonly profileKey: string;
}

export const KNOWN_APP_TRIGGERS: readonly KnownAppTrigger[] = Object.freeze([
  { id: 'steam', executables: ['steam', 'steamwebhelper'], profileKey: 'extreme-performance' },
  { id: 'blender', executables: ['blender'], profileKey: 'performance' },
  { id: 'obs', executables: ['obs', 'obs-studio'], profileKey: 'performance' },
  { id: 'ide', executables: ['code', 'cursor', 'idea', 'pycharm', 'webstorm', 'goland', 'fleet'], profileKey: 'performance' },
]);

type ClauseDescriber = (clause: AutomationClause) => string;

const CLAUSE_DESCRIBERS: Readonly<Record<AutomationClause['signal'], ClauseDescriber>> = {
  time: (clause) => {
    const c = clause as Extract<AutomationClause, { signal: 'time' }>;
    return `time ${c.startHour ?? 0}-${c.endHour ?? 24}`;
  },
  power_source: (clause) => {
    const c = clause as Extract<AutomationClause, { signal: 'power_source' }>;
    return `power ${c.source ?? '?'}`;
  },
  battery_percent: (clause) => {
    const c = clause as Extract<AutomationClause, { signal: 'battery_percent' }>;
    return `battery < ${c.below ?? '?'}%`;
  },
  temperature: (clause) => {
    const c = clause as Extract<AutomationClause, { signal: 'temperature' }>;
    return `temp > ${c.aboveC ?? '?'}°C`;
  },
  app_running: (clause) => {
    const c = clause as Extract<AutomationClause, { signal: 'app_running' }>;
    return `app ${c.executable ?? c.app ?? '?'}`;
  },
  idle: (clause) => {
    const c = clause as Extract<AutomationClause, { signal: 'idle' }>;
    return `idle ≥ ${c.seconds ?? '?'}s`;
  },
  screen: (clause) => {
    const c = clause as Extract<AutomationClause, { signal: 'screen' }>;
    return `screen ${c.state ?? '?'}`;
  },
  network: (clause) => {
    const c = clause as Extract<AutomationClause, { signal: 'network' }>;
    return `network ${c.state ?? '?'}`;
  },
};

export function describeClause(clause: AutomationClause | null | undefined): string {
  if (!clause) return 'invalid';
  return CLAUSE_DESCRIBERS[clause.signal]?.(clause) ?? 'unknown';
}
