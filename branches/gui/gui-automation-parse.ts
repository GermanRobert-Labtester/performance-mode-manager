// Profiles & Automation UI — schedules, triggers, condition builder.

import { escapeHtml } from './gui-dom.js';
import { t } from './i18n.js';
import { sanitizeErrorMessage } from '../shared/safe-error.js';
import { isJsonObject } from '../shared/safe-json.js';
import { textValue, finiteNumberOrNull } from './renderer-contracts.js';

export const PROFILE_OPTIONS = [
  'balanced', 'power-saver', 'performance', 'extreme-power', 'extreme-performance',
] as const;

export const SIGNAL_OPTIONS = [
  'time', 'power_source', 'battery_percent', 'temperature',
  'app_running', 'idle', 'screen', 'network',
] as const;

export type ProfileKey = typeof PROFILE_OPTIONS[number];
export type Signal = typeof SIGNAL_OPTIONS[number];
type LogicalOperator = 'and' | 'or';
type NoticeLevel = 'success' | 'error' | 'info';
type AutomationAction =
  | 'refresh'
  | 'toggle-enabled'
  | 'preview-all'
  | 'restore'
  | 'reset-defaults'
  | 'toggle-rule'
  | 'remove-rule'
  | 'preview-rule';
type BuilderAction = 'add-clause' | 'remove-clause' | 'save-rule' | 'evaluate';

const AUTOMATION_ACTIONS: readonly AutomationAction[] = [
  'refresh', 'toggle-enabled', 'preview-all', 'restore', 'reset-defaults',
  'toggle-rule', 'remove-rule', 'preview-rule',
];
const BUILDER_ACTIONS: readonly BuilderAction[] = ['add-clause', 'remove-clause', 'save-rule', 'evaluate'];

export type AutomationClause =
  | { readonly signal: 'time'; readonly startHour: number; readonly endHour: number; readonly days: readonly number[] }
  | { readonly signal: 'power_source'; readonly source: 'ac' | 'battery' | 'low_battery'; readonly lowBelowPercent: number | null }
  | { readonly signal: 'battery_percent'; readonly below: number }
  | { readonly signal: 'temperature'; readonly aboveC: number }
  | { readonly signal: 'app_running'; readonly executables: readonly string[] }
  | { readonly signal: 'idle'; readonly seconds: number }
  | { readonly signal: 'screen'; readonly state: 'on' | 'off' | 'locked' | 'presentation' }
  | { readonly signal: 'network'; readonly state: 'wifi' | 'ethernet' | 'metered' | 'offline' };

export interface AutomationRule {
  readonly id: string;
  readonly name: string;
  readonly enabled: boolean;
  readonly priority: number;
  readonly restoreOnExit: boolean;
  readonly conditions: { readonly op: LogicalOperator; readonly clauses: readonly AutomationClause[] };
  readonly action: { readonly type: 'applyProfile'; readonly params: { readonly profileKey: ProfileKey } };
}

export interface RulePreview {
  readonly ruleId: string | null;
  readonly wouldFire: boolean;
  readonly reason: string;
  readonly action: AutomationRule['action'] | null;
}

export interface AutomationSnapshot {
  readonly enabled: boolean;
  readonly activeRuleId: string | null;
  readonly currentProfile: ProfileKey | null;
  readonly rules: readonly AutomationRule[];
  readonly context: {
    readonly onBattery: boolean;
    readonly batteryPercent: number | null;
    readonly cpuTempC: number | null;
    readonly idleSeconds: number | null;
    readonly screenState: string;
    readonly networkState: string;
    readonly runningApps: readonly string[];
  };
  readonly evaluationPrimary: RulePreview | null;
}

export interface AutomationApi {
  readonly automationGetSnapshot: () => Promise<unknown>;
  readonly automationSaveRule: (rule: AutomationRule) => Promise<unknown>;
  readonly automationEvaluateConditions: (conditions: AutomationRule['conditions']) => Promise<unknown>;
  readonly automationSetEnabled: (payload: { readonly enabled: boolean }) => Promise<unknown>;
  readonly automationPreviewAll: () => Promise<unknown>;
  readonly automationPreviewRule: (payload: { readonly ruleId: string }) => Promise<unknown>;
  readonly automationRemoveRule: (ruleId: string) => Promise<unknown>;
  readonly automationRestorePrevious: () => Promise<unknown>;
  readonly automationResetDefaults: () => Promise<unknown>;
}

export interface AutomationViewOptions {
  readonly api: AutomationApi;
  readonly notify: (message: string, level: NoticeLevel) => void;
}

const SAFE_RULE_ID = /^[a-z0-9][a-z0-9._-]{2,63}$/i;
const SAFE_EXECUTABLE = /^[a-z0-9._+-]{1,64}$/i;



