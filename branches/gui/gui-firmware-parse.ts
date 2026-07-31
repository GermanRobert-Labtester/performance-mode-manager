// Unified firmware update dashboard + laptop/tower platform controls.
import { escapeHtml, loadingState, section } from './gui-dom.js';
import { warn as logWarn } from './log.js';
import { t } from './i18n.js';
import { isJsonObject } from '../shared/safe-json.js';
import { buildProgressView, formatProgressBar, type ProgressView } from '../shared/ui/progress.js';
import {
  asBatteryThreshold,
  asFirmwareCategory,
  asFirmwarePolicyAction,
  asFwupdDeviceId,
  asFwupdDeviceIds,
} from '../shared/ipc-validators/firmware.js';
import { textValue, finiteNumberOrNull } from './renderer-contracts.js';

export { asBatteryThreshold } from '../shared/ipc-validators/firmware.js';

type NoticeLevel = 'success' | 'warning' | 'error';
type ValidationMode = 'pre' | 'post';

export interface FirmwareViewOptions {
  readonly getFirmwareSnapshot: () => Promise<unknown>;
  readonly setFirmwarePolicy: (category: string, action: string) => Promise<unknown>;
  readonly stageFirmwareUpdates: (ids: readonly string[]) => Promise<unknown>;
  readonly clearFirmwareStaging: () => Promise<unknown>;
  readonly enableFwupdRefresh: () => Promise<unknown>;
  readonly captureFirmwareValidation: (mode: ValidationMode) => Promise<unknown>;
  readonly setBatteryChargeThreshold: (percent: number) => Promise<unknown>;
  readonly applyFirmwareUpdate: (id: string) => Promise<unknown>;
  readonly authenticateFresh: () => Promise<unknown>;
  readonly notify?: (message: string, level: NoticeLevel) => void;
}

interface FirmwareDevice {
  readonly id: string | null;
  readonly name: string;
  readonly category: string;
  readonly version: string;
  readonly risk: string;
  readonly policyAction: string;
  readonly internal: boolean;
  readonly updatable: boolean;
}

export interface FirmwareSnapshot {
  readonly devices: readonly FirmwareDevice[];
  readonly updates: readonly {
    readonly id: string; readonly name: string; readonly version: string; readonly category: string;
  }[];
  readonly refreshTimerEnabled: boolean;
  readonly policies: readonly { readonly category: string; readonly action: string }[];
  readonly staging: readonly { readonly name: string; readonly category: string }[];
  readonly oem: {
    readonly productName: string; readonly lvfsBiosVersion: string;
    readonly supportUrl: string | null; readonly note: string;
  };
  readonly nvidia: {
    readonly available: boolean; readonly gspVersion: string; readonly vbios: string;
    readonly note: string; readonly regressionsNote: string;
  };
  readonly dockPeripheral: {
    readonly dock: readonly FirmwareDevice[]; readonly peripheral: readonly FirmwareDevice[];
  };
  readonly platform: {
    readonly battery: {
      readonly capacityPercent: number | null; readonly cycleCount: number | null;
      readonly conservationMode: boolean | null;
    } | null;
    readonly adaptive: {
      readonly headroomC: number | null; readonly ryzenadjAvailable: boolean; readonly ryzenadjError: string;
      readonly actions: readonly { readonly type: string; readonly value: string }[];
    };
    readonly hybrid: {
      readonly hybridCapable: boolean; readonly amdCards: number; readonly nvidiaPresent: boolean;
      readonly primeOffload: string;
    };
    readonly pciLinks: readonly {
      readonly slot: string; readonly currentWidth: number | null; readonly capWidth: number | null; readonly degraded: boolean;
    }[];
    readonly psu: { readonly totalW: number | null; readonly loadPct: number | null; readonly efficiencyBand: string };
    readonly fans: {
      readonly rows: readonly { readonly name: string; readonly fan: number | null; readonly rpm: number | null }[];
      readonly designerNote: string;
    };
  };
  readonly validation: {
    readonly available: boolean; readonly preTimestamp: number | null; readonly postTimestamp: number | null;
    readonly regressions: readonly string[];
  };
}

