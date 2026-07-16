// Persist automation rules and runtime state.

import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { SIGNALS, LOGICAL_OPS, POWER_SOURCES, SCREEN_STATES, NETWORK_STATES } from './condition-types.js';
import { DEFAULT_AUTOMATION_RULES } from './default-presets.js';
import { asProfileKey } from '../ipc-validators/profile.js';

const CONFIG_DIR = path.join(os.homedir(), '.config', 'performance-mode-manager');
const RULES_FILE = path.join(CONFIG_DIR, 'automation-rules.json');
const STATE_FILE = path.join(CONFIG_DIR, 'automation-state.json');

const SAFE_ID = /^[a-z0-9][a-z0-9._-]{2,63}$/i;

function normalizeExecutable(value) {
  if (typeof value !== 'string') return null;
  const base = value.trim().split('/').pop();
  return base && /^[a-z0-9._+-]{1,64}$/i.test(base) ? base.toLowerCase() : null;
}

function normalizeClause(clause) {
  if (!clause || typeof clause !== 'object') return null;
  if (!SIGNALS.includes(clause.signal)) return null;
  const out = { signal: clause.signal };
  switch (clause.signal) {
    case 'time':
      if (!Number.isFinite(Number(clause.startHour)) || !Number.isFinite(Number(clause.endHour))) return null;
      out.startHour = Math.max(0, Math.min(23, Number(clause.startHour)));
      out.endHour = Math.max(0, Math.min(24, Number(clause.endHour)));
      if (Array.isArray(clause.days)) {
        out.days = clause.days.map(Number).filter(d => Number.isInteger(d) && d >= 0 && d <= 6);
      }
      break;
    case 'power_source':
      if (!POWER_SOURCES.includes(clause.source)) return null;
      out.source = clause.source;
      if (clause.lowBelowPercent != null) {
        const low = Number(clause.lowBelowPercent);
        if (!Number.isFinite(low) || low < 1 || low > 99) return null;
        out.lowBelowPercent = Math.round(low);
      }
      break;
    case 'battery_percent': {
      const below = Number(clause.below);
      if (!Number.isFinite(below) || below < 1 || below > 99) return null;
      out.below = Math.round(below);
      break;
    }
    case 'temperature': {
      const above = Number(clause.aboveC ?? clause.maxC);
      if (!Number.isFinite(above) || above < 40 || above > 110) return null;
      out.aboveC = Math.round(above);
      break;
    }
    case 'app_running': {
      const executables = [];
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
      if (executables.length === 0) return null;
      out.executables = [...new Set(executables)];
      break;
    }
    case 'idle': {
      const seconds = Number(clause.seconds ?? (clause.minutes != null ? clause.minutes * 60 : NaN));
      if (!Number.isFinite(seconds) || seconds < 30 || seconds > 86_400) return null;
      out.seconds = Math.round(seconds);
      break;
    }
    case 'screen':
      if (!SCREEN_STATES.includes(clause.state)) return null;
      out.state = clause.state;
      break;
    case 'network':
      if (!NETWORK_STATES.includes(clause.state)) return null;
      out.state = clause.state;
      break;
    default:
      return null;
  }
  return out;
}

export function normalizeRule(input, { existingId = null } = {}) {
  if (!input || typeof input !== 'object') return null;
  const id = existingId
    ?? (typeof input.id === 'string' && SAFE_ID.test(input.id) ? input.id : `rule-${Date.now().toString(36)}`);
  const name = typeof input.name === 'string' && input.name.trim().length <= 80
    ? input.name.trim()
    : id;
  const conditions = input.conditions;
  if (!conditions || typeof conditions !== 'object') return null;
  const op = LOGICAL_OPS.includes(conditions.op) ? conditions.op : 'and';
  const clauses = Array.isArray(conditions.clauses)
    ? conditions.clauses.map(normalizeClause).filter(Boolean)
    : [];
  if (clauses.length === 0 || clauses.length > 8) return null;
  const profileKey = asProfileKey(input.action?.params?.profileKey ?? input.profileKey);
  if (!profileKey) return null;
  const priority = Number.isFinite(Number(input.priority))
    ? Math.max(0, Math.min(100, Math.round(Number(input.priority))))
    : 50;
  return {
    id,
    name,
    enabled: input.enabled !== false,
    priority,
    restoreOnExit: input.restoreOnExit === true,
    conditions: { op, clauses },
    action: { type: 'applyProfile', params: { profileKey } },
    updatedAt: Date.now(),
  };
}

async function readJson(file, fallback) {
  try {
    const parsed = JSON.parse(await fs.readFile(file, 'utf8'));
    return parsed;
  } catch {
    return fallback;
  }
}

export async function readRules(file = RULES_FILE) {
  const parsed = await readJson(file, null);
  if (!parsed) return DEFAULT_AUTOMATION_RULES.map(r => ({ ...r }));
  const rows = Array.isArray(parsed.rules) ? parsed.rules : Array.isArray(parsed) ? parsed : [];
  const normalized = rows.map(r => normalizeRule(r, { existingId: r.id })).filter(Boolean);
  return normalized.length ? normalized : DEFAULT_AUTOMATION_RULES.map(r => ({ ...r }));
}

export async function writeRules(rules, file = RULES_FILE) {
  const normalized = rules.map(r => normalizeRule(r, { existingId: r.id })).filter(Boolean);
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  await fs.writeFile(temp, `${JSON.stringify({ version: 1, rules: normalized }, null, 2)}\n`, { mode: 0o600 });
  await fs.rename(temp, file);
  return normalized;
}

export async function readState(file = STATE_FILE) {
  const parsed = await readJson(file, {});
  return {
    enabled: parsed.enabled !== false,
    activeRuleId: typeof parsed.activeRuleId === 'string' ? parsed.activeRuleId : null,
    restoreStack: Array.isArray(parsed.restoreStack) ? parsed.restoreStack.filter(k => asProfileKey(k)) : [],
    appRestoreStack: Array.isArray(parsed.appRestoreStack) ? parsed.appRestoreStack : [],
    activeAppRules: parsed.activeAppRules && typeof parsed.activeAppRules === 'object' ? parsed.activeAppRules : {},
    lastAppliedAt: Number.isFinite(parsed.lastAppliedAt) ? parsed.lastAppliedAt : null,
    lastContext: parsed.lastContext && typeof parsed.lastContext === 'object' ? parsed.lastContext : null,
  };
}

export async function writeState(state, file = STATE_FILE) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  await fs.writeFile(temp, `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 });
  await fs.rename(temp, file);
}

export { RULES_FILE, STATE_FILE, DEFAULT_AUTOMATION_RULES };