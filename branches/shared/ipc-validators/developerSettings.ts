// Pure IPC validators for developer-settings mutators (no Node I/O).

import {
  SUDO_CACHE_PRESETS,
  type SudoCacheScope,
} from '../qol/developer-settings.js';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const KNOWN_PRESET_IDS = new Set(SUDO_CACHE_PRESETS.map((p) => p.id));

export function asAuthContextTabId(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const tabId = value.trim();
  if (!tabId || tabId.length > 64) return null;
  if (!/^[\w.-]+$/.test(tabId)) return null;
  return tabId;
}

export function asDeveloperModePayload(value: unknown): {
  readonly enabled: boolean;
  readonly tabId?: string;
} | null {
  if (!isRecord(value) || typeof value.enabled !== 'boolean') return null;
  if (value.tabId === undefined) return { enabled: value.enabled };
  const tabId = asAuthContextTabId(value.tabId);
  if (!tabId) return null;
  return { enabled: value.enabled, tabId };
}

export function asSudoCachePolicyPayload(value: unknown): {
  readonly presetId?: string;
  readonly scope?: SudoCacheScope;
  readonly tabId?: string;
} | null {
  if (!isRecord(value)) return null;
  let presetId: string | undefined;
  if (value.presetId !== undefined) {
    if (typeof value.presetId !== 'string' || !KNOWN_PRESET_IDS.has(value.presetId)) return null;
    presetId = value.presetId;
  }
  let scope: SudoCacheScope | undefined;
  if (value.scope !== undefined) {
    if (value.scope !== 'per-tab' && value.scope !== 'app-wide') return null;
    scope = value.scope;
  }
  let tabId: string | undefined;
  if (value.tabId !== undefined) {
    const safe = asAuthContextTabId(value.tabId);
    if (!safe) return null;
    tabId = safe;
  }
  return {
    ...(presetId !== undefined ? { presetId } : {}),
    ...(scope !== undefined ? { scope } : {}),
    ...(tabId !== undefined ? { tabId } : {}),
  };
}

export function asDeveloperSettingsPartial(value: unknown): {
  readonly developerModeEnabled: boolean;
} | null {
  if (!isRecord(value) || typeof value.developerModeEnabled !== 'boolean') return null;
  return { developerModeEnabled: value.developerModeEnabled };
}
