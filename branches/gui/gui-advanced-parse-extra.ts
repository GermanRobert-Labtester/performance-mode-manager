// Secondary advanced parsers (TCP, RPS, tiered, kernel Hz, CPU cores, IRQ).
import { isJsonObject } from '../shared/safe-json.js';
import { textValue, finiteNumberOrNull } from './renderer-contracts.js';
import type { AdvancedSnapshot, TcpPanel } from './gui-advanced-parse.js';

function isSafeToken(value: unknown): value is string {
  return typeof value === 'string' && /^[a-z0-9_-]{1,32}$/.test(value);
}

export function parseTcp(value: unknown): TcpPanel | null {
  if (!isJsonObject(value)) return null;
  const current = textValue(value.current, 80) ?? '—';
  const ranked = Array.isArray(value.ranked) ? value.ranked.flatMap((candidate) => {
    if (!isJsonObject(candidate) || !isSafeToken(candidate.algorithm)) return [];
    return [{
      algorithm: candidate.algorithm,
      rttMs: finiteNumberOrNull(candidate.rttMs),
      throughputMbps: finiteNumberOrNull(candidate.throughputMbps),
      active: candidate.note === 'active',
    }];
  }) : [];
  return {
    current,
    recommended: textValue(value.recommended, 80) ?? current,
    note: textValue(value.note) ?? '',
    ranked,
  };
}

export function parseRps(value: unknown): AdvancedSnapshot['rps'] {
  const source = isJsonObject(value) && Array.isArray(value.interfaces) ? value.interfaces : [];
  const interfaces = source.flatMap((candidate) => {
    if (!isJsonObject(candidate)) return [];
    const iface = textValue(candidate.iface, 80);
    const recommendation = isJsonObject(candidate.recommendation) ? candidate.recommendation : {};
    return iface ? [{
      iface,
      note: textValue(recommendation.note) ?? '',
      exampleMask: textValue(recommendation.exampleMask, 200) ?? '—',
    }] : [];
  });
  return { interfaces };
}

export function parseTiered(value: unknown): AdvancedSnapshot['tiered'] {
  const source = isJsonObject(value) && Array.isArray(value.hints) ? value.hints : [];
  const hints = source.flatMap((candidate) => {
    if (!isJsonObject(candidate)) return [];
    const tech = textValue(candidate.tech, 120);
    const note = textValue(candidate.note);
    return tech && note ? [{ tech, note }] : [];
  });
  return { hints };
}

export function parseKernelHz(value: unknown): AdvancedSnapshot['kernelHz'] {
  if (!isJsonObject(value)) return null;
  return {
    hz: finiteNumberOrNull(value.hz),
    nohzFull: value.nohzFull === true,
    recommendation: textValue(value.recommendation, 80) ?? 'unknown',
  };
}

export function parseCpuCores(value: unknown): AdvancedSnapshot['cpuCores'] {
  const source = isJsonObject(value) && Array.isArray(value.cores) ? value.cores : [];
  const cores = source.flatMap((candidate) => {
    if (!isJsonObject(candidate)) return [];
    const cpu = finiteNumberOrNull(candidate.cpu);
    return cpu !== null && Number.isInteger(cpu) && cpu >= 0 ? [{
      cpu,
      currentMhz: finiteNumberOrNull(candidate.currentMhz),
      maxMhz: finiteNumberOrNull(candidate.maxMhz),
    }] : [];
  });
  return { cores };
}

export function parseIrq(value: unknown): AdvancedSnapshot['irq'] {
  if (!isJsonObject(value)) return { cpus: 0, groups: [] };
  const source = isJsonObject(value.groups) ? value.groups : {};
  const groups = Object.entries(source).flatMap(([kind, rows]) => (
    Array.isArray(rows) && rows.length > 0 ? [{ kind: kind.slice(0, 80), count: rows.length }] : []
  ));
  return { cpus: Math.max(0, Math.trunc(finiteNumberOrNull(value.cpus) ?? 0)), groups };
}
