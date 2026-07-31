// Fix-type dispatch for resolveFix — kept separate to cap apply-fix complexity.
import tuning from './tuning/tuning-service.js';
import cgroupLimits from './tuning/cgroup-limits-service.js';
import { TUNABLE_SETTINGS, type TunableController } from './tuning/tunable-settings.js';
import { PROFILES } from './tuning/core-profiles.js';
import { sanitizeErrorMessage } from './safe-path.js';
import {
  asServiceName, asProfileKey, asBlockDevice, asIoScheduler, asMaskableService,
  asEnableTimer, asNetworkSysctlEntries, asEppValue, asPid, asCgroupLimits,
} from './ipc-validate.js';
import { applyKernelParam } from './tuning/kernel-cmdline-service.js';
import linuxWideTuning from './tuning/linux-wide-tuning-service.js';
import {
  asOomProtectionLevel, asRestoreconPath, asSelinuxBoolean, asMinFreeKbytes,
} from './ipc-validators/linuxWide.js';
import type { PrivilegedCommandRunner } from './tuning/privileged-file-write.js';
import { isJsonObject } from './safe-json.js';

export interface FixResult {
  success: boolean;
  error?: string | null;
  needsAuth?: boolean;
  warnings?: readonly string[];
  stdout?: unknown;
  stderr?: unknown;
  code?: number | null;
  path?: string;
  snapshotCaptured?: boolean;
  auditLogged?: boolean;
  verification?: unknown;
  badge?: unknown;
  rollback?: unknown;
  failure?: unknown;
  logId?: string;
}

export function normalizeFixResult(value: unknown): FixResult {
  if (!isJsonObject(value)) return { success: false, error: 'No result from fix executor' };
  return {
    ...value,
    success: value.success === true,
    ...(value.error == null
      ? (value.error === null ? { error: null } : {})
      : { error: sanitizeErrorMessage(value.error) }),
  };
}

export function applySettingFix(key: unknown, value: unknown): Promise<FixResult> {
  if (typeof key !== 'string' || key.length === 0 || key.length > 64) {
    return Promise.resolve({ success: false, error: 'Invalid setting key' });
  }
  const entry = TUNABLE_SETTINGS.find(e => e.id === key);
  if (!entry) return Promise.resolve({ success: false, error: `Unknown setting: ${key}` });
  if (entry.validate && !entry.validate(value)) {
    return Promise.resolve({ success: false, error: `Invalid value for ${key}` });
  }
  // Prototype methods are attached via Object.assign; cast for TunableController.
  return Promise.resolve(entry.apply(tuning as unknown as TunableController, value, {})).then(normalizeFixResult);
}

export function applyProfileFix(profileKey: unknown): Promise<FixResult> {
  const key = asProfileKey(profileKey);
  if (!key || key === 'custom') {
    return Promise.resolve({ success: false, error: 'Invalid profile key' });
  }
  const profile = PROFILES[key];
  if (!profile) return Promise.resolve({ success: false, error: `Unknown profile: ${key}` });
  return tuning.applyProfile(profile, key);
}

export type FixHandler = (
  params: Readonly<Record<string, unknown>>,
  authSession: PrivilegedCommandRunner | null,
) => Promise<FixResult>;

export async function requireAuth(
  authSession: PrivilegedCommandRunner | null,
  message: string,
): Promise<FixResult | null> {
  if (authSession?.runPrivileged) return null;
  return { success: false, needsAuth: true, error: message };
}

