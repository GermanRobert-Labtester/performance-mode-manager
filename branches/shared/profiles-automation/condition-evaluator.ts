// Compose AND/OR rules such as: on battery AND temperature > 80°C.

import {
  LOGICAL_OPS,
  type AutomationAction,
  type AutomationContext,
  type AutomationRule,
  type LogicalOp,
} from './condition-types.js';
import { isJsonObject } from '../safe-json.js';
import { evaluateClause, type ClauseEvaluation } from './clause-evaluators.js';

export type { ClauseEvaluation };
export { evaluateClause };

function isLogicalOp(value: unknown): value is LogicalOp {
  return typeof value === 'string' && LOGICAL_OPS.some(op => op === value);
}

export interface ConditionsEvaluation {
  readonly matched: boolean;
  readonly op?: LogicalOp;
  readonly clauses?: readonly ClauseEvaluation[];
  readonly reasons: readonly string[];
}

export function evaluateConditions(conditions: unknown, context: AutomationContext = {}): ConditionsEvaluation {
  if (!isJsonObject(conditions)) return { matched: false, reasons: [] };
  const clauses = Array.isArray(conditions.clauses) ? conditions.clauses : [];
  if (clauses.length === 0) return { matched: false, reasons: [] };
  const op: LogicalOp = isLogicalOp(conditions.op) ? conditions.op : 'and';
  const results = clauses.map(c => evaluateClause(c, context));
  const matched = op === 'or'
    ? results.some(r => r.matched)
    : results.every(r => r.matched);
  return {
    matched,
    op,
    clauses: results,
    reasons: results.filter(r => r.matched).map(r => r.reason),
  };
}

export interface FiredRuleEvaluation {
  readonly fired: true;
  readonly rule: AutomationRule;
  readonly action: AutomationAction;
  readonly reason: string;
  readonly evaluation: ConditionsEvaluation;
}

export interface InactiveRuleEvaluation {
  readonly fired: false;
  readonly rule: AutomationRule | null | undefined;
  readonly evaluation?: ConditionsEvaluation;
}

export type RuleEvaluation = FiredRuleEvaluation | InactiveRuleEvaluation;

export function evaluateRule(rule: AutomationRule | null | undefined, context: AutomationContext = {}): RuleEvaluation {
  if (!rule || rule.enabled === false) return { fired: false, rule };
  const evalResult = evaluateConditions(rule.conditions, context);
  if (!evalResult.matched) return { fired: false, rule, evaluation: evalResult };
  return {
    fired: true,
    rule,
    action: rule.action ?? { type: 'applyProfile', params: { profileKey: 'balanced' } },
    reason: evalResult.reasons.join(` ${evalResult.op} `),
    evaluation: evalResult,
  };
}

export function evaluateAutomationRules(
  rules: readonly (AutomationRule | null | undefined)[] = [],
  context: AutomationContext = {},
) {
  const enabled = [...rules]
    .filter((rule): rule is AutomationRule => Boolean(rule && rule.enabled !== false))
    .sort((a, b) => b.priority - a.priority);
  const fired: FiredRuleEvaluation[] = [];
  for (const rule of enabled) {
    const result = evaluateRule(rule, context);
    if (result.fired) fired.push(result);
  }
  return {
    evaluated: enabled.length,
    fired,
    primary: fired[0] ?? null,
  };
}

export function dryRunRule(rule: AutomationRule | null | undefined, context: AutomationContext = {}) {
  const result = evaluateRule(rule, context);
  return {
    ruleId: rule?.id ?? null,
    ruleName: rule?.name ?? rule?.id ?? 'rule',
    wouldFire: result.fired,
    reason: result.fired ? result.reason : null,
    action: result.fired ? result.action : null,
    evaluation: result.evaluation ?? null,
  };
}
