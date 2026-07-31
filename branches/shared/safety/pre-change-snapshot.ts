// Full pre-change snapshots: governors, sysctls, services, cgroups, kernel state.

import crypto from 'crypto';
import fs from 'fs/promises';
import os from 'os';
import { execFile } from '../exec.js';
import { assertSafeSystemPath } from '../safe-path.js';
import { TUNABLE_SETTINGS } from '../tuning/tunable-settings.js';
import { loadPersistedLimits } from '../tuning/cgroup-limits-service.js';
import defaultMonitor from '../monitoring/monitor-service.js';
import defaultTuning from '../tuning/tuning-service.js';
import type { TunableController, TunableMonitor } from '../tuning/tunable-settings.js';
import { PROFILES, type PerformanceProfile } from '../tuning/core-profiles.js';
import type { PersistedCgroupLimit } from '../tuning/cgroup-limits-service.js';
import { writePrivilegedFile, type PrivilegedCommandRunner } from '../tuning/privileged-file-write.js';
import { sensitiveAuth } from '../tuning/sensitive-auth.js';
import { isJsonObject } from '../safe-json.js';
import { errMessage, isExplicitSuccess } from '../outcome.js';
import {
  isPersistedCgroupLimit,
  readSysctl,
  readGovernors,
  listTrackedServices,
  readKernelState,
  readTunables,
  hasSnapshotMeta,
  hasSnapshotMaps,
  hasSnapshotCollections,
  hasSnapshotKernel,
  restoreTunables,
  restoreSysctls,
  restoreProfile,
} from './pre-change-snapshot-helpers.js';

const SYSCTL_SAMPLE = [
  'vm.swappiness', 'vm.vfs_cache_pressure', 'kernel.sched_migration_cost_ns',
  'net.core.rmem_max', 'net.ipv4.tcp_congestion_control',
  'kernel.watchdog_thresh', 'kernel.softlockup_panic',
] as const;

export interface PreChangeKernelState {
  readonly release: string;
  readonly cmdline: string;
  readonly uname: string;
}

export interface PreChangeSnapshot {
  readonly id: string;
  readonly label: string;
  readonly capturedAt: number;
  readonly profileKey: string | null;
  readonly governors: Record<string, string>;
  readonly sysctls: Record<string, string | null>;
  readonly tunables: Record<string, unknown>;
  readonly services: string[];
  readonly cgroups: readonly PersistedCgroupLimit[];
  readonly kernel: PreChangeKernelState;
}

export interface RestoreResult {
  readonly success: boolean;
  readonly restored: Array<Record<string, unknown>>;
  readonly warnings?: string[];
  readonly error?: string;
  readonly snapshotId?: string;
}

interface SnapshotCaptureOptions {
  readonly label?: string;
  readonly monitor?: TunableMonitor;
  readonly tuning?: SnapshotTuning;
}

interface SnapshotRestoreOptions {
  readonly tuning?: SnapshotTuning;
  readonly monitor?: TunableMonitor;
  /** Privileged runner for sysctl restore (same path as apply-side writes). */
  readonly authSession?: PrivilegedCommandRunner | null;
}

interface SnapshotTuning extends TunableController {
  getCurrentProfileKey?(): string | null;
  applyProfile(profile: PerformanceProfile, profileKey: string): unknown | Promise<unknown>;
}

export function isPreChangeSnapshot(value: unknown): value is PreChangeSnapshot {
  if (!isJsonObject(value)) return false;
  if (!hasSnapshotMeta(value) || !hasSnapshotMaps(value)) return false;
  if (!hasSnapshotCollections(value) || !hasSnapshotKernel(value)) return false;
  const governorsOk = Object.values(value.governors as Record<string, unknown>)
    .every(item => typeof item === 'string');
  const sysctlsOk = Object.values(value.sysctls as Record<string, unknown>)
    .every(item => typeof item === 'string' || item === null);
  return governorsOk && sysctlsOk;
}

/**
 * Capture a comprehensive known-good snapshot.
 */
export async function capturePreChangeSnapshot({
  label = 'pre-change',
  monitor = defaultMonitor,
  tuning = defaultTuning,
}: SnapshotCaptureOptions = {}): Promise<PreChangeSnapshot> {
  const sysctls: Record<string, string | null> = {};
  for (const key of SYSCTL_SAMPLE) {
    sysctls[key] = await readSysctl(key);
  }

  return {
    id: `snap-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
    label,
    capturedAt: Date.now(),
    profileKey: typeof tuning?.getCurrentProfileKey === 'function'
      ? (tuning.getCurrentProfileKey() ?? null)
      : null,
    governors: await readGovernors(),
    sysctls,
    tunables: await readTunables(monitor),
    services: await listTrackedServices(),
    cgroups: loadPersistedLimits(),
    kernel: await readKernelState(),
  };
}

export async function restorePreChangeSnapshot(
  snapshot: PreChangeSnapshot | null | undefined,
  {
    tuning = defaultTuning,
    monitor = defaultMonitor,
    // H-01: default to the shared session so production callers cannot
    // silently fall back to unprivileged /proc/sys writes.
    authSession = sensitiveAuth,
  }: SnapshotRestoreOptions = {},
): Promise<RestoreResult> {
  if (!snapshot) return { success: false, error: 'No snapshot', restored: [] };
  const restored: Array<Record<string, unknown>> = [];
  const warnings: string[] = [];

  await restoreTunables(snapshot, tuning, restored, warnings);
  await restoreSysctls(snapshot, authSession, restored, warnings);
  await restoreProfile(snapshot, tuning, restored, warnings);

  void monitor;
  return {
    success: warnings.length === 0,
    restored,
    warnings,
    snapshotId: snapshot.id,
  };
}

export default { capturePreChangeSnapshot, restorePreChangeSnapshot };
