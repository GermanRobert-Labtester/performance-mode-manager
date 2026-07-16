// Rule-based automation engine — profiles by temperature, power, workload, time, or app.
// Legacy API retained for optimization-loop; full condition builder lives in profiles-automation/.

import { evaluateClause, evaluateAutomationRules } from '../profiles-automation/condition-evaluator.js';

export const TRIGGER_KINDS = Object.freeze(['temperature', 'power', 'workload', 'time', 'app']);

function legacyRuleToModern(rule) {
  if (rule?.conditions?.clauses) return rule;
  const kind = rule?.kind;
  const threshold = rule?.threshold ?? {};
  switch (kind) {
    case 'temperature':
      return {
        ...rule,
        conditions: {
          op: 'and',
          clauses: [{ signal: 'temperature', aboveC: threshold.maxC ?? 85 }],
        },
      };
    case 'power':
      return {
        ...rule,
        conditions: {
          op: 'and',
          clauses: [{ signal: 'power_source', source: threshold.onBattery ? 'battery' : 'ac' }],
        },
      };
    case 'workload':
      return {
        ...rule,
        conditions: {
          op: 'and',
          clauses: [{ signal: 'app_running', executable: threshold.workload }],
        },
      };
    case 'time':
      return {
        ...rule,
        conditions: {
          op: 'and',
          clauses: [{
            signal: 'time',
            startHour: threshold.startHour,
            endHour: threshold.endHour,
          }],
        },
      };
    case 'app':
      return {
        ...rule,
        conditions: {
          op: 'and',
          clauses: [{ signal: 'app_running', executable: threshold.app }],
        },
      };
    default:
      return rule;
  }
}

export function evaluateRule(rule, context = {}) {
  if (!rule || rule.enabled === false) return { fired: false };
  if (rule.kind && !rule.conditions) {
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

export function evaluateAutomation(rules = [], context = {}) {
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

export const DEFAULT_RULES = Object.freeze([
  { id: 'thermal-throttle', kind: 'temperature', enabled: true, threshold: { maxC: 90 }, action: { type: 'applyProfile', params: { profileKey: 'balanced' } } },
  { id: 'battery-saver', kind: 'power', enabled: true, threshold: { onBattery: true }, action: { type: 'applyProfile', params: { profileKey: 'power-saver' } } },
  { id: 'gaming-boost', kind: 'workload', enabled: false, threshold: { workload: 'gaming' }, action: { type: 'applyProfile', params: { profileKey: 'extreme-performance' } } },
]);