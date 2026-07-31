// Stability, responsiveness, and deep power: watchdog, OOM, scheduler, priorities, C-states.
import { escapeHtml, loadingState, section } from './gui-dom.js';
import { warn as logWarn } from './log.js';
import { t } from './i18n.js';
import { SEMANTIC_SEVERITY } from '../shared/monitoring/advanced-tuning-intelligence.js';
import { isJsonObject } from '../shared/safe-json.js';
import { textValue, finiteNumberOrNull } from './renderer-contracts.js';

export type Severity = 'healthy' | 'warning' | 'critical' | 'info';
type NoticeLevel = 'success' | 'warning' | 'error';
export type StabilityAction = 'watchdog' | 'panic' | 'scheduler-preset' | 'nice' | 'ionice' | 'cpulimit' | 'systemd-wdt';
type WatchdogKey = 'watchdog' | 'softlockup_panic' | 'nmi_watchdog' | 'watchdog_thresh' | 'hung_task_timeout_secs';
type PanicKey = 'panic' | 'panic_on_oops' | 'panic_on_warn' | 'unknown_nmi_panic';
type SchedulerPresetId = 'balanced' | 'zen-desktop' | 'server-throughput';

export type StabilityCommand =
  | { readonly action: 'watchdog'; readonly key: WatchdogKey; readonly value: number }
  | { readonly action: 'panic'; readonly key: PanicKey; readonly value: number }
  | { readonly action: 'scheduler-preset'; readonly preset: SchedulerPresetId }
  | { readonly action: 'nice'; readonly pid: number; readonly nice: number }
  | { readonly action: 'ionice'; readonly pid: number; readonly ioClass: number; readonly level: number }
  | { readonly action: 'cpulimit'; readonly pid: number; readonly limit: number }
  | { readonly action: 'systemd-wdt' };

interface SysctlValue {
  readonly key: string;
  readonly current: number | null;
}

interface SysctlRecommendation {
  readonly key: string;
  readonly recommended: number;
}

interface WatchdogPanel {
  readonly values: SysctlValue[];
  readonly recommendations: SysctlRecommendation[];
  readonly hardware: { readonly devWatchdog: boolean; readonly sp5100Loaded: boolean };
  readonly systemdNote: string;
}

interface PanicPanel {
  readonly panic: SysctlValue[];
  readonly kdumpOperational: boolean;
}

interface OomPanel {
  readonly events: readonly { readonly comm: string; readonly pid: number }[];
  readonly psiLevel: string;
  readonly suggestion: string | null;
}

interface HungPanel {
  readonly tasks: readonly { readonly comm: string; readonly pid: number; readonly seconds: number }[];
  readonly timeoutSecs: number | null;
  readonly note: string;
}

interface SchedulerPanel {
  readonly tunables: readonly { readonly key: string; readonly current: number | null }[];
  readonly presets: readonly { readonly id: SchedulerPresetId; readonly label: string }[];
  readonly scheduler: string;
}

interface PriorityRule {
  readonly label: string;
  readonly nice: number;
  readonly ioniceClass: number;
  readonly ioniceLevel: number;
}

interface PrioritiesPanel {
  readonly audited: readonly {
    readonly pid: number;
    readonly name: string;
    readonly nice: number;
    readonly mismatch: boolean;
    readonly rule: PriorityRule | null;
  }[];
  readonly highCpu: readonly { readonly pid: number; readonly name: string; readonly cpu: number }[];
  readonly cpulimitAvailable: boolean;
}

interface CstatesPanel {
  readonly states: readonly { readonly name: string; readonly residencyPct: number | null }[];
  readonly issues: readonly string[];
}

interface PowerPanel {
  readonly conflicts: readonly { readonly a: string; readonly b: string }[];
  readonly active: readonly string[];
}

interface CompositorPanel {
  readonly wayland: boolean;
  readonly kwinLogEnabled: boolean;
  readonly compositorHealth: string;
  readonly lagCount: number;
  readonly dropCount: number;
  readonly compositorNote: string;
  readonly inputLatencyNote: string;
  readonly recentWarnings: readonly { readonly message: string }[];
}

export interface StabilitySnapshot {
  readonly alerts: readonly string[];
  readonly watchdog: WatchdogPanel | null;
  readonly panicKdump: PanicPanel | null;
  readonly oom: OomPanel | null;
  readonly hung: HungPanel | null;
  readonly scheduler: SchedulerPanel | null;
  readonly priorities: PrioritiesPanel | null;
  readonly cstates: CstatesPanel | null;
  readonly power: PowerPanel | null;
  readonly compositor: CompositorPanel | null;
}

