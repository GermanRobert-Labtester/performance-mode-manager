// Compose AND/OR rules such as: on battery AND temperature > 80°C.

import {
  POWER_SOURCES, SCREEN_STATES, NETWORK_STATES, LOGICAL_OPS,
} from './condition-types.js';

function inHourRange(hour, startHour, endHour) {
  if (!Number.isFinite(hour) || !Number.isFinite(startHour) || !Number.isFinite(endHour)) return false;
  if (startHour <= endHour) return hour >= startHour && hour < endHour;
  return hour >= startHour || hour < endHour;
}

function matchDays(day, days) {
  if (!Array.isArray(days) || days.length === 0) return true;
  return days.includes(day);
}

function normalizeExecutable(value) {
  if (typeof value !== 'string') return null;
  const base = value.trim().toLowerCase().split('/').pop();
  return base && /^[a-z0-9._+-]{1,64}$/.test(base) ? base : null;
}

function runningApps(context) {
  const apps = context.runningApps ?? context.runningExecutables ?? [];
  return Array.isArray(apps) ? apps.map(a => normalizeExecutable(a)).filter(Boolean) : [];
}

export function evaluateClause(clause, context = {}) {
  if (!clause || typeof clause !== 'object' || !clause.signal) {
    return { matched: false, reason: 'invalid clause' };
  }
  switch (clause.signal) {
    case 'time': {
      const hour = Number.isFinite(context.hour) ? context.hour : new Date().getHours();
      const day = Number.isFinite(context.dayOfWeek) ? context.dayOfWeek : new Date().getDay();
      const start = Number(clause.startHour);
      const end = Number(clause.endHour);
      const ok = inHourRange(hour, start, end) && matchDays(day, clause.days);
      return { matched: ok, reason: ok ? `hour ${hour}` : `hour ${hour} outside ${start}-${end}` };
    }
    case 'power_source': {
      const source = clause.source;
      if (!POWER_SOURCES.includes(source)) return { matched: false, reason: 'invalid power source' };
      const onBattery = context.onBattery === true;
      const onAc = context.onAc === true || (!onBattery && context.hasBattery !== false);
      const lowThreshold = Number.isFinite(clause.lowBelowPercent)
        ? clause.lowBelowPercent
        : Number.isFinite(context.lowBatteryThreshold)
          ? context.lowBatteryThreshold
          : 20;
      const pct = context.batteryPercent;
      if (source === 'ac') {
        const ok = onAc && !onBattery;
        return { matched: ok, reason: ok ? 'on AC' : 'not on AC' };
      }
      if (source === 'battery') {
        const ok = onBattery;
        return { matched: ok, reason: ok ? 'on battery' : 'not on battery' };
      }
      const ok = onBattery && Number.isFinite(pct) && pct < lowThreshold;
      return { matched: ok, reason: ok ? `battery ${pct}%` : `battery not low (${pct}%)` };
    }
    case 'battery_percent': {
      const pct = context.batteryPercent;
      const below = Number(clause.below);
      if (!Number.isFinite(pct) || !Number.isFinite(below)) return { matched: false, reason: 'battery unknown' };
      const ok = pct < below;
      return { matched: ok, reason: ok ? `battery ${pct}% < ${below}%` : `battery ${pct}%` };
    }
    case 'temperature': {
      const temp = context.cpuTempC ?? context.tempC;
      const above = Number(clause.aboveC ?? clause.maxC);
      if (!Number.isFinite(temp) || !Number.isFinite(above)) return { matched: false, reason: 'temperature unknown' };
      const ok = temp >= above;
      return { matched: ok, reason: ok ? `CPU ${temp}°C` : `CPU ${temp}°C below ${above}°C` };
    }
    case 'app_running': {
      const apps = runningApps(context);
      const candidates = [];
      if (clause.executable) {
        const one = normalizeExecutable(clause.executable);
        if (one) candidates.push(one);
      }
      if (clause.app) {
        const one = normalizeExecutable(clause.app);
        if (one) candidates.push(one);
      }
      if (Array.isArray(clause.executables)) {
        for (const e of clause.executables) {
          const norm = normalizeExecutable(e);
          if (norm) candidates.push(norm);
        }
      }
      const unique = [...new Set(candidates)];
      if (!unique.length) return { matched: false, reason: 'invalid app' };
      const hit = unique.find(target => apps.includes(target));
      const ok = Boolean(hit);
      return {
        matched: ok,
        reason: ok ? `app ${hit} running` : `apps ${unique.join(', ')} not running`,
      };
    }
    case 'idle': {
      const seconds = Number(clause.seconds ?? clause.minutes * 60);
      const idle = context.idleSeconds;
      if (!Number.isFinite(seconds) || !Number.isFinite(idle)) return { matched: false, reason: 'idle unknown' };
      const ok = idle >= seconds;
      return { matched: ok, reason: ok ? `idle ${idle}s` : `active (${idle}s)` };
    }
    case 'screen': {
      const state = clause.state;
      if (!SCREEN_STATES.includes(state)) return { matched: false, reason: 'invalid screen state' };
      const current = context.screenState ?? 'on';
      const ok = current === state;
      return { matched: ok, reason: ok ? `screen ${state}` : `screen ${current}` };
    }
    case 'network': {
      const state = clause.state;
      if (!NETWORK_STATES.includes(state)) return { matched: false, reason: 'invalid network state' };
      const current = context.networkState ?? 'offline';
      const ok = current === state;
      return { matched: ok, reason: ok ? `network ${state}` : `network ${current}` };
    }
    default:
      return { matched: false, reason: `unknown signal ${clause.signal}` };
  }
}

export function evaluateConditions(conditions, context = {}) {
  if (!conditions || typeof conditions !== 'object') return { matched: false, reasons: [] };
  const clauses = Array.isArray(conditions.clauses) ? conditions.clauses : [];
  if (clauses.length === 0) return { matched: false, reasons: [] };
  const op = LOGICAL_OPS.includes(conditions.op) ? conditions.op : 'and';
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

export function evaluateRule(rule, context = {}) {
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

export function evaluateAutomationRules(rules = [], context = {}) {
  const enabled = [...rules].filter(r => r?.enabled !== false).sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0));
  const fired = [];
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

export function dryRunRule(rule, context = {}) {
  const result = evaluateRule(rule, context);
  return {
    ruleId: rule?.id ?? null,
    ruleName: rule?.name ?? rule?.id ?? 'rule',
    wouldFire: result.fired,
    reason: result.reason ?? null,
    action: result.action ?? null,
    evaluation: result.evaluation ?? null,
  };
}