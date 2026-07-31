// App-exit restore logic for profiles automation.

import { PROFILES } from '../tuning/core-profiles.js';
import type { AutomationContext, AutomationRule, AutomationState } from './condition-types.js';
import type { AutomationTuning } from './profiles-automation-types.js';
import { writeState } from './rule-store.js';

export function ruleUsesAppSignal(rule: AutomationRule): boolean {
  const clauses = rule?.conditions?.clauses ?? [];
  return clauses.some(c => c.signal === 'app_running');
}

function executablesForRule(rule: AutomationRule): string[] {
  return rule.conditions?.clauses
    ?.filter(c => c.signal === 'app_running')
    ?.flatMap(c => c.executables ?? (c.executable ? [c.executable] : []))
    ?? [];
}

export async function handleAppExitRestoration(args: {
  rules: readonly AutomationRule[];
  state: AutomationState;
  context: AutomationContext;
  tuning: AutomationTuning;
  stateFile: string;
}): Promise<void> {
  const { rules, state, context, tuning, stateFile } = args;
  const appRules = rules.filter(r => r.restoreOnExit && r.enabled !== false && ruleUsesAppSignal(r));
  if (!appRules.length) return;
  const apps = new Set((context.runningApps ?? []).map(a => String(a).toLowerCase()));
  let restored = false;
  for (const rule of appRules) {
    const wasActive = state.activeAppRules[rule.id];
    const running = executablesForRule(rule).some(e => apps.has(String(e).toLowerCase()));
    if (wasActive && !running) {
      delete state.activeAppRules[rule.id];
      const previous = state.appRestoreStack.pop();
      if (previous) {
        const profile = PROFILES[previous];
        if (profile) {
          await tuning.applyProfile(profile, previous);
          state.activeRuleId = null;
          restored = true;
        }
      }
    } else if (running) {
      state.activeAppRules[rule.id] = true;
    }
  }
  if (restored) await writeState(state, stateFile);
}
