import { escapeHtml } from './gui-dom.js';
import { isJsonObject } from '../shared/safe-json.js';
import { nested, rows, parseDevice } from './gui-firmware-parse.js';
import type {
  FirmwareCommand,
  FirmwareSnapshot,
} from './gui-firmware-parse.js';
import {
  parseDockPeripheral,
  parseFirmwarePolicies,
  parseFirmwareStaging,
  parseFirmwareUpdates,
  parseNvidiaSection,
  parseOemSection,
  parsePlatformSection,
  parseValidationSection,
} from './gui-firmware-snapshot-parts.js';

function asObject(value: unknown): Record<string, unknown> {
  return isJsonObject(value) ? value : {};
}

export function parseFirmwareSnapshot(value: unknown): FirmwareSnapshot | null {
  if (!isJsonObject(value)) return null;
  const fwupd = asObject(value.fwupd);
  const refreshTimer = nested(fwupd, 'refreshTimer');
  return {
    devices: rows(value.devices, 100, parseDevice),
    updates: parseFirmwareUpdates(fwupd),
    refreshTimerEnabled: refreshTimer.enabled === true,
    policies: parseFirmwarePolicies(asObject(value.policies)),
    staging: parseFirmwareStaging(asObject(value.staging)),
    oem: parseOemSection(asObject(value.oem)),
    nvidia: parseNvidiaSection(asObject(value.nvidia)),
    dockPeripheral: parseDockPeripheral(asObject(value.dockPeripheral)),
    platform: parsePlatformSection(asObject(value.platform)),
    validation: parseValidationSection(asObject(value.validation)),
  };
}

export function actionButton(label: string, action: FirmwareCommand['action'], attrs = ''): string {
  return `<button type="button" class="action-btn" data-fw-action="${escapeHtml(action)}" ${attrs}>
    ${escapeHtml(label)}
  </button>`;
}
