// Health snapshot sub-parsers (USB, SMART, env, temp cache, kernel messages).
import { isJsonObject } from '../shared/safe-json.js';
import { asUsbSysfsPath } from '../shared/ipc-contracts/system-health.js';
import { textValue, finiteNumberOrNull } from './renderer-contracts.js';
import { rows, severity, stringList } from './gui-health-parse.js';
import type { HealthSnapshot } from './gui-health-parse.js';

export function parseUsbDevices(usb: Record<string, unknown>): HealthSnapshot['usbDevices'] {
  return rows(usb.devices, 40, (candidate) => {
    if (!isJsonObject(candidate)) return null;
    const sysfsName = textValue(candidate.sysfsName, 200);
    if (!sysfsName) return null;
    return {
      enabled: candidate.enabled === true,
      path: asUsbSysfsPath(candidate.path),
      sysfsName,
      product: textValue(candidate.product, 300) ?? '',
      manufacturer: textValue(candidate.manufacturer, 300) ?? '',
      label: textValue(candidate.label, 300) ?? '',
    };
  });
}

export function parseSmartDevices(smart: Record<string, unknown>): HealthSnapshot['smartDevices'] {
  return rows(smart.devices, 100, (candidate) => {
    if (!isJsonObject(candidate)) return null;
    const device = textValue(candidate.device, 300);
    if (!device) return null;
    return {
      level: severity(candidate.level),
      device,
      type: textValue(candidate.type, 80) ?? '',
      percentageUsed: finiteNumberOrNull(candidate.percentageUsed),
      health: textValue(candidate.health, 120) ?? '—',
      temperatureC: finiteNumberOrNull(candidate.temperatureC),
    };
  });
}

export function parseEnvVars(environment: Record<string, unknown>): HealthSnapshot['environment'] {
  return {
    waylandHints: stringList(environment.waylandHints, 40),
    vars: rows(environment.vars, 80, (candidate) => {
      if (!isJsonObject(candidate)) return null;
      const name = textValue(candidate.name, 200);
      if (!name) return null;
      return { name, value: textValue(candidate.value, 2000) ?? '', source: textValue(candidate.source, 500) ?? '' };
    }),
  };
}

export function parseTempCache(tempCache: Record<string, unknown>): HealthSnapshot['tempCache'] {
  return {
    tmpOnTmpfs: tempCache.tmpOnTmpfs === true,
    dirs: rows(tempCache.dirs, 100, (candidate) => {
      if (!isJsonObject(candidate)) return null;
      const name = textValue(candidate.name, 500);
      return name ? { name, bytes: finiteNumberOrNull(candidate.bytes), reclaimable: candidate.reclaimable === true } : null;
    }),
  };
}

export function parseKernelMessages(kernelRing: Record<string, unknown>): HealthSnapshot['kernelMessages'] {
  return rows(kernelRing.messages, 200, (candidate) => {
    if (!isJsonObject(candidate)) return null;
    const match = isJsonObject(candidate.match) ? candidate.match : null;
    const line = textValue(candidate.line, 4000) ?? '';
    const fix = match ? textValue(match.fix, 4000) ?? '' : '';
    if (!line && !fix) return null;
    return { priority: textValue(candidate.priority, 80) ?? '', line, fix, matched: match !== null };
  });
}