export type FirmwareCommand =
  | { readonly action: 'enable-refresh'; readonly freshAuth: true }
  | { readonly action: 'pre-validate'; readonly mode: 'pre'; readonly freshAuth: false }
  | { readonly action: 'post-validate'; readonly mode: 'post'; readonly freshAuth: false }
  | { readonly action: 'clear-staging'; readonly freshAuth: false }
  | { readonly action: 'stage-updates'; readonly ids: readonly string[]; readonly freshAuth: false }
  | { readonly action: 'set-policy'; readonly category: string; readonly policy: string; readonly freshAuth: false }
  | { readonly action: 'apply-update'; readonly id: string; readonly freshAuth: true }
  | { readonly action: 'battery-threshold'; readonly freshAuth: true };



export function rows<T>(value: unknown, limit: number, parse: (candidate: unknown) => T | null): T[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, limit).flatMap((candidate) => {
    const parsed = parse(candidate);
    return parsed ? [parsed] : [];
  });
}

export function nested(value: unknown, key: string): Record<string, unknown> {
  return isJsonObject(value) && isJsonObject(value[key]) ? value[key] : {};
}

export function safeHttpsUrl(value: unknown): string | null {
  const text = textValue(value, 2_048);
  if (!text) return null;
  try {
    const parsed = new URL(text);
    return parsed.protocol === 'https:' ? parsed.href : null;
  } catch {
    return null;
  }
}

export function parseDevice(value: unknown): FirmwareDevice | null {
  if (!isJsonObject(value)) return null;
  const name = textValue(value.name, 500);
  const category = asFirmwareCategory(value.category);
  if (!name || !category) return null;
  const policy = isJsonObject(value.policy) ? value.policy : {};
  return {
    id: asFwupdDeviceId(value.id),
    name,
    category,
    version: textValue(value.version, 300) ?? '—',
    risk: textValue(value.risk, 80) ?? 'unknown',
    policyAction: asFirmwarePolicyAction(policy.action) ?? 'notify',
    internal: value.internal === true,
    updatable: value.updatable === true,
  };
}

export function parseTimestamp(value: unknown): number | null {
  const number = finiteNumberOrNull(value);
  return number !== null && number > 0 ? number : null;
}

export function parseMutation(value: unknown): { readonly success: boolean; readonly error: string } {
  return {
    success: isJsonObject(value) && value.success === true,
    error: isJsonObject(value) ? textValue(value.error) ?? '' : '',
  };
}

export function queueResultSucceeded(value: unknown): boolean {
  return isJsonObject(value) && Array.isArray(value.queue);
}

export function validationResultSucceeded(value: unknown, mode: ValidationMode): boolean {
  return isJsonObject(value) && value.label === mode && parseTimestamp(value.timestamp) !== null;
}

export function parseFirmwareCommand(
  action: unknown,
  data: Readonly<Record<string, string | undefined>>,
  snapshot: FirmwareSnapshot | null,
): FirmwareCommand | null {
  if (typeof action !== 'string') return null;
  const handlers: Record<string, () => FirmwareCommand | null> = {
    'enable-refresh': () => ({ action: 'enable-refresh', freshAuth: true }),
    'pre-validate': () => ({ action: 'pre-validate', mode: 'pre', freshAuth: false }),
    'post-validate': () => ({ action: 'post-validate', mode: 'post', freshAuth: false }),
    'clear-staging': () => ({ action: 'clear-staging', freshAuth: false }),
    'battery-threshold': () => ({ action: 'battery-threshold', freshAuth: true }),
    'stage-updates': () => {
      const ids = asFwupdDeviceIds(snapshot?.updates.map((update) => update.id));
      return ids ? { action: 'stage-updates', ids, freshAuth: false } : null;
    },
    'set-policy': () => {
      const category = asFirmwareCategory(data.category);
      const policy = asFirmwarePolicyAction(data.policy);
      return category && policy
        ? { action: 'set-policy', category, policy, freshAuth: false }
        : null;
    },
    'apply-update': () => {
      const id = asFwupdDeviceId(data.deviceId);
      return id ? { action: 'apply-update', id, freshAuth: true } : null;
    },
  };
  return handlers[action]?.() ?? null;
}


export {
  actionButton,
  parseFirmwareSnapshot,
} from './gui-firmware-snapshot.js';
