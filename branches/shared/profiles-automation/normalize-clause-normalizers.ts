// Per-signal clause normalizer map.
import { POWER_SOURCES, SCREEN_STATES, NETWORK_STATES } from './condition-types.js';
import type { AutomationClause } from './condition-types.js';
import { member, normalizeExecutable } from './normalize-clause-utils.js';

type ClauseNormalizer = (clause: Record<string, unknown>) => AutomationClause | null;

function collectExecutables(clause: Record<string, unknown>): string[] {
  const executables: string[] = [];
  if (clause.executable) {
    const one = normalizeExecutable(clause.executable);
    if (one) executables.push(one);
  }
  if (Array.isArray(clause.executables)) {
    for (const e of clause.executables) {
      const norm = normalizeExecutable(e);
      if (norm) executables.push(norm);
    }
  }
  if (clause.app) {
    const norm = normalizeExecutable(clause.app);
    if (norm) executables.push(norm);
  }
  return [...new Set(executables)];
}

function normalizeAppRunning(clause: Record<string, unknown>): AutomationClause | null {
  const executables = collectExecutables(clause);
  if (executables.length === 0) return null;
  return { signal: 'app_running', executables };
}

function normalizePowerSource(clause: Record<string, unknown>): AutomationClause | null {
  if (!member(POWER_SOURCES, clause.source)) return null;
  if (clause.lowBelowPercent == null) {
    return { signal: 'power_source', source: clause.source };
  }
  const low = Number(clause.lowBelowPercent);
  if (!Number.isFinite(low) || low < 1 || low > 99) return null;
  return { signal: 'power_source', source: clause.source, lowBelowPercent: Math.round(low) };
}

export const NORMALIZERS: Readonly<Record<string, ClauseNormalizer>> = {
  time: (clause) => {
    if (!Number.isFinite(Number(clause.startHour)) || !Number.isFinite(Number(clause.endHour))) return null;
    const days = Array.isArray(clause.days)
      ? clause.days.map(Number).filter(day => Number.isInteger(day) && day >= 0 && day <= 6)
      : undefined;
    return {
      signal: 'time',
      startHour: Math.max(0, Math.min(23, Number(clause.startHour))),
      endHour: Math.max(0, Math.min(24, Number(clause.endHour))),
      ...(days ? { days } : {}),
    };
  },
  power_source: normalizePowerSource,
  battery_percent: (clause) => {
    const below = Number(clause.below);
    if (!Number.isFinite(below) || below < 1 || below > 99) return null;
    return { signal: 'battery_percent', below: Math.round(below) };
  },
  temperature: (clause) => {
    const above = Number(clause.aboveC ?? clause.maxC);
    if (!Number.isFinite(above) || above < 40 || above > 110) return null;
    return { signal: 'temperature', aboveC: Math.round(above) };
  },
  app_running: normalizeAppRunning,
  idle: (clause) => {
    const seconds = Number(clause.seconds ?? (clause.minutes != null ? Number(clause.minutes) * 60 : NaN));
    if (!Number.isFinite(seconds) || seconds < 30 || seconds > 86_400) return null;
    return { signal: 'idle', seconds: Math.round(seconds) };
  },
  screen: (clause) =>
    member(SCREEN_STATES, clause.state) ? { signal: 'screen', state: clause.state } : null,
  network: (clause) =>
    member(NETWORK_STATES, clause.state) ? { signal: 'network', state: clause.state } : null,
};
