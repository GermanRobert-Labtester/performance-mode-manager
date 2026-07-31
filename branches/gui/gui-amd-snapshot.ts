import { escapeHtml, loadingState, section } from './gui-dom.js';
import { isJsonObject } from '../shared/safe-json.js';
import { textValue, finiteNumberOrNull } from './renderer-contracts.js';
import {
  parseAgesa,
  parseFirmware,
  parseGpu,
  parseInfinityFabric,
  parsePstate,
  parseRocm,
  parseRyzenadj,
  parseScenario,
} from './gui-amd-parse.js';
import type {
  AmdAction,
  AmdSnapshot,
} from './gui-amd-parse.js';

export function parseAmdSnapshot(value: unknown): AmdSnapshot | null {
  if (!isJsonObject(value)) return null;
  const hardware = isJsonObject(value.hardware) ? value.hardware : {};
  const tools = isJsonObject(value.tools) ? value.tools : {};
  const curveOptimizer = isJsonObject(value.curveOptimizer) ? value.curveOptimizer : {};
  const amdctl = isJsonObject(value.amdctl) ? value.amdctl : {};
  return {
    hardware: {
      modelName: textValue(hardware.modelName, 500) ?? '',
      family: textValue(hardware.family, 120) ?? '—',
      apu: hardware.apu === true,
    },
    ryzenadj: parseRyzenadj(value.ryzenadj),
    scenario: parseScenario(value.scenario),
    pstate: parsePstate(value.pstate),
    gpu: parseGpu(value.gpu),
    firmware: parseFirmware(value.firmware),
    rocm: parseRocm(value.rocm),
    agesa: parseAgesa(value.agesa),
    infinityFabric: parseInfinityFabric(value.infinityFabric),
    tools: { amdctl: tools.amdctl === true, ryzenSmu: tools.ryzenSmu === true },
    curveOptimizer: {
      available: curveOptimizer.available === true,
      note: textValue(curveOptimizer.note) ?? '',
    },
    amdctl: { note: textValue(amdctl.note) ?? '' },
  };
}

export function parseAmdBenchmark(value: unknown): {
  readonly available: boolean;
  readonly opsPerSec: number | null;
  readonly note: string | null;
} {
  if (!isJsonObject(value)) return { available: false, opsPerSec: null, note: null };
  return {
    available: value.available === true,
    opsPerSec: finiteNumberOrNull(value.opsPerSec) ?? finiteNumberOrNull(value.score),
    note: textValue(value.note),
  };
}

export function actionButton(label: string, action: AmdAction, attrs = ''): string {
  return `<button type="button" class="action-btn" data-amd-action="${escapeHtml(action)}" ${attrs}>
    ${escapeHtml(label)}
  </button>`;
}


export function actionResult(value: unknown): { readonly success: boolean; readonly error: string | null } {
  return isJsonObject(value)
    ? { success: value.success === true, error: textValue(value.error) }
    : { success: false, error: null };
}

