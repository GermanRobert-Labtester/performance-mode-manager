// Profile validation helpers.
// Profile validation and apply helpers for TuningService.
import {
  normalizeKillableProcessName,
} from './process-policy.js';
import { TUNABLE_SETTINGS, type TunableController } from './tunable-settings.js';
import { PROFILES, SAFE_SERVICES } from './core-profiles.js';
import type { PrivilegedResult } from './tuning-service-priv.js';

const ALLOWED_PROFILE_KEYS = new Set(Object.keys(PROFILES));
const TUNABLE_SETTINGS_BY_ID = new Map(TUNABLE_SETTINGS.map(setting => [setting.id, setting]));
const COMPANION_SETTING_KEYS = new Set(['vmDirtyBackgroundRatio']);

export type ProfileValidationResult = { readonly valid: true }
  | { readonly valid: false; readonly error: string };

export interface ProfileApplyResult {
  success: boolean;
  error?: string;
  warnings: string[];
}

export interface ValidatedProfile {
  readonly services: string[];
  readonly processes: string[];
  readonly settings: Readonly<Record<string, unknown>>;
}

export interface TuningProfileHost extends TunableController {
  currentProfileKey: string | null;
  profileManagedServices: Map<string, boolean>;
  validateServiceName(name: unknown): name is string;
  startService(name: unknown): Promise<PrivilegedResult>;
  stopService(name: unknown): Promise<PrivilegedResult>;
  isServiceActive(name: unknown): Promise<boolean | null>;
  killProcessesByPattern(pattern: unknown): Promise<Record<string, unknown>>;
  transitionProfileServices(desiredServices: unknown): Promise<string[]>;
  validateProfile(profile: unknown, profileKey?: string | null): ProfileValidationResult;
  saveProfileState(): Promise<void>;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item): item is string => typeof item === 'string');
}

export function readProfile(value: unknown): ValidatedProfile | null {
  if (!isRecord(value) || !isRecord(value.settings)) return null;
  if (!isStringArray(value.services) || !isStringArray(value.processes)) return null;
  return {
    services: value.services,
    processes: value.processes,
    settings: value.settings,
  };
}


export function validateProfileShape(
  service: TuningProfileHost,
  profile: unknown,
  profileKey: string | null,
): ProfileValidationResult {
  const p = readProfile(profile);
  if (!p) return { valid: false, error: 'Profile must be an object' };
  if (profileKey !== null && !ALLOWED_PROFILE_KEYS.has(profileKey)) {
    return { valid: false, error: `Unknown profile key: ${profileKey}` };
  }
  for (const serviceName of p.services) {
    if (!service.validateServiceName(serviceName)) {
      return { valid: false, error: `Service is not allowed: ${serviceName}` };
    }
  }
  for (const processName of p.processes) {
    if (!normalizeKillableProcessName(processName)) {
      return { valid: false, error: `Process target is not allowed: ${processName}` };
    }
  }
  const settingsErr = validateProfileSettings(p.settings);
  return settingsErr ?? { valid: true };
}

export function validateProfileSettings(settings: Readonly<Record<string, unknown>>): ProfileValidationResult | null {
  if (Object.hasOwn(settings, 'vmDirtyBackgroundRatio') && !Object.hasOwn(settings, 'vmDirtyRatio')) {
    return { valid: false, error: 'vmDirtyBackgroundRatio requires vmDirtyRatio' };
  }
  for (const [key, value] of Object.entries(settings)) {
    if (COMPANION_SETTING_KEYS.has(key)) continue;
    const entry = TUNABLE_SETTINGS_BY_ID.get(key);
    if (!entry) return { valid: false, error: `Unknown profile setting: ${key}` };
    if (entry.validate && !entry.validate(value, settings)) {
      return { valid: false, error: `Invalid value for ${key}: ${JSON.stringify(value)}` };
    }
  }
  return null;
}

