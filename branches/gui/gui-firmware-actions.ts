// Firmware mutation dispatch helpers for FirmwareView.
import { isJsonObject } from '../shared/safe-json.js';
import { textValue } from './renderer-contracts.js';
import { t } from './i18n.js';
import {
  parseFirmwareCommand,
  queueResultSucceeded,
  validationResultSucceeded,
} from './gui-firmware-parse.js';
import type { FirmwareViewOptions } from './gui-firmware-parse.js';

type FirmwareCommand = NonNullable<ReturnType<typeof parseFirmwareCommand>>;

export type FirmwareActionHost = {
  options: FirmwareViewOptions;
  notifyMutation(value: unknown, message: string): boolean;
  startProgress(description: string): void;
  stopProgress(): void;
  refresh(): Promise<void>;
};

type ActionHandler = (host: FirmwareActionHost, command: FirmwareCommand, threshold: number | null) => Promise<void>;

async function enableRefresh(host: FirmwareActionHost): Promise<void> {
  if (host.notifyMutation(await host.options.enableFwupdRefresh(), t('fwRefreshEnabled'))) {
    await host.refresh();
  }
}

async function validate(host: FirmwareActionHost, command: FirmwareCommand): Promise<void> {
  if (command.action !== 'pre-validate' && command.action !== 'post-validate') return;
  const result = await host.options.captureFirmwareValidation(command.mode);
  if (validationResultSucceeded(result, command.mode)) {
    host.options.notify?.(command.mode === 'pre' ? t('fwPreSnapshot') : t('fwPostSnapshot'), 'success');
    await host.refresh();
    return;
  }
  host.options.notify?.(
    isJsonObject(result) ? textValue(result.error) ?? t('fwActionFailed') : t('fwActionFailed'),
    'error',
  );
}

async function clearStaging(host: FirmwareActionHost): Promise<void> {
  const result = await host.options.clearFirmwareStaging();
  if (queueResultSucceeded(result)) {
    host.options.notify?.(t('fwStagingCleared'), 'success');
    await host.refresh();
    return;
  }
  host.options.notify?.(
    isJsonObject(result) ? textValue(result.error) ?? t('fwActionFailed') : t('fwActionFailed'),
    'error',
  );
}

async function stageUpdates(host: FirmwareActionHost, command: FirmwareCommand): Promise<void> {
  if (command.action !== 'stage-updates') return;
  const result = await host.options.stageFirmwareUpdates(command.ids);
  if (queueResultSucceeded(result)) {
    host.options.notify?.(t('fwStaged'), 'success');
    await host.refresh();
    return;
  }
  host.options.notify?.(
    isJsonObject(result) ? textValue(result.error) ?? t('fwActionFailed') : t('fwActionFailed'),
    'error',
  );
}

async function setPolicy(host: FirmwareActionHost, command: FirmwareCommand): Promise<void> {
  if (command.action !== 'set-policy') return;
  if (host.notifyMutation(await host.options.setFirmwarePolicy(command.category, command.policy), command.policy)) {
    await host.refresh();
  }
}

async function applyUpdate(host: FirmwareActionHost, command: FirmwareCommand): Promise<void> {
  if (command.action !== 'apply-update') return;
  host.startProgress(t('fwUpdateStarted'));
  host.notifyMutation(await host.options.applyFirmwareUpdate(command.id), t('fwUpdateStarted'));
  host.stopProgress();
}

async function batteryThreshold(
  host: FirmwareActionHost,
  _command: FirmwareCommand,
  threshold: number | null,
): Promise<void> {
  if (threshold === null) return;
  if (host.notifyMutation(await host.options.setBatteryChargeThreshold(threshold), t('fwBatterySet'))) {
    await host.refresh();
  }
}

const HANDLERS: Readonly<Record<string, ActionHandler>> = {
  'enable-refresh': (host) => enableRefresh(host),
  'pre-validate': (host, command) => validate(host, command),
  'post-validate': (host, command) => validate(host, command),
  'clear-staging': (host) => clearStaging(host),
  'stage-updates': (host, command) => stageUpdates(host, command),
  'set-policy': (host, command) => setPolicy(host, command),
  'apply-update': (host, command) => applyUpdate(host, command),
  'battery-threshold': (host, command, threshold) => batteryThreshold(host, command, threshold),
};

export async function runFirmwareAction(
  host: FirmwareActionHost,
  command: FirmwareCommand,
  threshold: number | null,
): Promise<void> {
  const handler = HANDLERS[command.action];
  if (handler) await handler(host, command, threshold);
}