export function isProfileKey(value: unknown): value is ProfileKey {
  return typeof value === 'string' && PROFILE_OPTIONS.some(option => option === value);
}

export function isSignal(value: unknown): value is Signal {
  return typeof value === 'string' && SIGNAL_OPTIONS.some(option => option === value);
}

function isAutomationAction(value: unknown): value is AutomationAction {
  return typeof value === 'string' && AUTOMATION_ACTIONS.some(action => action === value);
}

function isBuilderAction(value: unknown): value is BuilderAction {
  return typeof value === 'string' && BUILDER_ACTIONS.some(action => action === value);
}

export function parseAutomationAction(value: unknown): AutomationAction | null {
  return isAutomationAction(value) ? value : null;
}

export function parseBuilderAction(value: unknown): BuilderAction | null {
  return isBuilderAction(value) ? value : null;
}

export function isRuleId(value: unknown): value is string {
  return typeof value === 'string' && SAFE_RULE_ID.test(value);
}

export function boundedInteger(value: unknown, min: number, max: number): number | null {
  const numeric = typeof value === 'number' ? value : Number(value);
  return Number.isSafeInteger(numeric) && numeric >= min && numeric <= max ? numeric : null;
}

export function stringList(value: unknown, limit: number): string[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, limit).flatMap((candidate) => {
    const text = textValue(candidate, 200);
    return text ? [text] : [];
  });
}

function parseTimeClause(value: Record<string, unknown>): AutomationClause | null {
  const startHour = boundedInteger(value.startHour, 0, 23);
  const endHour = boundedInteger(value.endHour, 0, 24);
  const days = Array.isArray(value.days)
    ? value.days.slice(0, 7).flatMap(candidate => {
      const day = boundedInteger(candidate, 0, 6);
      return day === null ? [] : [day];
    })
    : [];
  if (startHour === null || endHour === null) return null;
  return { signal: 'time', startHour, endHour, days };
}

function parsePowerSourceClause(value: Record<string, unknown>): AutomationClause | null {
  const lowBelowPercent = value.lowBelowPercent === undefined || value.lowBelowPercent === null
    ? null
    : boundedInteger(value.lowBelowPercent, 1, 99);
  if (value.lowBelowPercent != null && lowBelowPercent === null) return null;
  const source = value.source;
  if (source !== 'ac' && source !== 'battery' && source !== 'low_battery') return null;
  return { signal: 'power_source', source, lowBelowPercent };
}

function parseAppRunningClause(value: Record<string, unknown>): AutomationClause | null {
  const candidates = Array.isArray(value.executables) ? value.executables : [value.executable];
  const executables = candidates.slice(0, 32).flatMap((candidate) => {
    if (typeof candidate !== 'string' || !SAFE_EXECUTABLE.test(candidate)) return [];
    return [candidate.toLowerCase()];
  });
  if (executables.length === 0) return null;
  return { signal: 'app_running', executables: [...new Set(executables)] };
}

function parseScreenClause(value: Record<string, unknown>): AutomationClause | null {
  const state = value.state;
  if (state !== 'on' && state !== 'off' && state !== 'locked' && state !== 'presentation') return null;
  return { signal: 'screen', state };
}

function parseNetworkClause(value: Record<string, unknown>): AutomationClause | null {
  const state = value.state;
  if (state !== 'wifi' && state !== 'ethernet' && state !== 'metered' && state !== 'offline') return null;
  return { signal: 'network', state };
}

export function parseClause(value: unknown): AutomationClause | null {
  if (!isJsonObject(value) || !isSignal(value.signal)) return null;
  const parsers: Record<Signal, (row: Record<string, unknown>) => AutomationClause | null> = {
    time: parseTimeClause,
    power_source: parsePowerSourceClause,
    battery_percent: (row) => {
      const below = boundedInteger(row.below, 1, 99);
      return below === null ? null : { signal: 'battery_percent', below };
    },
    temperature: (row) => {
      const aboveC = boundedInteger(row.aboveC, 40, 110);
      return aboveC === null ? null : { signal: 'temperature', aboveC };
    },
    app_running: parseAppRunningClause,
    idle: (row) => {
      const seconds = boundedInteger(row.seconds, 30, 86_400);
      return seconds === null ? null : { signal: 'idle', seconds };
    },
    screen: parseScreenClause,
    network: parseNetworkClause,
  };
  return parsers[value.signal](value) ?? null;
}


export {
  automationActionSucceeded,
  collectClause,
  parseAutomationRule,
  parseAutomationSnapshot,
  parseRulePreview,
  renderClauseSignals,
  resultError,
} from './gui-automation-snapshot.js';
