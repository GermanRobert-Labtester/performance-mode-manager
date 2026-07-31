// Intelligence dashboard field parsers (memory, boot).
import { isJsonObject } from '../shared/safe-json.js';
import { textValue, finiteNumberOrNull } from './renderer-contracts.js';
import type { BootView, MemoryView } from './gui-intelligence-parse.js';

function stringList(value: unknown, limit = 100): string[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, limit).flatMap((candidate) => {
    const text = textValue(candidate);
    return text ? [text] : [];
  });
}

function rows<T>(value: unknown, limit: number, parse: (value: unknown) => T | null): T[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, limit).flatMap((candidate) => {
    const parsed = parse(candidate);
    return parsed ? [parsed] : [];
  });
}

export function parseMemory(value: unknown): MemoryView | null {
  if (!isJsonObject(value)) return null;
  const summary = isJsonObject(value.zramSummary) ? value.zramSummary : {};
  const pressure = isJsonObject(value.pressure) ? value.pressure : {};
  const zswap = isJsonObject(value.zswap) ? value.zswap : {};
  const vm = isJsonObject(value.vm) ? value.vm : {};
  const tuning = isJsonObject(vm.zramTuning) ? vm.zramTuning : {};
  return {
    zramDevices: rows(value.zramDevices, 64, (candidate) => {
      if (!isJsonObject(candidate)) return null;
      const name = textValue(candidate.name, 120);
      if (!name) return null;
      return {
        name,
        algorithm: textValue(candidate.algorithm, 120) ?? '',
        compRatio: finiteNumberOrNull(candidate.compRatio),
        memorySavedBytes: finiteNumberOrNull(candidate.memorySavedBytes),
        dataBytes: finiteNumberOrNull(candidate.dataBytes),
      };
    }),
    zramSummary: {
      avgCompRatio: finiteNumberOrNull(summary.avgCompRatio),
      totalSavedBytes: finiteNumberOrNull(summary.totalSavedBytes),
    },
    algorithmHints: rows(value.algorithmHints, 64, (candidate) => {
      if (!isJsonObject(candidate)) return null;
      const device = textValue(candidate.device, 120);
      const suggested = textValue(candidate.suggested, 120);
      if (!device || !suggested) return null;
      return {
        device,
        current: textValue(candidate.current, 120) ?? '—',
        suggested,
        reason: textValue(candidate.reason) ?? '',
      };
    }),
    pressure: {
      level: textValue(pressure.level, 80) ?? '',
      some10: finiteNumberOrNull(pressure.some10),
      full10: finiteNumberOrNull(pressure.full10),
      suggestions: stringList(pressure.suggestions, 32),
    },
    zswapConflict: zswap.conflict === true,
    vm: {
      swappiness: finiteNumberOrNull(vm.swappiness),
      pageCluster: finiteNumberOrNull(vm.pageCluster),
      needsTuning: Array.isArray(tuning.issues) && tuning.issues.length > 0,
    },
  };
}

export function parseBoot(value: unknown): BootView {
  if (!isJsonObject(value)) {
    return {
      available: false, reason: '', timing: { totalSec: null, userspaceSec: null }, totalDeltaSec: null,
      regressions: [], optimizations: [], initrd: null,
    };
  }
  const snapshot = isJsonObject(value.snapshot) ? value.snapshot : {};
  const timing = isJsonObject(snapshot.timing) ? snapshot.timing : {};
  const diff = isJsonObject(value.diff) ? value.diff : {};
  const initrd = isJsonObject(value.initrd) ? value.initrd : null;
  return {
    available: value.available === true,
    reason: textValue(value.reason) ?? '',
    timing: { totalSec: finiteNumberOrNull(timing.totalSec), userspaceSec: finiteNumberOrNull(timing.userspaceSec) },
    totalDeltaSec: finiteNumberOrNull(diff.totalDeltaSec),
    regressions: rows(diff.regressions, 50, (candidate) => {
      if (!isJsonObject(candidate)) return null;
      const unit = textValue(candidate.unit, 300);
      return unit ? { unit, deltaSec: finiteNumberOrNull(candidate.deltaSec) } : null;
    }),
    optimizations: rows(value.optimizations, 50, (candidate) => {
      if (!isJsonObject(candidate)) return null;
      const unit = textValue(candidate.unit, 300);
      if (!unit) return null;
      return {
        unit,
        reason: textValue(candidate.reason) ?? '',
        estimatedSavingSec: finiteNumberOrNull(candidate.estimatedSavingSec) ?? 0,
        action: textValue(candidate.action, 80) ?? '',
      };
    }),
    initrd: initrd ? {
      sizeMb: finiteNumberOrNull(initrd.sizeMb),
      moduleCount: finiteNumberOrNull(initrd.moduleCount),
      hint: textValue(initrd.hint) ?? '',
    } : null,
  };
}

export {
  parseCpuThermal,
  parseNetwork,
  parseStorage,
} from './gui-intelligence-parse-thermal.js';
