import { escapeHtml, loadingState, section } from './gui-dom.js';
import { SEMANTIC_SEVERITY } from '../shared/monitoring/advanced-tuning-intelligence.js';
import { isJsonObject } from '../shared/safe-json.js';
import { textValue, finiteNumberOrNull } from './renderer-contracts.js';
import {
  isWorkload,
  parseBlockIo,
  parseCpuCores,
  parseIrq,
  parseKernelHz,
  parseModules,
  parseNuma,
  parseRealtime,
  parseRps,
  parseTcp,
  parseThp,
  parseTiered,
} from './gui-advanced-parse.js';
import type {
  AdvancedAction,
  AdvancedSnapshot,
  Severity,
  Workload,
} from './gui-advanced-parse.js';

export function parseAdvancedSnapshot(value: unknown, fallbackWorkload: Workload = 'desktop'): AdvancedSnapshot | null {
  if (!isJsonObject(value)) return null;
  const autogroup = isJsonObject(value.autogroup) ? value.autogroup : {};
  return {
    workload: isWorkload(value.workload) ? value.workload : fallbackWorkload,
    thp: parseThp(value.thp),
    realtime: parseRealtime(value.realtime),
    numa: parseNuma(value.numa),
    modules: parseModules(value.modules),
    blockIo: parseBlockIo(value.blockIo),
    tcp: parseTcp(value.tcp),
    rps: parseRps(value.rps),
    tiered: parseTiered(value.tiered),
    kernelHz: parseKernelHz(value.kernelHz),
    cpuCores: parseCpuCores(value.cpuCores),
    autogroup: { explanation: textValue(autogroup.explanation) ?? '' },
    irq: parseIrq(value.irq),
  };
}


export function severityBadge(level: Severity): string {
  const meta = SEMANTIC_SEVERITY[level] ?? SEMANTIC_SEVERITY.info;
  return `<span class="${meta.guiClass}" aria-label="${escapeHtml(meta.label)}">${escapeHtml(meta.prefix)}</span>`;
}

export function actionButton(label: string, action: AdvancedAction, attrs = ''): string {
  return `<button type="button" class="action-btn" data-adv-action="${escapeHtml(action)}" ${attrs}>
    ${escapeHtml(label)}
  </button>`;
}

export function parseActionResult(value: unknown): { readonly success: boolean; readonly error: string | null } {
  return isJsonObject(value)
    ? { success: value.success === true, error: textValue(value.error) }
    : { success: false, error: null };
}

