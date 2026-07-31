// CPU/memory sysfs mutation helpers (split for complexity).
import fs from 'fs/promises';
import path from 'path';
import {
  recommendGovernor,
  recommendEpp,
  detectFrequencyThrottle,
  buildThermalHeadroom,
} from '../monitoring/cpu-thermal-intelligence.js';
import { isSafeIntegerInRange, sanitizeErrorMessage } from '../safe-path.js';
import type { TuningSysfsHost, PrivilegedResult } from './tuning-sysfs-types.js';

const EPP_VALUES = new Set(['power', 'balance_power', 'balance_performance', 'performance', 'default']);

function validInteger(value: unknown, min: number, max: number): value is number {
  return isSafeIntegerInRange(value, min, max);
}

function errorMessage(error: unknown): string {
  return sanitizeErrorMessage(error);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function errorCode(error: unknown): string | number | undefined {
  if (!isRecord(error)) return undefined;
  const code = error.code;
  return typeof code === 'string' || typeof code === 'number' ? code : undefined;
}

async function existingChildren(base: string, pattern: RegExp): Promise<string[]> {
  try {
    return (await fs.readdir(base)).filter(name => pattern.test(name));
  } catch {
    return [];
  }
}

export async function setVmDirtyRatios(host: TuningSysfsHost, dirtyRatio: unknown, backgroundRatio: unknown): Promise<Record<string, unknown>> {
  if (!validInteger(dirtyRatio, 1, 100)
    || !validInteger(backgroundRatio, 0, Number(dirtyRatio))) {
    return { success: false, error: 'Invalid VM dirty ratios' };
  }
  const dirty = dirtyRatio;
  const background = backgroundRatio;
  try {
    await host.runPrivilegedFile('sysctl', [
      '-w', `vm.dirty_ratio=${dirty}`,
      `vm.dirty_background_ratio=${background}`,
    ]);
    return { success: true };
  } catch (error) {
    return { success: false, error: errorMessage(error) };
  }
}

export async function setSwappiness(host: TuningSysfsHost, value: unknown): Promise<Record<string, unknown>> {
  if (!validInteger(value, 0, 200)) return { success: false, error: 'Swappiness must be 0-200' };
  try {
    await host.runPrivilegedFile('sysctl', ['-w', `vm.swappiness=${value}`]);
    return { success: true };
  } catch (error) {
    return { success: false, error: errorMessage(error) };
  }
}

export async function setPageCluster(host: TuningSysfsHost, value: unknown): Promise<Record<string, unknown>> {
  if (!validInteger(value, 0, 3)) return { success: false, error: 'page-cluster must be 0-3' };
  try {
    await host.runPrivilegedFile('sysctl', ['-w', `vm.page-cluster=${value}`]);
    return { success: true };
  } catch (error) {
    return { success: false, error: errorMessage(error) };
  }
}

export async function applyZramVmTuning(host: TuningSysfsHost): Promise<Record<string, unknown>> {
  const results = await Promise.all([
    host.setSwappiness(180),
    host.setPageCluster(0),
  ]);
  const failed = results.filter(result => !result?.success);
  if (failed.length) {
    return { success: false, error: failed.map(result => result.error).filter(Boolean).join('; ') };
  }
  return { success: true };
}

export async function disableZswap(host: TuningSysfsHost): Promise<Record<string, unknown>> {
  try {
    await host.writePrivilegedFile('/sys/module/zswap/parameters/enabled', 'N');
    return { success: true };
  } catch (error) {
    return { success: false, error: errorMessage(error) };
  }
}

