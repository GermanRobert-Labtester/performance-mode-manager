// PSI field parsers (history, slices, ranked pressure).
import { isJsonObject } from '../shared/safe-json.js';
import { textValue, finiteNumberOrNull } from './renderer-contracts.js';
import type { PsiLevel, Resource, SystemPressure } from './gui-psi-parse.js';

function asResource(value: unknown): Resource | null {
  return value === 'cpu' || value === 'memory' || value === 'io' ? value : null;
}

function parseLevel(value: unknown): PsiLevel {
  return value === 'critical' || value === 'warning' ? value : 'ok';
}

function parseReading(value: unknown): { readonly avg10: number | null } | null {
  return isJsonObject(value) ? { avg10: finiteNumberOrNull(value.avg10) } : null;
}

function parseResourcePressure(value: unknown): {
  readonly some: { readonly avg10: number | null } | null;
  readonly full: { readonly avg10: number | null } | null;
  readonly level: PsiLevel;
} {
  if (!isJsonObject(value)) return { some: null, full: null, level: 'ok' };
  return {
    some: parseReading(value.some),
    full: parseReading(value.full),
    level: parseLevel(value.level),
  };
}

export function parseSystemPressure(value: unknown): SystemPressure {
  const row = isJsonObject(value) ? value : {};
  return {
    cpu: parseResourcePressure(row.cpu),
    memory: parseResourcePressure(row.memory),
    io: parseResourcePressure(row.io),
    bottleneck: asResource(row.bottleneck),
  };
}

export function parseHistory(value: unknown): SystemPressure[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((candidate) => {
    if (!isJsonObject(candidate) || !isJsonObject(candidate.system)) return [];
    return [parseSystemPressure(candidate.system)];
  });
}

export function parseSlices(value: unknown): {
  readonly label: string;
  readonly memory: ReturnType<typeof parseResourcePressure> | null;
  readonly level: PsiLevel;
}[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((candidate) => {
    if (!isJsonObject(candidate)) return [];
    const label = textValue(candidate.label);
    if (!label) return [];
    return [{
      label,
      memory: isJsonObject(candidate.memory) ? parseResourcePressure(candidate.memory) : null,
      level: parseLevel(candidate.level),
    }];
  });
}

export function parseRankedPressure(value: unknown): {
  readonly name: string;
  readonly appId: string | null;
  readonly peakAvg10: number | null;
  readonly level: PsiLevel;
}[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((candidate) => {
    if (!isJsonObject(candidate)) return [];
    const appId = textValue(candidate.appId);
    const name = textValue(candidate.name) ?? appId;
    if (!name) return [];
    return [{ name, appId, peakAvg10: finiteNumberOrNull(candidate.peakAvg10), level: parseLevel(candidate.level) }];
  });
}

export {
  parseAnomalies,
  parseAdvice,
  parseTriggers,
  parseKernelCorrelation,
  parseProcessSnapshots,
} from './gui-psi-parse-triggers.js';
