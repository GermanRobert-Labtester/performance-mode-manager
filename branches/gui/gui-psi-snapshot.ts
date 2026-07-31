import { escapeHtml, loadingState, section } from './gui-dom.js';
import { SEMANTIC_SEVERITY, renderSparkline } from '../shared/monitoring/advanced-tuning-intelligence.js';
import { isJsonObject } from '../shared/safe-json.js';
import { textValue, finiteNumberOrNull } from './renderer-contracts.js';
import {
  parseAdvice,
  parseAnomalies,
  parseHistory,
  parseKernelCorrelation,
  parseProcessSnapshots,
  parseRankedPressure,
  parseSlices,
  parseSystemPressure,
  parseTriggers,
} from './gui-psi-parse.js';
import type {
  Metric,
  PsiAction,
  PsiLevel,
  PsiSnapshot,
  Resource,
  Severity,
  SystemPressure,
} from './gui-psi-parse.js';

export function parsePsiSnapshot(value: unknown): PsiSnapshot | null {
  if (!isJsonObject(value) || !isJsonObject(value.system)) return null;
  return {
    system: parseSystemPressure(value.system),
    history: parseHistory(value.history),
    slices: parseSlices(value.slices),
    flatpak: parseRankedPressure(value.flatpak),
    cgroups: parseRankedPressure(value.cgroups),
    anomalies: parseAnomalies(value.anomalies),
    triggerAdvice: parseAdvice(value.triggerAdvice),
    triggers: parseTriggers(value.triggers),
    kernelCorrelation: parseKernelCorrelation(value.kernelCorrelation),
    snapshots: parseProcessSnapshots(value.snapshots),
    note: textValue(value.note) ?? '',
  };
}

export function psiSparklineSeries(
  history: readonly SystemPressure[],
  resource: Resource,
  metric: Metric,
  maxPoints = 60,
): number[] {
  return history.slice(-Math.max(0, maxPoints)).flatMap((sample) => {
    const value = sample[resource][metric]?.avg10;
    return value === null || value === undefined ? [] : [value];
  });
}


export function badge(level: Severity): string {
  const meta = SEMANTIC_SEVERITY[level] ?? SEMANTIC_SEVERITY.info;
  return `<span class="${meta.guiClass}">${escapeHtml(meta.prefix)}</span>`;
}

export function button(label: string, action: PsiAction, attrs = ''): string {
  return `<button type="button" class="action-btn" data-psi-action="${escapeHtml(action)}" ${attrs}>${escapeHtml(label)}</button>`;
}

export function psiLevelToSeverity(level: PsiLevel): Severity {
  if (level === 'critical') return 'critical';
  if (level === 'warning') return 'warning';
  return 'healthy';
}

export function actionSucceeded(value: unknown): boolean {
  return isJsonObject(value) && value.success === true;
}

export function actionError(value: unknown): string | null {
  return isJsonObject(value) ? textValue(value.error) : null;
}

