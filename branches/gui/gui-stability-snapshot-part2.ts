// Stability snapshot parsers (part 2) — hung/scheduler/cstates/power/compositor.
import { escapeHtml } from './gui-dom.js';
import { SEMANTIC_SEVERITY } from '../shared/monitoring/advanced-tuning-intelligence.js';
import { isJsonObject } from '../shared/safe-json.js';
import { textValue, finiteNumberOrNull } from './renderer-contracts.js';
import { stringList } from './gui-stability-parse.js';
import type {
  Severity,
  StabilityAction,
  StabilitySnapshot,
} from './gui-stability-parse.js';
import { parseWatchdog, parsePanic, parseOom } from './gui-stability-snapshot.js';
import { parsePriorities } from './gui-stability-priorities.js';

const PRESET_IDS = ['balanced', 'zen-desktop', 'server-throughput'] as const;

export function parseHung(value: unknown): StabilitySnapshot['hung'] {
  if (!isJsonObject(value)) return null;
  const tasks = Array.isArray(value.tasks) ? value.tasks.slice(0, 20).flatMap((candidate) => {
    if (!isJsonObject(candidate)) return [];
    const comm = textValue(candidate.comm, 200);
    const pid = finiteNumberOrNull(candidate.pid);
    const seconds = finiteNumberOrNull(candidate.seconds);
    return comm && pid !== null && seconds !== null ? [{ comm, pid, seconds }] : [];
  }) : [];
  return { tasks, timeoutSecs: finiteNumberOrNull(value.timeoutSecs), note: textValue(value.note) ?? '' };
}

export function parseScheduler(value: unknown): StabilitySnapshot['scheduler'] {
  if (!isJsonObject(value)) return null;
  const tunables = Array.isArray(value.tunables) ? value.tunables.flatMap((candidate) => {
    if (!isJsonObject(candidate)) return [];
    const key = textValue(candidate.key, 120);
    return key ? [{ key, current: finiteNumberOrNull(candidate.current) }] : [];
  }) : [];
  const presetSource = isJsonObject(value.presets) ? value.presets : {};
  const presets = PRESET_IDS.flatMap((id) => {
    const preset = presetSource[id];
    const label = isJsonObject(preset) ? textValue(preset.label, 120) : null;
    return label ? [{ id, label }] : [];
  });
  return { tunables, presets, scheduler: textValue(value.scheduler, 120) ?? 'CFS' };
}

export function parseCstates(value: unknown): StabilitySnapshot['cstates'] {
  if (!isJsonObject(value)) return null;
  const states = Array.isArray(value.states) ? value.states.flatMap((candidate) => {
    if (!isJsonObject(candidate)) return [];
    const name = textValue(candidate.name, 120);
    return name ? [{ name, residencyPct: finiteNumberOrNull(candidate.residencyPct) }] : [];
  }) : [];
  const analysis = isJsonObject(value.analysis) ? value.analysis : {};
  return { states, issues: stringList(analysis.issues) };
}

export function parsePower(value: unknown): StabilitySnapshot['power'] {
  if (!isJsonObject(value)) return null;
  const conflicts = Array.isArray(value.conflicts) ? value.conflicts.flatMap((candidate) => {
    if (!isJsonObject(candidate)) return [];
    const a = textValue(candidate.a, 120);
    const b = textValue(candidate.b, 120);
    return a && b ? [{ a, b }] : [];
  }) : [];
  return { conflicts, active: stringList(value.active) };
}

export function parseCompositor(value: unknown): StabilitySnapshot['compositor'] {
  if (!isJsonObject(value)) return null;
  const recentWarnings = Array.isArray(value.recentWarnings) ? value.recentWarnings.flatMap((candidate) => {
    const message = isJsonObject(candidate) ? textValue(candidate.message) : null;
    return message ? [{ message }] : [];
  }) : [];
  return {
    wayland: value.wayland === true,
    kwinLogEnabled: value.kwinLogEnabled === true,
    compositorHealth: textValue(value.compositorHealth, 80) ?? 'unknown',
    lagCount: finiteNumberOrNull(value.lagCount) ?? 0,
    dropCount: finiteNumberOrNull(value.dropCount) ?? 0,
    compositorNote: textValue(value.compositorNote) ?? '',
    inputLatencyNote: textValue(value.inputLatencyNote) ?? '',
    recentWarnings,
  };
}

export function parseStabilitySnapshot(value: unknown): StabilitySnapshot | null {
  if (!isJsonObject(value)) return null;
  return {
    alerts: stringList(value.alerts),
    watchdog: parseWatchdog(value.watchdog),
    panicKdump: parsePanic(value.panicKdump),
    oom: parseOom(value.oom),
    hung: parseHung(value.hung),
    scheduler: parseScheduler(value.scheduler),
    priorities: parsePriorities(value.priorities),
    cstates: parseCstates(value.cstates),
    power: parsePower(value.power),
    compositor: parseCompositor(value.compositor),
  };
}

export function badge(level: Severity): string {
  const meta = SEMANTIC_SEVERITY[level] ?? SEMANTIC_SEVERITY.info;
  return `<span class="${meta.guiClass}">${escapeHtml(meta.prefix)}</span>`;
}

export function button(label: string, action: StabilityAction, attrs = ''): string {
  return `<button type="button" class="action-btn" data-st-action="${escapeHtml(action)}" ${attrs}>${escapeHtml(label)}</button>`;
}

export function actionResult(value: unknown): { readonly success: boolean; readonly error: string | null } {
  return isJsonObject(value)
    ? { success: value.success === true, error: textValue(value.error) }
    : { success: false, error: null };
}
