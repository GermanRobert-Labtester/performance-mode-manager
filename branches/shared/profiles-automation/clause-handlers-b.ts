// Clause handlers: app, idle, screen, network.
import type { AutomationContext } from './condition-types.js';
import {
  normalizeExecutable, runningApps, isScreenState, isNetworkState,
} from './clause-eval-utils.js';
import type { ClauseEvaluation } from './clause-eval-types.js';

type ClauseHandler = (
  clause: Record<string, unknown>,
  context: AutomationContext,
) => ClauseEvaluation;

function collectAppCandidates(clause: Record<string, unknown>): string[] {
  const candidates: string[] = [];
  for (const field of [clause.executable, clause.app]) {
    const one = normalizeExecutable(field);
    if (one) candidates.push(one);
  }
  if (Array.isArray(clause.executables)) {
    for (const e of clause.executables) {
      const norm = normalizeExecutable(e);
      if (norm) candidates.push(norm);
    }
  }
  return [...new Set(candidates)];
}

function evalAppRunning(clause: Record<string, unknown>, context: AutomationContext): ClauseEvaluation {
  const apps = runningApps(context);
  const unique = collectAppCandidates(clause);
  if (!unique.length) return { matched: false, reason: 'invalid app' };
  const hit = unique.find(target => apps.includes(target));
  const ok = Boolean(hit);
  return {
    matched: ok,
    reason: ok ? `app ${hit} running` : `apps ${unique.join(', ')} not running`,
  };
}

export const HANDLERS_B: Readonly<Record<string, ClauseHandler>> = {
  app_running: evalAppRunning,
  idle: (clause, context) => {
    const seconds = Number(clause.seconds ?? Number(clause.minutes) * 60);
    const idle = context.idleSeconds;
    if (!Number.isFinite(seconds) || typeof idle !== 'number' || !Number.isFinite(idle)) {
      return { matched: false, reason: 'idle unknown' };
    }
    const ok = idle >= seconds;
    return { matched: ok, reason: ok ? `idle ${idle}s` : `active (${idle}s)` };
  },
  screen: (clause, context) => {
    const state = clause.state;
    if (!isScreenState(state)) return { matched: false, reason: 'invalid screen state' };
    const current = context.screenState ?? 'on';
    const ok = current === state;
    return { matched: ok, reason: ok ? `screen ${state}` : `screen ${current}` };
  },
  network: (clause, context) => {
    const state = clause.state;
    if (!isNetworkState(state)) return { matched: false, reason: 'invalid network state' };
    const current = context.networkState ?? 'offline';
    const ok = current === state;
    return { matched: ok, reason: ok ? `network ${state}` : `network ${current}` };
  },
};
