// GUI optimization loop — dry-run modal, bisect flow, automation opt-in.

import { escapeHtml } from './gui-dom.js';
import { trapFocus } from './a11y.js';
import { t } from './i18n.js';
import { storageGet, storageSet } from './storage.js';
import { sanitizeErrorMessage } from '../shared/safe-error.js';
import { cloneJsonRecord, isJsonObject, type JsonRecord } from '../shared/safe-json.js';
import { parseAutomationOptIn, shouldAutoApplyAutomation } from '../shared/optimization-loop/automation-opt-in.js';
import { textValue, finiteNumberOrNull } from './renderer-contracts.js';

export const AUTOMATION_AUTO_APPLY_KEY = 'optimizationAutomationAutoApply';

export type NoticeLevel = 'success' | 'warning' | 'error';
type BisectVerdict = 'build' | 'good' | 'bad';

export interface OptimizationFix {
  readonly type: string;
  readonly params: JsonRecord;
}

interface PlanItem {
  readonly command: string;
  readonly kind: string | null;
}

interface OptimizationPreview {
  readonly ok: boolean;
  readonly blocked: readonly string[];
  readonly plan: {
    readonly summary: string;
    readonly explanationSummary: string;
    readonly warnings: readonly string[];
    readonly commands: readonly PlanItem[];
    readonly affectedServices: readonly PlanItem[];
    readonly rollbackPlan: readonly PlanItem[];
  } | null;
}

export interface AutomationPrimary {
  readonly action: OptimizationFix;
  readonly ruleId: string;
  readonly reason: string;
}

interface AutomationResult {
  readonly firedCount: number;
  readonly primary: AutomationPrimary | null;
}

interface BisectPlan {
  readonly raw: JsonRecord;
  readonly ok: boolean;
  readonly complete: boolean;
  readonly error: string | null;
  readonly instruction: string;
  readonly remaining: number;
  readonly nextLabel: string;
  readonly culpritLabel: string;
}

export interface OptimizationApi {
  readonly optimizationLoopPreview: (fix: OptimizationFix) => Promise<unknown>;
  readonly optimizationLoopApply: (fix: OptimizationFix) => Promise<unknown>;
  readonly optimizationLoopBisectAdvance: (payload: JsonRecord, verdict: BisectVerdict) => Promise<unknown>;
}

export interface OptimizationLoopOptions {
  readonly api: OptimizationApi;
  readonly notify: (message: string, level: NoticeLevel) => void;
  readonly reload?: () => void | Promise<void>;
}

export interface OptimizationState {
  measure: unknown;
  recommend: unknown;
  fix: OptimizationFix | null;
  bisectPlan: BisectPlan | null;
}

export interface ContextPatch {
  readonly measure?: unknown;
  readonly recommend?: unknown;
  readonly fix?: unknown;
  readonly bisectPlan?: unknown;
}

export interface ModalHandle {
  readonly overlay: HTMLDivElement;
  readonly cleanup: () => void;
}

export interface ModalResult {
  readonly applied: boolean;
  readonly result?: unknown;
}



function stringList(value: unknown, limit = 100): string[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, limit).flatMap((candidate) => {
    const text = textValue(candidate);
    return text ? [text] : [];
  });
}

export function parseOptimizationFix(value: unknown): OptimizationFix | null {
  const cloned = cloneJsonRecord(value, { maxDepth: 8, maxNodes: 512, maxStringLength: 16_384 });
  if (!cloned) return null;
  const type = textValue(cloned.type, 100);
  const params = cloneJsonRecord(cloned.params ?? {}, {
    maxDepth: 6,
    maxNodes: 256,
    maxStringLength: 8192,
  });
  if (!type || !/^[A-Za-z][A-Za-z0-9_-]*$/.test(type) || !params) return null;
  return { type, params };
}

function displayValue(value: unknown): string | null {
  const text = textValue(value);
  if (text) return text;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value === 'boolean') return String(value);
  const cloned = cloneJsonRecord(value, { maxDepth: 4, maxNodes: 64, maxStringLength: 1000 });
  if (!cloned) return null;
  return JSON.stringify(cloned);
}

function formatRollbackCommand(candidate: Record<string, unknown>): string | null {
  const note = textValue(candidate.note);
  if (note) return note;
  const action = textValue(candidate.action, 120);
  if (!action) return null;
  const target = displayValue(candidate.target);
  return target ? `${action} ${target}` : action;
}

function parseCommandPlanItem(candidate: Record<string, unknown>): PlanItem | null {
  const kind = textValue(candidate.kind, 80);
  const command = displayValue(candidate.command)
    ?? displayValue(candidate.action)
    ?? displayValue(candidate.unit);
  return command ? { command, kind } : null;
}

