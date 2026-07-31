// CPU thermal parser for intelligence dashboard.
import { isJsonObject } from '../shared/safe-json.js';
import { textValue, finiteNumberOrNull } from './renderer-contracts.js';
import type { CpuThermalView } from './gui-intelligence-parse.js';

function rows<T>(value: unknown, limit: number, parse: (value: unknown) => T | null): T[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, limit).flatMap((candidate) => {
    const parsed = parse(candidate);
    return parsed ? [parsed] : [];
  });
}

function parseSparkline(sparkline: Record<string, unknown> | null): CpuThermalView['sparkline'] {
  if (!sparkline) return null;
  return {
    min: finiteNumberOrNull(sparkline.min),
    max: finiteNumberOrNull(sparkline.max),
    points: rows(sparkline.points, 100, (candidate) => {
      if (!isJsonObject(candidate)) return null;
      const norm = finiteNumberOrNull(candidate.norm);
      return {
        norm: norm === null ? 0 : Math.max(0, Math.min(1, norm)),
        tempC: finiteNumberOrNull(candidate.tempC),
        throttling: candidate.throttling === true,
      };
    }),
  };
}

export function parseCpuThermal(value: unknown): CpuThermalView | null {
  if (!isJsonObject(value)) return null;
  const throttle = isJsonObject(value.throttle) ? value.throttle : {};
  const headroom = isJsonObject(value.headroom) ? value.headroom : {};
  const governor = isJsonObject(value.governor) ? value.governor : {};
  const epp = isJsonObject(value.epp) ? value.epp : {};
  const sparkline = isJsonObject(value.sparkline) ? value.sparkline : null;
  const correlations = isJsonObject(value.correlations) ? value.correlations : {};
  return {
    tempC: finiteNumberOrNull(value.tempC),
    throttle: {
      throttling: throttle.throttling === true,
      detail: textValue(throttle.detail) ?? '',
      reason: textValue(throttle.reason) ?? '',
    },
    headroom: { headroomC: finiteNumberOrNull(headroom.headroomC), level: textValue(headroom.level, 80) ?? 'unknown' },
    governor: {
      current: textValue(governor.current, 120) ?? '—',
      recommended: textValue(governor.recommended, 120) ?? '—',
      reason: textValue(governor.reason) ?? '',
      matches: governor.matches === true,
    },
    epp: {
      current: textValue(epp.current, 120) ?? '—',
      recommended: textValue(epp.recommended, 120) ?? '—',
      presets: rows(epp.presets, 20, (candidate) => {
        if (!isJsonObject(candidate)) return null;
        const label = textValue(candidate.label, 120);
        const presetValue = textValue(candidate.value, 120);
        return label && presetValue ? { label, value: presetValue } : null;
      }),
    },
    sparkline: parseSparkline(sparkline),
    events: rows(correlations.events, 100, (candidate) => {
      if (!isJsonObject(candidate)) return null;
      const at = finiteNumberOrNull(candidate.at);
      return at === null ? null : {
        at, cpuPercent: finiteNumberOrNull(candidate.cpuPercent), tempC: finiteNumberOrNull(candidate.tempC),
      };
    }),
  };
}

export { parseNetwork, parseStorage } from './gui-intelligence-parse-net-storage.js';
