// Profile apply/transition helpers.
import {
  normalizeKillableProcessName,
} from './process-policy.js';
import { TUNABLE_SETTINGS } from './tunable-settings.js';
import { PROFILES, SAFE_SERVICES } from './core-profiles.js';
import type { PrivilegedResult } from './tuning-service-priv.js';
import {
  readProfile,
  type ProfileValidationResult,
  type ProfileApplyResult,
  type ValidatedProfile,
  type TuningProfileHost,
  isRecord,
  errorMessage,
} from './tuning-service-profile-validate.js';

const ALLOWED_PROFILE_KEYS = new Set(Object.keys(PROFILES));
const TUNABLE_SETTINGS_BY_ID = new Map(TUNABLE_SETTINGS.map(setting => [setting.id, setting]));
const COMPANION_SETTING_KEYS = new Set(['vmDirtyBackgroundRatio']);

export async function restoreUndesiredServices(
  service: TuningProfileHost,
  desired: Set<string>,
  warnings: string[],
): Promise<void> {
  for (const [name, wasActive] of [...service.profileManagedServices.entries()]) {
    if (desired.has(name)) continue;
    if (wasActive) {
      const result = await service.startService(name);
      if (!result.success) {
        warnings.push(`${name}: could not restore service: ${result.error}`);
        continue;
      }
    }
    service.profileManagedServices.delete(name);
  }
}

export async function stopDesiredServices(
  service: TuningProfileHost,
  desired: Set<string>,
  warnings: string[],
): Promise<void> {
  for (const name of desired) {
    if (service.profileManagedServices.has(name)) continue;
    const wasActive = await service.isServiceActive(name);
    if (wasActive) {
      const result = await service.stopService(name);
      if (!result.success) {
        warnings.push(`${name}: ${result.error}`);
        continue;
      }
    }
    if (wasActive === null) {
      warnings.push(`${name}: could not determine current service state`);
      continue;
    }
    service.profileManagedServices.set(name, wasActive);
  }
}

export async function transitionServices(service: TuningProfileHost, desiredServices: unknown): Promise<string[]> {
  const desiredList = Array.isArray(desiredServices)
    ? desiredServices.filter((name): name is string => typeof name === 'string')
    : [];
  const desired = new Set<string>(desiredList);
  const warnings: string[] = [];
  await restoreUndesiredServices(service, desired, warnings);
  await stopDesiredServices(service, desired, warnings);
  return warnings;
}

export async function applyProfileSettings(
  service: TuningProfileHost,
  p: ValidatedProfile,
  warnings: string[],
): Promise<void> {
  for (const processName of p.processes) {
    const result = await service.killProcessesByPattern(processName);
    if (result.success !== true) warnings.push(`${processName}: ${String(result.error ?? 'unknown failure')}`);
  }
  for (const [key, value] of Object.entries(p.settings)) {
    if (COMPANION_SETTING_KEYS.has(key)) continue;
    const entry = TUNABLE_SETTINGS_BY_ID.get(key);
    if (!entry) continue;
    const result = await entry.apply(service, value, p.settings);
    if (isRecord(result) && result.success === false) {
      warnings.push(`${key}: ${typeof result.error === 'string' ? result.error : 'unknown failure'}`);
    }
  }
}

export async function applyProfileImpl(
  service: TuningProfileHost,
  profile: unknown,
  profileKey: string | null,
): Promise<ProfileApplyResult> {
  if (profile == null) return { success: false, error: 'Profile is required', warnings: [] };
  if (profileKey !== null && !ALLOWED_PROFILE_KEYS.has(profileKey)) {
    return { success: false, error: `Unknown profile key: ${profileKey}`, warnings: [] };
  }
  const validation = service.validateProfile(profile, profileKey);
  if (validation.valid === false) return { success: false, error: validation.error, warnings: [] };
  const p = readProfile(profile);
  if (!p) return { success: false, error: 'Profile has invalid types', warnings: [] };

  const warnings: string[] = await service.transitionProfileServices(p.services);
  await applyProfileSettings(service, p, warnings);

  service.currentProfileKey = warnings.length === 0 && profileKey ? profileKey : null;
  try {
    await service.saveProfileState();
  } catch (error: unknown) {
    warnings.push(`Could not save profile state: ${errorMessage(error)}`);
    service.currentProfileKey = null;
  }
  return { success: warnings.length === 0, warnings };
}
