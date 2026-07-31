import { asProfileKey } from './profile.js';
import { LOGICAL_OPS, SIGNALS } from '../profiles-automation/condition-types.js';
import { normalizeRule } from '../profiles-automation/rule-store.js';
import { isJsonObject } from '../safe-json.js';

const SAFE_RULE_ID = /^[a-z0-9][a-z0-9._-]{2,63}$/i;

export function asAutomationRuleId(id: unknown): string | null {
  return typeof id === 'string' && SAFE_RULE_ID.test(id) ? id : null;
}

export function asAutomationRule(rule: unknown): unknown {
  // Let normalizeRule validate the submitted id. Passing it as `existingId`
  // bypassed SAFE_ID and could preserve attacker-controlled identifiers.
  return normalizeRule(rule);
}

export function asAutomationConditions(payload: unknown): unknown {
  if (!isJsonObject(payload)) return null;
  const op =
    typeof payload.op === 'string' && LOGICAL_OPS.some(candidate => candidate === payload.op) ? payload.op : 'and';
  if (!Array.isArray(payload.clauses) || payload.clauses.length === 0 || payload.clauses.length > 8)
    return null;
  const clauses: Record<string, unknown>[] = [];
  for (const clause of payload.clauses) {
    if (
      !isJsonObject(clause) ||
      typeof clause.signal !== 'string' ||
      !SIGNALS.some(candidate => candidate === clause.signal)
    )
      return null;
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

export function asAutomationEnabled(payload: unknown): boolean | null {
  if (payload == null) return null;
  if (typeof payload === 'boolean') return payload;
  if (isJsonObject(payload) && typeof payload.enabled === 'boolean') return payload.enabled;
  return null;
}

export default {
  asAutomationRuleId,
  asAutomationRule,
  asAutomationConditions,
  asAutomationEnabled,
};
