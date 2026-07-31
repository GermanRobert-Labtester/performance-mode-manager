// Internal helpers for pre-change snapshots (complexity split).
import fs from 'fs/promises';
import os from 'os';
import { execFile } from '../exec.js';
import { TUNABLE_SETTINGS } from '../tuning/tunable-settings.js';
import type { TunableController, TunableMonitor } from '../tuning/tunable-settings.js';
import type { PerformanceProfile } from '../tuning/core-profiles.js';
import type { PersistedCgroupLimit } from '../tuning/cgroup-limits-service.js';
import { isJsonObject } from '../safe-json.js';

export interface SnapshotTuning extends TunableController {
  getCurrentProfileKey?(): string | null;
  applyProfile(profile: PerformanceProfile, profileKey: string): unknown | Promise<unknown>;
}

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

export function isNullableNumber(value: unknown): value is number | null {
  return typeof value === 'number' || value === null;
}

export function isPersistedCgroupLimit(value: unknown): value is PersistedCgroupLimit {
  if (!isJsonObject(value)) return false;
  const hasIds = typeof value.pid === 'number' && typeof value.updatedAt === 'number';
  return hasIds && isNullableNumber(value.cpuCores) && isNullableNumber(value.memoryMb);
}

export async function readSysctl(key: string): Promise<string | null> {
  try {
    const raw = await fs.readFile(`/proc/sys/${key.replace(/\./g, '/')}`, 'utf8');
    return raw.trim();
  } catch {
    return null;
  }
}

export async function readGovernors(): Promise<Record<string, string>> {
  const governors: Record<string, string> = {};
  try {
    const cpus = await fs.readdir('/sys/devices/system/cpu');
    for (const cpu of cpus.filter(c => /^cpu\d+$/.test(c))) {
      try {
        const raw = await fs.readFile(`/sys/devices/system/cpu/${cpu}/cpufreq/scaling_governor`, 'utf8');
        governors[cpu] = raw.trim();
      } catch {
        // cpufreq unavailable
      }
    }
  } catch {
    // no cpu sysfs
  }
  return governors;
}

export async function listTrackedServices(): Promise<string[]> {
  try {
    const { stdout } = await execFile('systemctl', [
      'list-units', '--type=service', '--state=active', '--no-pager', '--plain', '--no-legend',
    ], { timeout: 8000 });
    return stdout.split('\n').map(l => l.trim().split(/\s+/)[0]).filter(Boolean);
  } catch {
    return [];
  }
}

export async function readKernelState(): Promise<PreChangeKernelState> {
  return {
    release: os.release(),
    cmdline: await fs.readFile('/proc/cmdline', 'utf8').catch(() => ''),
    uname: `${os.type()} ${os.release()} ${os.arch()}`,
  };
}

export async function readTunables(monitor: TunableMonitor): Promise<Record<string, unknown>> {
  const tunables: Record<string, unknown> = {};
  for (const entry of TUNABLE_SETTINGS) {
    if (!entry?.readCurrent || typeof entry.id !== 'string') continue;
    try {
      tunables[entry.id] = await entry.readCurrent(monitor);
    } catch {
      tunables[entry.id] = null;
    }
  }
  return tunables;
}

export function hasSnapshotMeta(value: Record<string, unknown>): boolean {
  const hasIds = typeof value.id === 'string' && typeof value.label === 'string';
  const hasTime = typeof value.capturedAt === 'number';
  const profileOk = typeof value.profileKey === 'string' || value.profileKey === null;
  return hasIds && hasTime && profileOk;
}

export function hasSnapshotMaps(value: Record<string, unknown>): boolean {
  return isJsonObject(value.governors)
    && isJsonObject(value.sysctls)
    && isJsonObject(value.tunables);
}

export function hasSnapshotCollections(value: Record<string, unknown>): boolean {
  const servicesOk = Array.isArray(value.services)
    && value.services.every(service => typeof service === 'string');
  const cgroupsOk = Array.isArray(value.cgroups)
    && value.cgroups.every(isPersistedCgroupLimit);
  return servicesOk && cgroupsOk;
}

export function hasSnapshotKernel(value: Record<string, unknown>): boolean {
  if (!isJsonObject(value.kernel)) return false;
  const k = value.kernel;
  return typeof k.release === 'string'
    && typeof k.cmdline === 'string'
    && typeof k.uname === 'string';
}

export {
  restoreSysctl,
  restoreTunables,
  restoreSysctls,
  restoreProfile,
} from './pre-change-snapshot-helpers-part2.js';
