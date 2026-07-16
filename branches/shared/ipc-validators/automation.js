import { asProfileKey } from './profile.js';
import { LOGICAL_OPS, SIGNALS } from '../profiles-automation/condition-types.js';
import { normalizeRule } from '../profiles-automation/rule-store.js';

const SAFE_RULE_ID = /^[a-z0-9][a-z0-9._-]{2,63}$/i;

export function asAutomationRuleId(id) {
  return typeof id === 'string' && SAFE_RULE_ID.test(id) ? id : null;
}

export function asAutomationRule(rule) {
  return normalizeRule(rule, { existingId: rule?.id ?? null });
}

export function asAutomationConditions(payload) {
  if (!payload || typeof payload !== 'object') return null;
  const op = LOGICAL_OPS.includes(payload.op) ? payload.op : 'and';
  if (!Array.isArray(payload.clauses) || payload.clauses.length === 0 || payload.clauses.length > 8) return null;
  const clauses = [];
  for (const clause of payload.clauses) {
    if (!clause || typeof clause !== 'object' || !SIGNALS.includes(clause.signal)) return null;
    clauses.push(clause);
  }
  const profileKey = asProfileKey(payload.profileKey);
  const probe = normalizeRule({
    id: 'probe',
    name: 'probe',
    conditions: { op, clauses },
    action: { type: 'applyProfile', params: { profileKey: profileKey ?? 'balanced' } },
  });
  if (!probe) return null;
  return probe.conditions;
}

export function asAutomationEnabled(payload) {
  if (payload == null) return null;
  if (typeof payload === 'boolean') return payload;
  if (typeof payload === 'object' && typeof payload.enabled === 'boolean') return payload.enabled;
  return null;
}

export default {
  asAutomationRuleId,
  asAutomationRule,
  asAutomationConditions,
  asAutomationEnabled,
};