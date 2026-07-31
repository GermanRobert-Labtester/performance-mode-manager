// Config snapshot free functions (complexity split).
// Timestamped configuration snapshots and rollback.
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { TUNABLE_SETTINGS } from './tunable-settings.js';
import type { TunableController, TunableMonitor } from './tunable-settings.js';
import { loadPersistedLimits, parsePersistedCgroupLimits } from './cgroup-limits-service.js';
import type { PersistedCgroupLimit } from './cgroup-limits-service.js';
import { warn as logWarn } from '../log.js';
import { isJsonObject, safeJsonParseObject } from '../safe-json.js';
import { sanitizeErrorMessage } from '../safe-error.js';
import { unlinkBestEffort } from '../fs-best-effort.js';

export const SNAPSHOT_DIR = path.join(os.homedir(), '.config', 'performance-mode-manager', 'config-snapshots');
export const MAX_SNAPSHOTS = 30;

export interface IoSchedulerSnapshot { readonly device: string; readonly scheduler: string | null }

export interface ConfigSnapshot {
  readonly id: string;
  readonly label: string;
  readonly capturedAt: number;
  readonly profileKey: string | null;
  readonly tunables: Readonly<Record<string, unknown>>;
  readonly ioSchedulers: readonly IoSchedulerSnapshot[];
  readonly cgroupLimits: readonly PersistedCgroupLimit[];
}

export interface SnapshotTuning extends TunableController {
  getCurrentProfileKey?(): string | null;
  setDeviceIoScheduler(device: string, scheduler: string): unknown | Promise<unknown>;
}

export async function readDeviceScheduler(name: string): Promise<IoSchedulerSnapshot | null> {
  if (/^(loop|ram|zram|dm-)/.test(name)) return null;
  try {
    const raw = await fs.readFile(`/sys/block/${name}/queue/scheduler`, 'utf8');
    const active = (/\[([^\]]+)\]/.exec(raw) ?? [])[1] ?? null;
    return { device: name, scheduler: active };
  } catch {
    return null;
  }
}

export async function readIoSchedulers(_monitor: TunableMonitor): Promise<IoSchedulerSnapshot[]> {
  try {
    const names = await fs.readdir('/sys/block');
    const devices: IoSchedulerSnapshot[] = [];
    for (const name of names) {
      const row = await readDeviceScheduler(name);
      if (row) devices.push(row);
    }
    return devices;
  } catch (error) {
    logWarn('snapshot io scheduler read failed:', sanitizeErrorMessage(error));
    return [];
  }
}

export async function rollbackTunables(
  tuning: SnapshotTuning,
  snapshot: ConfigSnapshot,
): Promise<string[]> {
  const warnings: string[] = [];
  for (const entry of TUNABLE_SETTINGS) {
    const value = snapshot.tunables?.[entry.id];
    if (value == null || !entry.apply) continue;
    try {
      const result = await entry.apply(tuning, value, snapshot.tunables);
      if (isJsonObject(result) && result.success === false) {
        warnings.push(`${entry.id}: ${String(result.error ?? 'failed')}`);
      }
    } catch (error) {
      warnings.push(`${entry.id}: ${sanitizeErrorMessage(error)}`);
    }
  }
  return warnings;
}

export async function rollbackIoSchedulers(
  tuning: SnapshotTuning,
  snapshot: ConfigSnapshot,
): Promise<string[]> {
  const warnings: string[] = [];
  for (const row of snapshot.ioSchedulers ?? []) {
    if (!row?.device || !row?.scheduler) continue;
    const result = await tuning.setDeviceIoScheduler(row.device, row.scheduler);
    if (isJsonObject(result) && result.success === false) {
      warnings.push(`io:${row.device}: ${String(result.error ?? 'failed')}`);
    }
  }
  return warnings;
}

