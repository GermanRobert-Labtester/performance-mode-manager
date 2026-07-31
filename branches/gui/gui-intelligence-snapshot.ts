import { escapeHtml, loadingState, section } from './gui-dom.js';
import { isJsonObject } from '../shared/safe-json.js';
import { textValue, finiteNumberOrNull } from './renderer-contracts.js';
import {
  asIntelligenceViewFix,
  type IntelligenceFix,
} from '../shared/ipc-contracts/intelligence-fix.js';
import {
  parseBoot,
  parseCpuThermal,
  parseMemory,
  parseNetwork,
  parseStorage,
} from './gui-intelligence-parse.js';
import type {
  BootPlotView,
  SystemIntelligenceView,
} from './gui-intelligence-parse.js';

export function parseSystemIntelligence(value: unknown): SystemIntelligenceView | null {
  if (!isJsonObject(value)) return null;
  return {
    memory: parseMemory(value.memory),
    boot: parseBoot(value.boot),
    cpuThermal: parseCpuThermal(value.cpuThermal),
    network: parseNetwork(value.network),
    storage: parseStorage(value.storage),
  };
}

export function parseBootPlot(value: unknown): BootPlotView | null {
  if (!isJsonObject(value) || typeof value.svg !== 'string') return null;
  const tooLarge = value.svg.length > 4 * 1024 * 1024;
  const notSvg = !/<svg(?:\s|>)/i.test(value.svg) || value.svg.includes('\0');
  if (tooLarge || notSvg) return null;
  return { svg: value.svg };
}

export function parseIntelligenceAction(
  action: unknown,
  data: Readonly<Record<string, string | undefined>>,
  snapshot: SystemIntelligenceView | null,
): IntelligenceFix | null {
  let candidate: unknown;
  if (action === 'applyIoScheduler') {
    candidate = { type: action, params: { device: data.device, scheduler: data.scheduler } };
  } else if (action === 'maskService') {
    candidate = { type: action, params: { name: data.service } };
  } else if (action === 'enableTimer') {
    candidate = { type: action, params: { name: data.timer } };
  } else if (action === 'setEpp') {
    candidate = { type: action, params: { value: data.epp } };
  } else if (action === 'applyNetworkSysctl') {
    const entries = snapshot?.network?.sysctlRecommendations.map(row => ({ key: row.key, value: row.value })) ?? [];
    candidate = { type: action, params: { entries } };
  } else if (action === 'disableZswap' || action === 'applyZramVmTuning' || action === 'applyContextGovernor') {
    candidate = { type: action, params: {} };
  } else {
    return null;
  }
  return asIntelligenceViewFix(candidate);
}

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes) || bytes <= 0) return '—';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(unit === 0 ? 0 : 1)} ${units[unit]}`;
}


export function actionButton(label: string, action: string, attrs = ''): string {
  return `<button type="button" class="action-btn" data-intel-action="${escapeHtml(action)}" ${attrs}>${escapeHtml(label)}</button>`;
}

export function actionResult(value: unknown): { readonly success: boolean; readonly error: string | null } {
  return isJsonObject(value)
    ? { success: value.success === true, error: textValue(value.error) }
    : { success: false, error: null };
}

