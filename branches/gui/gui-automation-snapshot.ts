import { isJsonObject } from '../shared/safe-json.js';
import { textValue, finiteNumberOrNull } from './renderer-contracts.js';
import {
  boundedInteger,
  isProfileKey,
  isRuleId,
  parseClause,
  stringList,
} from './gui-automation-parse.js';
import type {
  AutomationClause,
  AutomationRule,
  AutomationSnapshot,
  RulePreview,
  Signal,
} from './gui-automation-parse.js';

export function parseAutomationRule(value: unknown): AutomationRule | null {
  if (!isJsonObject(value) || !isRuleId(value.id)) return null;
  const conditions = isJsonObject(value.conditions) ? value.conditions : null;
  const action = isJsonObject(value.action) ? value.action : null;
  const params = action && isJsonObject(action.params) ? action.params : null;
  const missingParts = !conditions || !action || !params;
  const profileKey = params?.profileKey;
  const badAction = action?.type !== 'applyProfile' || !isProfileKey(profileKey);
  if (missingParts || badAction || !isProfileKey(profileKey)) return null;
  const rawClauses = Array.isArray(conditions.clauses) ? conditions.clauses : [];
  const clauses = rawClauses
    .slice(0, 8).flatMap((candidate) => {
      const clause = parseClause(candidate);
      return clause ? [clause] : [];
    });
  if (clauses.length === 0 || clauses.length !== rawClauses.length) return null;
  return {
    id: value.id,
    name: textValue(value.name, 80) ?? value.id,
    enabled: value.enabled !== false,
    priority: boundedInteger(value.priority, 0, 100) ?? 50,
    restoreOnExit: value.restoreOnExit === true,
    conditions: { op: conditions.op === 'or' ? 'or' : 'and', clauses },
    action: { type: 'applyProfile', params: { profileKey } },
  };
}

export function parseRulePreview(value: unknown): RulePreview | null {
  if (!isJsonObject(value)) return null;
  const actionParams = isJsonObject(value.action) && value.action.type === 'applyProfile' && isJsonObject(value.action.params)
    ? value.action.params
    : null;
  const previewProfileKey = actionParams?.profileKey;
  const action = actionParams && isProfileKey(previewProfileKey)
    ? { type: 'applyProfile' as const, params: { profileKey: previewProfileKey } }
    : null;
  return {
    ruleId: isRuleId(value.ruleId) ? value.ruleId : null,
    wouldFire: value.wouldFire === true || value.fired === true,
    reason: textValue(value.reason) ?? '',
    action,
  };
}

export function parseAutomationSnapshot(value: unknown): AutomationSnapshot | null {
  if (!isJsonObject(value)) return null;
  const context = isJsonObject(value.context) ? value.context : {};
  const evaluation = isJsonObject(value.evaluation) ? value.evaluation : {};
  const rules = Array.isArray(value.rules) ? value.rules.slice(0, 200).flatMap((candidate) => {
    const rule = parseAutomationRule(candidate);
    return rule ? [rule] : [];
  }) : [];
  return {
    enabled: value.enabled === true,
    activeRuleId: isRuleId(value.activeRuleId) ? value.activeRuleId : null,
    currentProfile: isProfileKey(value.currentProfile) ? value.currentProfile : null,
    rules,
    context: {
      onBattery: context.onBattery === true,
      batteryPercent: finiteNumberOrNull(context.batteryPercent),
      cpuTempC: finiteNumberOrNull(context.cpuTempC),
      idleSeconds: finiteNumberOrNull(context.idleSeconds),
      screenState: textValue(context.screenState, 80) ?? '—',
      networkState: textValue(context.networkState, 80) ?? '—',
      runningApps: stringList(context.runningApps, 100),
    },
    evaluationPrimary: parseRulePreview(evaluation.primary),
  };
}

export function resultError(value: unknown): string | null {
  return isJsonObject(value) ? textValue(value.error) : null;
}

export function automationActionSucceeded(value: unknown): boolean {
  return isJsonObject(value) && value.success === true;
}

export function renderClauseSignals(rule: AutomationRule): string {
  return rule.conditions.clauses.map(clause => clause.signal).join(` ${rule.conditions.op} `);
}

function fieldValue(row: Element, name: string): string | null {
  const field = row.querySelector<HTMLInputElement | HTMLSelectElement>(`[data-field="${name}"]`);
  return field?.value ?? null;
}

export function collectClause(row: Element, signal: Signal): AutomationClause | null {
  const builders: Record<Signal, () => unknown> = {
    time: () => ({ signal, startHour: fieldValue(row, 'startHour'), endHour: fieldValue(row, 'endHour') }),
    power_source: () => ({ signal, source: fieldValue(row, 'source') }),
    battery_percent: () => ({ signal, below: fieldValue(row, 'below') }),
    temperature: () => ({ signal, aboveC: fieldValue(row, 'aboveC') }),
    app_running: () => ({ signal, executables: [fieldValue(row, 'executable')?.trim().toLowerCase()] }),
    idle: () => ({ signal, seconds: fieldValue(row, 'seconds') }),
    screen: () => ({ signal, state: fieldValue(row, 'state') }),
    network: () => ({ signal, state: fieldValue(row, 'state') }),
  };
  return parseClause(builders[signal]());
}

