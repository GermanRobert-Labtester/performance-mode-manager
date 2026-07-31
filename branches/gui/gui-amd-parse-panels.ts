// AMD dashboard panel parsers (ryzenadj, GPU, firmware, ROCm, AGESA…).
import { isJsonObject } from '../shared/safe-json.js';
import { textValue, finiteNumberOrNull } from './renderer-contracts.js';
import type { AmdSnapshot } from './gui-amd-parse.js';

type RyzenadjProfileId = 'gaming' | 'battery' | 'compile';
type AmdPstateMode = 'active' | 'passive' | 'guided';

const PROFILE_IDS: readonly RyzenadjProfileId[] = ['gaming', 'battery', 'compile'];
const PSTATE_MODES: readonly AmdPstateMode[] = ['active', 'passive', 'guided'];

function isProfileId(value: unknown): value is RyzenadjProfileId {
  return typeof value === 'string' && PROFILE_IDS.some(id => id === value);
}

function isPstateMode(value: unknown): value is AmdPstateMode {
  return typeof value === 'string' && PSTATE_MODES.some(mode => mode === value);
}

export function isCard(value: unknown): value is string {
  return typeof value === 'string' && /^card\d+$/.test(value);
}

function stringList(value: unknown, limit = 100): string[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, limit).flatMap((candidate) => {
    const text = textValue(candidate);
    return text ? [text] : [];
  });
}

function parseProfiles(value: unknown): { id: RyzenadjProfileId; label: string; description: string }[] {
  if (!isJsonObject(value)) return [];
  return Object.values(value).flatMap((candidate) => {
    if (!isJsonObject(candidate) || !isProfileId(candidate.id)) return [];
    const label = textValue(candidate.label, 120);
    const description = textValue(candidate.description);
    return label && description ? [{ id: candidate.id, label, description }] : [];
  });
}

export function parseRyzenadj(value: unknown): AmdSnapshot['ryzenadj'] {
  if (!isJsonObject(value)) return { available: false, error: null, info: null, profiles: [] };
  const rawInfo = isJsonObject(value.info) ? value.info : null;
  const info = rawInfo ? {
    rawAvailable: rawInfo.rawAvailable === true,
    stapmValueMw: finiteNumberOrNull(rawInfo.stapmValueMw),
    stapmLimitMw: finiteNumberOrNull(rawInfo.stapmLimitMw),
    fastValueMw: finiteNumberOrNull(rawInfo.fastValueMw),
    fastLimitMw: finiteNumberOrNull(rawInfo.fastLimitMw),
    tctlValueC: finiteNumberOrNull(rawInfo.tctlValueC),
    tctlLimitC: finiteNumberOrNull(rawInfo.tctlLimitC),
  } : null;
  return {
    available: value.available === true,
    error: textValue(value.error),
    info,
    profiles: parseProfiles(value.profiles),
  };
}

export function parseScenario(value: unknown): AmdSnapshot['scenario'] {
  if (!isJsonObject(value) || !isProfileId(value.profileId)) return null;
  const profile = isJsonObject(value.profile) ? value.profile : {};
  return {
    profileId: value.profileId,
    reason: textValue(value.reason) ?? '',
    profileLabel: textValue(profile.label, 120) ?? value.profileId,
  };
}

export function parsePstate(value: unknown): AmdSnapshot['pstate'] {
  if (!isJsonObject(value)) return { status: '—', bootParam: '—', modes: [] };
  const modes = Array.isArray(value.modes) ? value.modes.flatMap((candidate) => {
    if (!isJsonObject(candidate) || !isPstateMode(candidate.id)) return [];
    const label = textValue(candidate.label, 120);
    const tradeoff = textValue(candidate.tradeoff);
    return label && tradeoff ? [{ id: candidate.id, label, tradeoff }] : [];
  }) : [];
  return {
    status: textValue(value.status, 80) ?? '—',
    bootParam: textValue(value.bootParam, 80) ?? '—',
    modes,
  };
}

export function parseGpu(value: unknown): AmdSnapshot['gpu'] {
  const source = isJsonObject(value) && Array.isArray(value.devices) ? value.devices : [];
  const devices = source.flatMap((candidate) => {
    if (!isJsonObject(candidate) || !isCard(candidate.card)) return [];
    return [{
      card: candidate.card,
      vbios: textValue(candidate.vbios, 200) ?? '—',
      busyPercent: finiteNumberOrNull(candidate.busyPercent),
      powerW: finiteNumberOrNull(candidate.powerW),
      edgeTempC: finiteNumberOrNull(candidate.edgeTempC),
      vramUsedBytes: finiteNumberOrNull(candidate.vramUsedBytes),
      dpmLevel: textValue(candidate.dpmLevel, 80) ?? '—',
      powerLimitPercent: finiteNumberOrNull(candidate.powerLimitPercent),
    }];
  });
  return { devices };
}

export function parseFirmware(value: unknown): AmdSnapshot['firmware'] {
  return isJsonObject(value)
    ? { rebootRecommended: value.rebootRecommended === true, loaded: stringList(value.loaded, 200) }
    : { rebootRecommended: false, loaded: [] };
}

export function parseRocm(value: unknown): AmdSnapshot['rocm'] {
  if (!isJsonObject(value)) return { available: false, note: '', parsed: null };
  const rawParsed = isJsonObject(value.parsed) ? value.parsed : null;
  return {
    available: value.available === true,
    note: textValue(value.note) ?? '',
    parsed: rawParsed ? {
      gpuUsePct: finiteNumberOrNull(rawParsed.gpuUsePct),
      powerW: finiteNumberOrNull(rawParsed.powerW),
      vramPct: finiteNumberOrNull(rawParsed.vramPct),
    } : null,
  };
}

export function parseAgesa(value: unknown): AmdSnapshot['agesa'] {
  if (!isJsonObject(value)) return { version: '', source: '—', issues: [] };
  const issues = Array.isArray(value.issues) ? value.issues.flatMap((candidate) => {
    const note = isJsonObject(candidate) ? textValue(candidate.note) : null;
    return note ? [{ note }] : [];
  }) : [];
  return {
    version: textValue(value.version, 200) ?? '',
    source: textValue(value.source, 120) ?? '—',
    issues,
  };
}

export function parseInfinityFabric(value: unknown): AmdSnapshot['infinityFabric'] {
  if (!isJsonObject(value)) {
    return { infinityFabricMhz: null, memoryClockMhz: null, ccds: null, notes: [] };
  }
  return {
    infinityFabricMhz: finiteNumberOrNull(value.infinityFabricMhz),
    memoryClockMhz: finiteNumberOrNull(value.memoryClockMhz),
    ccds: finiteNumberOrNull(value.ccds),
    notes: stringList(value.notes),
  };
}