function parseRollbackPlanItem(candidate: Record<string, unknown>): PlanItem | null {
  const command = formatRollbackCommand(candidate);
  return command ? { command, kind: textValue(candidate.kind, 80) } : null;
}

function parsePlanItem(candidate: unknown, mode: 'command' | 'rollback'): PlanItem | null {
  if (typeof candidate === 'string') return { command: candidate.slice(0, 2000), kind: null };
  if (!isJsonObject(candidate)) return null;
  return mode === 'rollback' ? parseRollbackPlanItem(candidate) : parseCommandPlanItem(candidate);
}

function parsePlanItems(value: unknown, mode: 'command' | 'rollback' = 'command'): PlanItem[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 100).flatMap((candidate) => {
    const item = parsePlanItem(candidate, mode);
    return item ? [item] : [];
  });
}

export function parseOptimizationPreview(value: unknown): OptimizationPreview {
  if (!isJsonObject(value)) return { ok: false, blocked: [], plan: null };
  if (value.ok !== true) {
    return { ok: false, blocked: stringList(value.blocked), plan: null };
  }
  const plan = isJsonObject(value.plan) ? value.plan : null;
  if (!plan) return { ok: false, blocked: [], plan: null };
  const explanation = isJsonObject(plan.explanation) ? plan.explanation : {};
  return {
    ok: true,
    blocked: [],
    plan: {
      summary: textValue(plan.summary) ?? '',
      explanationSummary: textValue(explanation.summary) ?? '',
      warnings: stringList(explanation.warnings),
      commands: parsePlanItems(plan.commands),
      affectedServices: parsePlanItems(plan.affectedServices),
      rollbackPlan: parsePlanItems(plan.rollbackPlan, 'rollback'),
    },
  };
}

function parseAutomationPrimary(value: unknown): AutomationPrimary | null {
  if (!isJsonObject(value)) return null;
  const action = parseOptimizationFix(value.action);
  if (!action) return null;
  const rule = isJsonObject(value.rule) ? value.rule : {};
  return {
    action,
    ruleId: textValue(rule.id, 120) ?? 'rule',
    reason: textValue(value.reason) ?? '',
  };
}

export function parseAutomationResult(value: unknown): AutomationResult {
  const result = isJsonObject(value) ? value : {};
  const automation = isJsonObject(result.automation) ? result.automation : {};
  return {
    firedCount: Array.isArray(automation.fired) ? automation.fired.length : 0,
    primary: parseAutomationPrimary(automation.primary),
  };
}

function bisectEntryLabel(value: unknown): string {
  if (!isJsonObject(value)) return '';
  return displayValue(value.id) ?? displayValue(value.timestamp) ?? '';
}

export function parseBisectPlan(value: unknown): BisectPlan | null {
  const raw = cloneJsonRecord(value, { maxDepth: 10, maxNodes: 2000, maxStringLength: 16_384 });
  if (!raw) return null;
  return {
    raw,
    ok: raw.ok === true,
    complete: raw.complete === true,
    error: textValue(raw.error),
    instruction: textValue(raw.instruction) ?? '',
    remaining: Math.max(0, Math.trunc(finiteNumberOrNull(raw.remaining) ?? 0)),
    nextLabel: bisectEntryLabel(raw.next),
    culpritLabel: bisectEntryLabel(raw.culprit),
  };
}

export function actionResult(value: unknown): { readonly success: boolean; readonly error: string | null } {
  return isJsonObject(value)
    ? { success: value.success === true, error: textValue(value.error) }
    : { success: false, error: null };
}

export function isAutomationAutoApplyEnabled(): boolean {
  return parseAutomationOptIn(storageGet(AUTOMATION_AUTO_APPLY_KEY, 'false'));
}

export function setAutomationAutoApply(enabled: boolean): void {
  storageSet(AUTOMATION_AUTO_APPLY_KEY, enabled ? 'true' : 'false');
}

export function renderPlanSection(title: string, items: readonly PlanItem[], empty = '(none)'): string {
  if (!items.length) {
    return `<section class="opt-plan-section"><h4>${escapeHtml(title)}</h4><p class="opt-plan-empty">${escapeHtml(empty)}</p></section>`;
  }
  const list = items.map(item => {
    const kind = item.kind ? `<span class="opt-plan-kind">${escapeHtml(item.kind)}</span> ` : '';
    return `<li>${kind}<code>${escapeHtml(item.command)}</code></li>`;
  }).join('');
  return `<section class="opt-plan-section"><h4>${escapeHtml(title)}</h4><ul class="opt-plan-list">${list}</ul></section>`;
}

