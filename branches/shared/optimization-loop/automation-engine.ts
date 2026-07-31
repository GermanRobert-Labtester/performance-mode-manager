// Rule-based automation engine — profiles by temperature, power, workload, time, or app.
// Legacy API retained for optimization-loop; full condition builder lives in profiles-automation/.

import { evaluateClause, evaluateAutomationRules } from '../profiles-automation/condition-evaluator.js';
import type {
  AutomationAction,
  AutomationContext,
  AutomationRule,
} from '../profiles-automation/condition-types.js';

export const TRIGGER_KINDS = Object.freeze(['temperature', 'power', 'workload', 'time', 'app'] as const);
export type LegacyTriggerKind = (typeof TRIGGER_KINDS)[number];

interface LegacyAutomationRule {
  readonly id: string;
  readonly name?: string;
  readonly kind: LegacyTriggerKind;
  readonly enabled?: boolean;
  readonly priority?: number;
  readonly threshold?: {
    readonly maxC?: number;
    readonly onBattery?: boolean;
    readonly workload?: string;
    readonly startHour?: number;
    readonly endHour?: number;
    readonly app?: string;
  };
  readonly action?: AutomationAction;
}

type LoopAutomationRule = AutomationRule | LegacyAutomationRule;
type LoopAutomationContext = AutomationContext & {
  readonly workload?: string;
  readonly suggestedProfile?: string;
};

function isModernRule(rule: LoopAutomationRule): rule is AutomationRule {
  return 'conditions' in rule && Array.isArray(rule.conditions?.clauses);
}

function legacyClauses(
  kind: LegacyTriggerKind | undefined,
  threshold: NonNullable<LegacyAutomationRule['threshold']>,
): AutomationRule['conditions']['clauses'] {
  const builders: Record<LegacyTriggerKind, () => AutomationRule['conditions']['clauses']> = {
    temperature: () => [{ signal: 'temperature', aboveC: threshold.maxC ?? 85 }],
    power: () => [{ signal: 'power_source', source: threshold.onBattery ? 'battery' : 'ac' }],
    workload: () => [{ signal: 'app_running', executable: threshold.workload ?? 'unknown', executables: [] }],
    time: () => [{
      signal: 'time',
      startHour: threshold.startHour ?? 0,
      endHour: threshold.endHour ?? 24,
    }],
    app: () => [{ signal: 'app_running', executable: threshold.app ?? 'unknown', executables: [] }],
  };
  return kind && builders[kind] ? builders[kind]() : [];
}

function legacyRuleToModern(rule: LoopAutomationRule): AutomationRule {
  if (isModernRule(rule)) return rule;
  const threshold = rule?.threshold ?? {};
  return {
    id: rule.id,
    name: rule.name ?? rule.id,
    enabled: rule.enabled !== false,
    priority: rule.priority ?? 0,
    action: rule.action ?? { type: 'applyProfile', params: { profileKey: 'balanced' } },
    conditions: {
      op: 'and',
      clauses: legacyClauses(rule?.kind, threshold),
    },
  };
}

export function evaluateRule(
  rule: LoopAutomationRule | null | undefined,
  context: LoopAutomationContext = {},
) {
  if (!rule || rule.enabled === false) return { fired: false };
  if (!isModernRule(rule)) {
    const modern = legacyRuleToModern(rule);
    const mapped = {
      ...context,
      cpuTempC: context.cpuTempC ?? context.tempC,
      runningApps: context.runningApps ?? context.runningExecutables ?? [],
    };
    const result = evaluateClause(modern.conditions.clauses[0], mapped);
    if (!result.matched) return { fired: false };
    return {
      fired: true,
      action: rule.action ?? { type: 'applyProfile', params: { profileKey: 'balanced' } },
      reason: result.reason,
    };
  }
  const evalResult = evaluateAutomationRules([rule], context);
  const primary = evalResult.primary;
  if (!primary) return { fired: false };
  return {
    fired: true,
    action: primary.action,
    reason: primary.reason,
    rule: primary.rule,
  };
}

export function evaluateAutomation(
  rules: readonly LoopAutomationRule[] = [],
  context: LoopAutomationContext = {},
) {
  const modern = rules.map(legacyRuleToModern);
  const result = evaluateAutomationRules(modern, {
    ...context,
    cpuTempC: context.cpuTempC ?? context.tempC,
    runningApps: context.runningApps ?? context.runningExecutables ?? [],
  });
  return {
    evaluated: result.evaluated,
    fired: result.fired.map(f => ({ rule: f.rule, action: f.action, reason: f.reason })),
    primary: result.primary
      ? { rule: result.primary.rule, action: result.primary.action, reason: result.primary.reason }
      : null,
  };
}

export const DEFAULT_RULES: readonly LegacyAutomationRule[] = Object.freeze([
  { id: 'thermal-throttle', kind: 'temperature', enabled: true, threshold: { maxC: 90 }, action: { type: 'applyProfile', params: { profileKey: 'balanced' } } },
  { id: 'battery-saver', kind: 'power', enabled: true, threshold: { onBattery: true }, action: { type: 'applyProfile', params: { profileKey: 'power-saver' } } },
  { id: 'gaming-boost', kind: 'workload', enabled: false, threshold: { workload: 'gaming' }, action: { type: 'applyProfile', params: { profileKey: 'extreme-performance' } } },
]);
