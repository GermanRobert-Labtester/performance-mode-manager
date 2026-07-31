// Persist automation rules and runtime state.

import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { LOGICAL_OPS, SCREEN_STATES, NETWORK_STATES } from './condition-types.js';
import type {
  AutomationClause,
  AutomationContext,
  AutomationRule,
  AutomationState,
  LogicalOp,
} from './condition-types.js';
import { DEFAULT_AUTOMATION_RULES } from './default-presets.js';
import { asProfileKey } from '../ipc-validators/profile.js';
import { isJsonObject, safeJsonParse } from '../safe-json.js';
import { member, normalizeClause } from './normalize-clause.js';

const CONFIG_DIR = path.join(os.homedir(), '.config', 'performance-mode-manager');
const RULES_FILE = path.join(CONFIG_DIR, 'automation-rules.json');
const STATE_FILE = path.join(CONFIG_DIR, 'automation-state.json');

const SAFE_ID = /^[a-z0-9][a-z0-9._-]{2,63}$/i;

export function normalizeRule(
  input: unknown,
  { existingId = null }: { readonly existingId?: unknown } = {},
): AutomationRule | null {
  if (!isJsonObject(input)) return null;
  const safeExistingId = typeof existingId === 'string' && SAFE_ID.test(existingId) ? existingId : null;
  const id = safeExistingId
    ?? (typeof input.id === 'string' && SAFE_ID.test(input.id) ? input.id : `rule-${Date.now().toString(36)}`);
  const name = typeof input.name === 'string' && input.name.trim().length <= 80
    ? input.name.trim()
    : id;
  const conditions = input.conditions;
  if (!isJsonObject(conditions)) return null;
  const op: LogicalOp = member(LOGICAL_OPS, conditions.op) ? conditions.op : 'and';
  const clauses = Array.isArray(conditions.clauses)
    ? conditions.clauses.map(normalizeClause).filter((clause): clause is AutomationClause => clause !== null)
    : [];
  if (clauses.length === 0 || clauses.length > 8) return null;
  const action = isJsonObject(input.action) ? input.action : null;
  const params = isJsonObject(action?.params) ? action.params : null;
  const profileKey = asProfileKey(params?.profileKey ?? input.profileKey);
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

async function readJson(file: string, fallback: unknown): Promise<unknown> {
  try {
    return safeJsonParse(await fs.readFile(file, 'utf8'), fallback, { label: file });
  } catch {
    return fallback;
  }
}

function defaultRules(): AutomationRule[] {
  return DEFAULT_AUTOMATION_RULES.map(rule => ({ ...rule }));
}

export async function readRules(file = RULES_FILE): Promise<AutomationRule[]> {
  const parsed = await readJson(file, null);
  if (!parsed) return defaultRules();
  const rows = isJsonObject(parsed) && Array.isArray(parsed.rules) ? parsed.rules : Array.isArray(parsed) ? parsed : [];
  const normalized = rows
    .map(row => normalizeRule(row, { existingId: isJsonObject(row) ? row.id : null }))
    .filter((rule): rule is AutomationRule => rule !== null);
  return normalized.length ? normalized : defaultRules();
}

export async function writeRules(rules: readonly unknown[], file = RULES_FILE): Promise<AutomationRule[]> {
  const normalized = rules
    .map(rule => normalizeRule(rule, { existingId: isJsonObject(rule) ? rule.id : null }))
    .filter((rule): rule is AutomationRule => rule !== null);
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  await fs.writeFile(temp, `${JSON.stringify({ version: 1, rules: normalized }, null, 2)}\n`, { mode: 0o600 });
  await fs.rename(temp, file);
  return normalized;
}

function finite(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function normalizeLastContext(value: unknown): Partial<AutomationContext> | null {
  if (!isJsonObject(value)) return null;
  const context: { -readonly [K in keyof AutomationContext]?: AutomationContext[K] } = {};
  const hour = finite(value.hour);
  const batteryPercent = finite(value.batteryPercent);
  const cpuTempC = finite(value.cpuTempC);
  const idleSeconds = finite(value.idleSeconds);
  if (hour !== null) context.hour = hour;
  if (batteryPercent !== null) context.batteryPercent = batteryPercent;
  if (cpuTempC !== null) context.cpuTempC = cpuTempC;
  if (idleSeconds !== null) context.idleSeconds = idleSeconds;
  if (typeof value.onBattery === 'boolean') context.onBattery = value.onBattery;
  if (member(SCREEN_STATES, value.screenState)) context.screenState = value.screenState;
  if (member(NETWORK_STATES, value.networkState)) context.networkState = value.networkState;
  if (Array.isArray(value.runningApps)) context.runningApps = value.runningApps.filter((app): app is string => typeof app === 'string').slice(0, 12);
  return context;
}

export async function readState(file = STATE_FILE): Promise<AutomationState> {
  const parsed = await readJson(file, {});
  const row = isJsonObject(parsed) ? parsed : {};
  const activeAppRules: Record<string, boolean> = {};
  if (isJsonObject(row.activeAppRules)) {
    for (const [id, active] of Object.entries(row.activeAppRules)) {
      if (SAFE_ID.test(id) && active === true) activeAppRules[id] = true;
    }
  }
  return {
    enabled: row.enabled !== false,
    activeRuleId: typeof row.activeRuleId === 'string' && SAFE_ID.test(row.activeRuleId) ? row.activeRuleId : null,
    restoreStack: Array.isArray(row.restoreStack) ? row.restoreStack.map(asProfileKey).filter((key): key is string => key !== null) : [],
    appRestoreStack: Array.isArray(row.appRestoreStack) ? row.appRestoreStack.map(asProfileKey).filter((key): key is string => key !== null) : [],
    activeAppRules,
    lastAppliedAt: finite(row.lastAppliedAt),
    lastContext: normalizeLastContext(row.lastContext),
  };
}

export async function writeState(state: AutomationState, file = STATE_FILE): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  await fs.writeFile(temp, `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 });
  await fs.rename(temp, file);
}

export { RULES_FILE, STATE_FILE, DEFAULT_AUTOMATION_RULES };
