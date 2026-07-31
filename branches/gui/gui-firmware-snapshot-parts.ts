// Firmware snapshot section parsers (platform, oem, nvidia, validation, lists).
import { isJsonObject } from '../shared/safe-json.js';
import {
  asFirmwareCategory,
  asFirmwarePolicyAction,
  asFwupdDeviceId,
} from '../shared/ipc-validators/firmware.js';
import { textValue, finiteNumberOrNull } from './renderer-contracts.js';
import {
  nested,
  parseDevice,
  parseTimestamp,
  rows,
  safeHttpsUrl,
} from './gui-firmware-parse.js';
import type { FirmwareSnapshot } from './gui-firmware-parse.js';

export function parseFirmwareUpdates(fwupd: Record<string, unknown>): FirmwareSnapshot['updates'] {
  return rows(fwupd.updates, 20, (candidate) => {
    if (!isJsonObject(candidate)) return null;
    const id = asFwupdDeviceId(candidate.id);
    const category = asFirmwareCategory(candidate.category);
    const name = textValue(candidate.updateName, 500) ?? textValue(candidate.name, 500);
    if (!id || !category || !name) return null;
    return { id, category, name, version: textValue(candidate.updateVersion, 300) ?? '—' };
  });
}

export function parseFirmwarePolicies(policies: Record<string, unknown>): FirmwareSnapshot['policies'] {
  return Object.entries(policies).flatMap(([rawCategory, rawAction]) => {
    const category = asFirmwareCategory(rawCategory);
    const action = asFirmwarePolicyAction(rawAction);
    return category && action ? [{ category, action }] : [];
  });
}

export function parseFirmwareStaging(staging: Record<string, unknown>): FirmwareSnapshot['staging'] {
  return rows(staging.queue, 100, (candidate) => {
    if (!isJsonObject(candidate)) return null;
    const name = textValue(candidate.name, 500);
    const category = asFirmwareCategory(candidate.category);
    return name && category ? { name, category } : null;
  });
}

export function parseOemSection(oem: Record<string, unknown>): FirmwareSnapshot['oem'] {
  const dmi = nested(oem, 'dmi');
  const channel = nested(oem, 'channel');
  return {
    productName: textValue(dmi.product_name, 500) ?? '—',
    lvfsBiosVersion: textValue(oem.lvfsBiosVersion, 300) ?? '—',
    supportUrl: safeHttpsUrl(channel.supportUrl),
    note: textValue(channel.note) ?? '',
  };
}

export function parseNvidiaSection(nvidia: Record<string, unknown>): FirmwareSnapshot['nvidia'] {
  const gsp = nested(nvidia, 'gsp');
  return {
    available: nvidia.available === true,
    gspVersion: textValue(gsp.gspVersion, 300) ?? '—',
    vbios: textValue(nvidia.vbios, 300) ?? '—',
    note: textValue(nvidia.note) ?? '',
    regressionsNote: textValue(nvidia.regressionsNote) ?? '',
  };
}

export function parseDockPeripheral(
  dockPeripheral: Record<string, unknown>,
): FirmwareSnapshot['dockPeripheral'] {
  return {
    dock: rows(dockPeripheral.dock, 40, parseDevice),
    peripheral: rows(dockPeripheral.peripheral, 40, parseDevice),
  };
}

function parseBatterySupply(platform: Record<string, unknown>): FirmwareSnapshot['platform']['battery'] {
  const battery = nested(platform, 'battery');
  const supplies = rows(battery.supplies, 4, (candidate) => {
    if (!isJsonObject(candidate)) return null;
    const conservationMode = typeof candidate.conservationMode === 'boolean'
      ? candidate.conservationMode
      : null;
    return {
      capacityPercent: finiteNumberOrNull(candidate.capacityPercent),
      cycleCount: finiteNumberOrNull(candidate.cycleCount),
      conservationMode,
    };
  });
  return supplies[0] ?? null;
}

function parseAdaptive(platform: Record<string, unknown>): FirmwareSnapshot['platform']['adaptive'] {
  const adaptive = nested(platform, 'adaptive');
  const headroom = nested(adaptive, 'headroom');
  return {
    headroomC: finiteNumberOrNull(headroom.headroomC),
    ryzenadjAvailable: adaptive.ryzenadjAvailable === true,
    ryzenadjError: textValue(adaptive.ryzenadjError) ?? '',
    actions: rows(adaptive.recommendedActions, 20, (candidate) => {
      if (!isJsonObject(candidate)) return null;
      const type = textValue(candidate.type, 120);
      const value = textValue(candidate.profileId, 120) ?? textValue(candidate.level, 120) ?? '';
      return type ? { type, value } : null;
    }),
  };
}

function parseHybrid(platform: Record<string, unknown>): FirmwareSnapshot['platform']['hybrid'] {
  const hybrid = nested(platform, 'hybrid');
  return {
    hybridCapable: hybrid.hybridCapable === true,
    amdCards: Array.isArray(hybrid.amdgpuCards) ? Math.min(hybrid.amdgpuCards.length, 100) : 0,
    nvidiaPresent: hybrid.nvidiaPresent === true,
    primeOffload: textValue(hybrid.primeOffload, 300) ?? '',
  };
}

function parsePciLinks(platform: Record<string, unknown>): FirmwareSnapshot['platform']['pciLinks'] {
  const pci = nested(platform, 'pci');
  return rows(pci.links, 40, (candidate) => {
    if (!isJsonObject(candidate)) return null;
    const slot = textValue(candidate.slot, 100);
    if (!slot) return null;
    return {
      slot,
      currentWidth: finiteNumberOrNull(candidate.currentWidth),
      capWidth: finiteNumberOrNull(candidate.capWidth),
      degraded: candidate.degraded === true,
    };
  });
}

function parsePsu(platform: Record<string, unknown>): FirmwareSnapshot['platform']['psu'] {
  const psu = nested(platform, 'psu');
  return {
    totalW: finiteNumberOrNull(psu.totalW),
    loadPct: finiteNumberOrNull(psu.loadPct),
    efficiencyBand: textValue(psu.efficiencyBand, 120) ?? '—',
  };
}

function parseFans(platform: Record<string, unknown>): FirmwareSnapshot['platform']['fans'] {
  const fans = nested(platform, 'fans');
  return {
    rows: rows(fans.fans, 40, (candidate) => {
      if (!isJsonObject(candidate)) return null;
      const name = textValue(candidate.name, 300);
      if (!name) return null;
      return { name, fan: finiteNumberOrNull(candidate.fan), rpm: finiteNumberOrNull(candidate.rpm) };
    }),
    designerNote: textValue(fans.designerNote) ?? '',
  };
}

export function parsePlatformSection(platform: Record<string, unknown>): FirmwareSnapshot['platform'] {
  return {
    battery: parseBatterySupply(platform),
    adaptive: parseAdaptive(platform),
    hybrid: parseHybrid(platform),
    pciLinks: parsePciLinks(platform),
    psu: parsePsu(platform),
    fans: parseFans(platform),
  };
}

export function parseValidationSection(
  validation: Record<string, unknown>,
): FirmwareSnapshot['validation'] {
  const validationPre = isJsonObject(validation.pre) ? validation.pre : {};
  const validationPost = isJsonObject(validation.post) ? validation.post : {};
  return {
    available: validation.available === true,
    preTimestamp: parseTimestamp(validationPre.timestamp),
    postTimestamp: parseTimestamp(validationPost.timestamp),
    regressions: rows(validation.regressions, 40, (candidate) =>
      isJsonObject(candidate) ? textValue(candidate.type, 200) : null),
  };
}

