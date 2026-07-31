// Apply the winning automation rule during a tick.

import type { AutomationContext, AutomationState } from './condition-types.js';
import type { AutomationTuning } from './profiles-automation-types.js';
import { writeState } from './rule-store.js';
import { ruleUsesAppSignal } from './app-exit-restore.js';
import { isJsonObject } from '../safe-json.js';
import type { AutomationAction, AutomationRule } from './condition-types.js';
import type { evaluateAutomationRules } from './condition-evaluator.js';

function profileKeyFromAction(action: AutomationAction | unknown): string | null {
  const row = isJsonObject(action) ? action : {};
  const params = isJsonObject(row.params) ? row.params : {};
  const key = params.profileKey;
  return typeof key === 'string' ? key : null;
}

type Primary = NonNullable<ReturnType<typeof evaluateAutomationRules>['primary']>;
type Evaluation = ReturnType<typeof evaluateAutomationRules>;

export async function applyPrimaryRule(args: {
  primary: Primary;
  context: AutomationContext;
  evaluation: Evaluation;
  state: AutomationState;
  stateFile: string;
  tuning: AutomationTuning;
  applyProfileKey: (
    profileKey: string,
    opts: { readonly ruleId?: string | null; readonly reason?: string },
  ) => Promise<Record<string, unknown>>;
  clearTickError: () => void;
}): Promise<Record<string, unknown>> {
  const {
    primary, context, evaluation, state, stateFile, tuning,
    applyProfileKey, clearTickError,
  } = args;
  const rule = primary.rule;
  const profileKey = profileKeyFromAction(primary.action);
  if (!profileKey) {
    await writeState(state, stateFile);
    return { fired: false, context, evaluation, error: 'No profile in action' };
  }

  const current = tuning.getCurrentProfileKey?.() ?? null;
  if (current === profileKey && state.activeRuleId === rule.id) {
    await writeState(state, stateFile);
    clearTickError();
    return { fired: true, unchanged: true, ruleId: rule.id, profileKey, context };
  }

  if (rule.restoreOnExit && ruleUsesAppSignal(rule)) {
    if (!state.appRestoreStack.length && current) {
      state.appRestoreStack.push(current);
    }
    state.activeAppRules[rule.id] = true;
  }

  const applied = await applyProfileKey(profileKey, {
    ruleId: rule.id,
    reason: primary.reason,
  });
  await writeState(state, stateFile);
  clearTickError();
  return {
    fired: true,
    ruleId: rule.id,
    profileKey,
    reason: primary.reason,
    applied,
    context,
    evaluation,
  };
}

export { profileKeyFromAction };
export type { AutomationRule };