export interface StabilityViewOptions {
  readonly getDesktopStabilitySnapshot: (workload?: string) => Promise<unknown>;
  readonly applyWatchdogSysctl: (key: WatchdogKey, value: number) => Promise<unknown>;
  readonly applyPanicSysctl: (key: PanicKey, value: number) => Promise<unknown>;
  readonly applySchedulerPreset: (id: SchedulerPresetId) => Promise<unknown>;
  readonly applyProcessNice: (pid: number, nice: number) => Promise<unknown>;
  readonly applyProcessIonice: (pid: number, ioClass: number, level: number) => Promise<unknown>;
  readonly applyCpulimit: (pid: number, percent: number) => Promise<unknown>;
  readonly setSystemdWatchdog: (runtime: '30s', reboot: '10min') => Promise<unknown>;
  readonly authenticateFresh: () => Promise<unknown>;
  readonly notify?: (message: string, level: NoticeLevel) => void;
}

const WATCHDOG_KEYS: ReadonlySet<string> = new Set([
  'watchdog', 'softlockup_panic', 'nmi_watchdog', 'watchdog_thresh', 'hung_task_timeout_secs',
]);
const PANIC_KEYS: ReadonlySet<string> = new Set(['panic', 'panic_on_oops', 'panic_on_warn', 'unknown_nmi_panic']);
const PRESET_IDS: readonly SchedulerPresetId[] = ['balanced', 'zen-desktop', 'server-throughput'];


export function numberFromText(value: unknown): number | null {
  if (typeof value !== 'string' || !/^-?\d+(?:\.\d+)?$/.test(value)) return null;
  return finiteNumberOrNull(Number(value));
}


export function positivePid(value: unknown): number | null {
  const parsed = numberFromText(value);
  return parsed !== null && Number.isSafeInteger(parsed) && parsed > 1 ? parsed : null;
}

export function isWatchdogKey(value: unknown): value is WatchdogKey {
  return typeof value === 'string' && WATCHDOG_KEYS.has(value);
}

export function isPanicKey(value: unknown): value is PanicKey {
  return typeof value === 'string' && PANIC_KEYS.has(value);
}

export function isPresetId(value: unknown): value is SchedulerPresetId {
  return typeof value === 'string' && PRESET_IDS.some(id => id === value);
}

export function inRange(value: number | null, min: number, max: number): value is number {
  return value !== null && value >= min && value <= max;
}


export function parseStabilityCommand(
  action: unknown,
  data: Readonly<Record<string, string | undefined>>,
): StabilityCommand | null {
  if (typeof action !== 'string') return null;
  const build = STABILITY_COMMAND_BUILDERS[action];
  return build ? build(data) : null;
}

const STABILITY_COMMAND_BUILDERS: Record<string, (data: Readonly<Record<string, string | undefined>>) => StabilityCommand | null> = {
    watchdog: (data) => {
      const value = numberFromText(data.value);
      if (!isWatchdogKey(data.key) || !inRange(value, 0, 1_000_000)) return null;
      return { action: 'watchdog', key: data.key, value: Math.trunc(value) };
    },
    panic: (data) => {
      const value = numberFromText(data.value);
      if (!isPanicKey(data.key) || !inRange(value, 0, 1_000_000)) return null;
      return { action: 'panic', key: data.key, value: Math.trunc(value) };
    },
    'scheduler-preset': (data) => (
      isPresetId(data.preset) ? { action: 'scheduler-preset', preset: data.preset } : null
    ),
    nice: (data) => {
      const pid = positivePid(data.pid);
      const nice = numberFromText(data.nice);
      const niceOk = nice !== null && Number.isInteger(nice) && nice >= -20 && nice <= 19;
      if (pid === null || !niceOk) return null;
      return { action: 'nice', pid, nice: nice! };
    },
    ionice: (data) => {
      const pid = positivePid(data.pid);
      const ioClass = numberFromText(data.class);
      const level = numberFromText(data.level);
      const classOk = ioClass !== null && [1, 2, 3].includes(ioClass);
      const levelOk = level !== null && Number.isInteger(level) && level >= 0 && level <= 7;
      if (pid === null || !classOk || !levelOk) return null;
      return { action: 'ionice', pid, ioClass: ioClass!, level: level! };
    },
    cpulimit: (data) => {
      const pid = positivePid(data.pid);
      const limit = numberFromText(data.limit);
      if (pid === null || !inRange(limit, 1, 100)) return null;
      return { action: 'cpulimit', pid, limit };
    },
    'systemd-wdt': (data) => ({ action: 'systemd-wdt' }),
  
};



export function stringList(value: unknown, limit = 50): string[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, limit).flatMap(item => {
    const text = textValue(item);
    return text ? [text] : [];
  });
}

export {
  parseWatchdog,
  parsePanic,
  parseOom,
} from './gui-stability-snapshot.js';
export { parsePriorities } from './gui-stability-priorities.js';
export {
  actionResult,
  badge,
  button,
  parseStabilitySnapshot,
  parseHung,
  parseScheduler,
  parseCstates,
  parsePower,
  parseCompositor,
} from './gui-stability-snapshot-part2.js';
