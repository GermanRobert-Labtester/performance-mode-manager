// AMD APU scenario, pstate, firmware, and ROCm helpers.
import {
  AGESA_KNOWN_ISSUES,
  APU_SCENARIO_RULES,
  parsedMetric,
  type ApuScenarioRecommendation,
} from './amd-intelligence.js';

type UnknownRecord = Record<string, unknown>;
function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function finiteNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string' || value.trim() === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}
function integerValue(value: unknown): number | null {
  if (typeof value === 'number') return Number.isSafeInteger(value) ? value : null;
  if (typeof value !== 'string' || !/^-?\d+$/.test(value.trim())) return null;
  const number = Number.parseInt(value, 10);
  return Number.isSafeInteger(number) ? number : null;
}
export function detectApuScenario(
  processes: readonly unknown[] = [],
  { onBattery = false }: { onBattery?: boolean } = {},
): ApuScenarioRecommendation {
  const names = processes.map(process => {
    if (!isRecord(process)) return '';
    return typeof process.name === 'string' ? process.name.toLowerCase() : '';
  });
  const has = (hints: readonly string[]): boolean => hints.some(h => names.some(n => n.includes(h)));
  const matched = APU_SCENARIO_RULES.find((rule) => rule.match(has, onBattery));
  if (matched) {
    return { scenario: matched.scenario, profileId: matched.profileId, reason: matched.reason };
  }
  return { scenario: 'balanced', profileId: 'compile', reason: 'Default balanced envelope' };
}

export type AmdPstateStatus = 'active' | 'passive' | 'guided' | 'disable' | 'unknown';

export function parseAmdPstateStatus(text: unknown): AmdPstateStatus {
  const raw = String(text ?? '').trim().toLowerCase();
  switch (raw) {
    case 'active':
    case 'passive':
    case 'guided':
    case 'disable':
      return raw;
    default:
      return 'unknown';
  }
}

export function parseAmdPstateFromCmdline(cmdline: unknown): string | null {
  const match = /(?:^|\s)amd_pstate=([^\s]+)/.exec(String(cmdline ?? ''));
  return match ? match[1] : null;
}

export function parseAmdgpuDmesgFirmware(lines: readonly string[] = []): string[] {
  const loaded: string[] = [];
  for (const line of lines) {
    const m = /amdgpu.*(?:firmware|loading|Using).*?(amdgpu\/[^\s'"]+\.bin)/i.exec(line)
      || /loading.*?([a-z0-9_/-]+\.bin)/i.exec(line);
    if (m) loaded.push(m[1].replace(/^.*\//, ''));
    const ver = /amdgpu:.*version\s+([0-9a-fx.]+)/i.exec(line);
    if (ver) loaded.push(`version:${ver[1]}`);
  }
  return [...new Set(loaded)];
}

export function compareFirmwareOnDisk(loadedBasenames: readonly string[] = [], diskFiles: readonly string[] = []) {
  const diskSet = new Set(diskFiles.map(f => f.replace(/^.*\//, '')));
  const loadedSet = new Set(loadedBasenames.filter(f => f.endsWith('.bin')));
  const pendingReboot = [...diskSet].filter(f => !loadedSet.has(f)).slice(0, 12);
  return {
    loaded: [...loadedSet],
    installedCount: diskSet.size,
    pendingReboot,
    rebootRecommended: pendingReboot.length > 0 && loadedSet.size > 0,
  };
}

export function parseRocmSmiSections(text: unknown) {
  const raw = String(text ?? '');
  const section = (title: string): string => {
    const re = new RegExp(`${title}[\\s\\S]*?(?=\\n=|$)`, 'i');
    return (re.exec(raw) ?? [])[0] ?? '';
  };
  const pick = (body: string, pattern: RegExp): string | null => {
    const match = pattern.exec(body);
    return match ? match[1].trim() : null;
  };
  const tempBody = section('Temperature');
  const powerBody = section('Power Consumption');
  const useBody = section('% time GPU is busy');
  const memBody = section('Current Memory Use');
  return {
    edgeTempC: parsedMetric(pick(tempBody, /Temperature.*?:\s*([\d.]+)/)),
    powerW: parsedMetric(pick(powerBody, /Power.*?:\s*([\d.]+)/)),
    gpuUsePct: parsedMetric(pick(useBody, /GPU use.*?:\s*([\d.]+)/)),
    vramPct: parsedMetric(pick(memBody, /VRAM%.*?:\s*([\d.]+)/)),
    rawAvailable: raw.length > 0,
  };
}

export function lookupAgesaIssues(version: unknown = '') {
  const ver = String(version);
  if (!ver) return [];
  return AGESA_KNOWN_ISSUES.filter(entry => entry.pattern.test(ver));
}

export function parseAgesaFromText(text: unknown): string | null {
  const match = /AGESA[^A-Za-z0-9]*([A-Za-z0-9!. _-]{4,64})/i.exec(String(text ?? ''));
  return match ? match[1].trim() : null;
}

export interface AmdctlState {
  readonly state: string;
  readonly fid: number;
  readonly vid: number;
  readonly frequencyMhz: number;
}

export function parseAmdctlList(text: unknown): AmdctlState[] {
  const rows: AmdctlState[] = [];
  for (const line of String(text ?? '').split('\n')) {
    const cols = line.trim().split(/\s+/);
    if (cols.length < 4 || !/^P\d/i.test(cols[0])) continue;
    const fid = Number.parseInt(cols[1], 10);
    const vid = Number.parseInt(cols[2], 10);
    const frequencyMhz = Number.parseInt(cols[3], 10);
    if (![fid, vid, frequencyMhz].every(Number.isFinite)) continue;
    rows.push({ state: cols[0], fid, vid, frequencyMhz });
  }
  return rows;
}

export function summarizeInfinityFabric(info: unknown, hardware: unknown = {}) {
  const infoRecord = isRecord(info) ? info : {};
  const hardwareRecord = isRecord(hardware) ? hardware : {};
  const ifMhz = finiteNumber(infoRecord.infinityFabricMhz);
  const memMhz = finiteNumber(infoRecord.memoryClockMhz);
  const ccds = finiteNumber(hardwareRecord.ccds);
  const notes: string[] = [];
  if (ifMhz != null && memMhz != null) {
    const ratio = memMhz > 0 ? (ifMhz / memMhz) : null;
    if (ratio != null && ratio < 0.9) notes.push('IF runs below memory clock — latency may be elevated.');
    if (ratio != null && ratio >= 1) notes.push('IF matched or above memory clock — good for latency-sensitive workloads.');
  }
  if (ccds != null && ccds > 1) {
    notes.push(`Multi-CCD topology (${ccds} CCDs) — inter-CCD latency matters for some workloads.`);
  }
  return {
    infinityFabricMhz: ifMhz,
    memoryClockMhz: memMhz,
    ccds,
    notes,
  };
}
