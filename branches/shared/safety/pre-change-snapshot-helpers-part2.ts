// Pre-change snapshot restore helpers (part 2).
import fs from 'fs/promises';
import { assertSafeSystemPath } from '../safe-path.js';
import { TUNABLE_SETTINGS } from '../tuning/tunable-settings.js';
import { PROFILES } from '../tuning/core-profiles.js';
import { writePrivilegedFile, type PrivilegedCommandRunner } from '../tuning/privileged-file-write.js';
import { isJsonObject } from '../safe-json.js';
import { errMessage, isExplicitSuccess } from '../outcome.js';
import type { PreChangeSnapshot, SnapshotTuning } from './pre-change-snapshot-helpers.js';

export async function restoreSysctl(
  key: string,
  value: string,
  authSession: PrivilegedCommandRunner | null | undefined,
): Promise<void> {
  if (!/^[a-zA-Z0-9_./-]+$/.test(key) || key.includes('..')) {
    throw new Error(`Invalid sysctl key: ${key}`);
  }
  const dest = assertSafeSystemPath(`/proc/sys/${key.replace(/\./g, '/')}`, { forWrite: true });
  if (authSession) {
    const viaSysctl = await authSession.runPrivileged('sysctl', ['-w', `${key}=${value}`]);
    if (isExplicitSuccess(viaSysctl)) return;
    const viaFile = await writePrivilegedFile(authSession, dest, `${value}\n`);
    if (viaFile.success === true) return;
    throw new Error(viaFile.stderr || 'Privileged sysctl restore failed');
  }
  await fs.writeFile(dest, `${value}\n`);
}

export async function restoreTunables(
  snapshot: PreChangeSnapshot,
  tuning: SnapshotTuning,
  restored: Array<Record<string, unknown>>,
  warnings: string[],
): Promise<void> {
  for (const entry of TUNABLE_SETTINGS) {
    const value = snapshot.tunables?.[entry.id];
    if (value == null || !entry.apply) continue;
    try {
      const result = await entry.apply(tuning, value, snapshot.tunables);
      if (isJsonObject(result) && result.success === false) {
        warnings.push(`${entry.id}: ${typeof result.error === 'string' ? result.error : 'restore failed'}`);
      } else {
        restored.push({ kind: 'tunable', id: entry.id, value });
      }
    } catch (error: unknown) {
      warnings.push(`${entry.id}: ${errMessage(error)}`);
    }
  }
}

export async function restoreSysctls(
  snapshot: PreChangeSnapshot,
  authSession: PrivilegedCommandRunner | null | undefined,
  restored: Array<Record<string, unknown>>,
  warnings: string[],
): Promise<void> {
  for (const [key, value] of Object.entries(snapshot.sysctls ?? {})) {
    if (value == null) continue;
    try {
      await restoreSysctl(key, value, authSession);
      restored.push({ kind: 'sysctl', key, value });
    } catch (error: unknown) {
      warnings.push(`${key}: ${errMessage(error)}`);
    }
  }
}

export async function restoreProfile(
  snapshot: PreChangeSnapshot,
  tuning: SnapshotTuning,
  restored: Array<Record<string, unknown>>,
  warnings: string[],
): Promise<void> {
  if (!snapshot.profileKey) return;
  try {
    const profile = PROFILES[snapshot.profileKey];
    if (!profile) return;
    const result = await tuning.applyProfile(profile, snapshot.profileKey);
    if (isJsonObject(result) && result.success === false) {
      warnings.push(`profile: ${typeof result.error === 'string' ? result.error : 'restore failed'}`);
    } else {
      restored.push({ kind: 'profile', profileKey: snapshot.profileKey });
    }
  } catch (error: unknown) {
    warnings.push(`profile: ${errMessage(error)}`);
  }
}
