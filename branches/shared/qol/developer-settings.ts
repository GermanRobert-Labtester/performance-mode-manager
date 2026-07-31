// Developer / high-risk feature gate + session sudo-cache policy.
// Only developerModeEnabled is persisted across launches. Sudo cache duration
// and app-wide scope always reset to maximum-safety defaults on every start.
import fs from 'fs/promises';
import path from 'path';
import os from 'os';

export type SudoCacheScope = 'per-tab' | 'app-wide';

export interface SessionAuthPolicy {
  sudoCachePresetId: string;
  sudoCacheScope: SudoCacheScope;
}

export interface DeveloperSettings {
  developerModeEnabled: boolean;
  updatedAt: string | null;
}

export interface SudoCachePreset {
  readonly id: string;
  readonly ms: number;
  readonly label: string;
  readonly risk: string;
  readonly color: string;
  readonly cssVar: string;
  readonly dangerLevel: number;
  readonly appWideAllowed: boolean;
  readonly requiresAuthSteps?: number;
  readonly note: string;
}

const CONFIG_DIR = path.join(os.homedir(), '.config', 'performance-mode-manager');
export const DEVELOPER_SETTINGS_FILE = path.join(CONFIG_DIR, 'developer-settings.json');

/** GUI tab ids / TUI screens treated as developer / high-risk when unlocked. */
export const DEVELOPER_FEATURE_IDS = Object.freeze([
  'kernel-params',
  'advanced',
  'linux-deep',
  'linux-v4',
  'linux-v5',
  'linux-v6',
  'linux-v7',
  'codex',
  'automation',
  'nav.kernelParams',
  'nav.advanced',
  'nav.linuxDeep',
  'nav.linuxV4',
  'nav.linuxV5',
  'nav.linuxV6',
  'nav.linuxV7',
  'nav.codex',
  'nav.automation',
]);

export const DEVELOPER_CAUTION = Object.freeze({
  title: 'Enable developer settings',
  summary: 'Use with caution',
  detail:
    'This setting enables all developer options and high-risk features. '
    + 'You use these features at your own risk. Incorrect changes can affect '
    + 'system stability, boot, security, and data. Enabling requires two separate '
    + 'password authentications.',
});

/** Discrete sudo soft-cache durations (session-only; always start at 15s). */
export const SUDO_CACHE_PRESETS: readonly SudoCachePreset[] = Object.freeze([
  {
    id: '15s',
    ms: 15_000,
    label: '15 seconds',
    risk: 'recommended',
    color: 'yellow',
    cssVar: '--auth-cache-yellow',
    dangerLevel: 0,
    appWideAllowed: true,
    note: 'Recommended for security. Shortest reuse window after one password.',
  },
  {
    id: '30s',
    ms: 30_000,
    label: '30 seconds',
    risk: 'moderate',
    color: 'orange',
    cssVar: '--auth-cache-orange',
    dangerLevel: 1,
    appWideAllowed: true,
    note: 'Moderate risk. Acceptable only when actively performing a short batch of admin tasks.',
  },
  {
    id: '45s',
    ms: 45_000,
    label: '45 seconds',
    risk: 'high',
    color: 'red',
    cssVar: '--auth-cache-red',
    dangerLevel: 2,
    appWideAllowed: false,
    requiresAuthSteps: 1,
    note:
      'HIGH RISK: a stolen session or unattended terminal can perform privileged '
      + 'actions for nearly a minute without re-entering a password. Prefer 15s.',
  },
  {
    id: '60s',
    ms: 60_000,
    label: '1 minute',
    risk: 'extreme',
    color: 'red',
    cssVar: '--auth-cache-red',
    dangerLevel: 3,
    appWideAllowed: false,
    requiresAuthSteps: 2,
    note:
      'EXTREMELY DANGEROUS: one password remains usable for a full minute. '
      + 'Malware, another user at the keyboard, or a remote session can escalate '
      + 'privileges without further prompts. Strongly discouraged — use 15s.',
  },
]);

export const DEFAULT_SUDO_CACHE_PRESET_ID = '15s';
export const DEFAULT_SUDO_CACHE_SCOPE: SudoCacheScope = 'per-tab';

export const APP_WIDE_CAUTION = Object.freeze({
  title: 'Application-wide sudo cache',
  summary: 'Cross-tab password reuse',
  detail:
    'By default, a successful password only applies inside the current tab. '
    + 'Application-wide cache reuses one password across every tab. '
    + 'Only 15s and 30s are allowed application-wide; 45s and 1 minute stay locked. '
    + 'Enabling requires two separate password authentications.',
});

const PERSIST_DEFAULTS = Object.freeze({
  developerModeEnabled: false,
  updatedAt: null,
});

/** Session policy — never persisted; reset every process start. */
export function createSessionAuthPolicy(): SessionAuthPolicy {
  return {
    sudoCachePresetId: DEFAULT_SUDO_CACHE_PRESET_ID,
    sudoCacheScope: DEFAULT_SUDO_CACHE_SCOPE,
  };
}

export function getSudoCachePreset(id: unknown): SudoCachePreset {
  return SUDO_CACHE_PRESETS.find((p) => p.id === id) ?? SUDO_CACHE_PRESETS[0];
}

export function listSudoCachePresets({ appWide = false }: { appWide?: boolean } = {}) {
  return SUDO_CACHE_PRESETS.map((p) => ({
    ...p,
    disabled: appWide ? !p.appWideAllowed : false,
  }));
}

/**
 * How many force-auth steps are required to move from one preset to another.
 * Moving into 45s needs 1; into 60s needs 2 total from a safe preset (or +1 from 45s).
 */
export function authStepsToRaiseCache(fromId: unknown, toId: unknown): number {
  const from = getSudoCachePreset(fromId);
  const to = getSudoCachePreset(toId);
  if (to.ms <= from.ms) return 0;
  if (to.dangerLevel <= 1) return 0; // 15→30 free (still confirmed in UI)
  if (to.dangerLevel === 2) return 1; // →45s
  if (to.dangerLevel === 3) {
    // →60s: one step if already at 45s, two if coming from 15/30
    return from.dangerLevel >= 2 ? 1 : 2;
  }
  return 0;
}

function normalizePersisted(raw: unknown): DeveloperSettings {
  const developerModeEnabled = typeof raw === 'object' && raw !== null
    ? Reflect.get(raw, 'developerModeEnabled') === true
    : false;
  const updatedAtValue = typeof raw === 'object' && raw !== null
    ? Reflect.get(raw, 'updatedAt')
    : null;
  return {
    developerModeEnabled,
    updatedAt: typeof updatedAtValue === 'string' ? updatedAtValue : null,
  };
}

export async function loadDeveloperSettings(): Promise<DeveloperSettings> {
  try {
    const text = await fs.readFile(DEVELOPER_SETTINGS_FILE, 'utf8');
    return normalizePersisted(JSON.parse(text));
  } catch {
    return { ...PERSIST_DEFAULTS };
  }
}

export async function saveDeveloperSettings(
  partial: Partial<Pick<DeveloperSettings, 'developerModeEnabled'>> = {},
): Promise<DeveloperSettings> {
  const current = await loadDeveloperSettings();
  const next = normalizePersisted({
    ...current,
    ...partial,
    updatedAt: new Date().toISOString(),
  });
  await fs.mkdir(CONFIG_DIR, { recursive: true, mode: 0o700 });
  await fs.writeFile(DEVELOPER_SETTINGS_FILE, `${JSON.stringify(next, null, 2)}\n`, {
    encoding: 'utf8',
    mode: 0o600,
  });
  return next;
}

export function isDeveloperFeature(id: unknown): boolean {
  if (!id) return false;
  const key = String(id);
  return DEVELOPER_FEATURE_IDS.includes(key)
    || DEVELOPER_FEATURE_IDS.includes(key.replace(/^nav\./, ''))
    || DEVELOPER_FEATURE_IDS.includes(`nav.${key}`);
}

export function isDeveloperFeatureAllowed(settings: unknown, id: unknown): boolean {
  if (!isDeveloperFeature(id)) return true;
  return typeof settings === 'object' && settings !== null
    && Reflect.get(settings, 'developerModeEnabled') === true;
}

/**
 * Snapshot for UIs: persisted flags + session policy + copy for cautions.
 * Session fields always start at safe defaults when `session` is omitted.
 */
export function buildDeveloperSettingsView(
  persisted: Pick<DeveloperSettings, 'developerModeEnabled'>
    & Partial<Pick<DeveloperSettings, 'updatedAt'>>,
  session: SessionAuthPolicy = createSessionAuthPolicy(),
) {
  const scope = session.sudoCacheScope === 'app-wide' ? 'app-wide' : 'per-tab';
  let presetId = session.sudoCachePresetId || DEFAULT_SUDO_CACHE_PRESET_ID;
  const preset = getSudoCachePreset(presetId);
  if (scope === 'app-wide' && !preset.appWideAllowed) {
    presetId = DEFAULT_SUDO_CACHE_PRESET_ID;
  }
  return {
    developerModeEnabled: persisted?.developerModeEnabled === true,
    updatedAt: persisted?.updatedAt ?? null,
    sudoCachePresetId: getSudoCachePreset(presetId).id,
    sudoCacheScope: scope,
    sudoCacheMs: getSudoCachePreset(presetId).ms,
    presets: listSudoCachePresets({ appWide: scope === 'app-wide' }),
    caution: DEVELOPER_CAUTION,
    appWideCaution: APP_WIDE_CAUTION,
    featureIds: DEVELOPER_FEATURE_IDS,
  };
}

export default {
  DEVELOPER_SETTINGS_FILE,
  DEVELOPER_FEATURE_IDS,
  DEVELOPER_CAUTION,
  SUDO_CACHE_PRESETS,
  DEFAULT_SUDO_CACHE_PRESET_ID,
  DEFAULT_SUDO_CACHE_SCOPE,
  APP_WIDE_CAUTION,
  createSessionAuthPolicy,
  getSudoCachePreset,
  listSudoCachePresets,
  authStepsToRaiseCache,
  loadDeveloperSettings,
  saveDeveloperSettings,
  isDeveloperFeature,
  isDeveloperFeatureAllowed,
  buildDeveloperSettingsView,
};
