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

export async function setCpuFreqMax(host: TuningSysfsHost, mode: unknown): Promise<Record<string, unknown>> {
  if (mode !== 'max'
    && !(typeof mode === 'string' && /^(?:[2-9]\d\d|[1-9]\d{3,4})MHz$/.test(mode))) {
    return { success: false, error: `Invalid maximum CPU frequency: ${mode}` };
  }
  const targets = await host.cpuFrequencyTargets();
  if (targets.length === 0) return { success: false, error: 'CPU frequency controls are unavailable' };

  const requestedKhz = mode === 'max' ? null : Number.parseInt(mode, 10) * 1000;
  const warnings = [];
  for (const base of targets) {
    try {
      const hardwareMax = Number.parseInt(await fs.readFile(`${base}/cpuinfo_max_freq`, 'utf8'), 10);
      const value = requestedKhz === null ? hardwareMax : Math.min(requestedKhz, hardwareMax);
      if (!Number.isFinite(value) || value <= 0) throw new Error('invalid hardware maximum');
      await host.writePrivilegedFile(`${base}/scaling_max_freq`, value);
    } catch (error) {
      warnings.push(`${path.basename(path.dirname(base))}: ${errorMessage(error)}`);
    }
  }
  return { success: warnings.length === 0, warnings, error: warnings.join('; ') };
}

export async function disableCStates(host: TuningSysfsHost): Promise<Record<string, unknown>> {
  const targets: string[] = [];
  const cpus = await existingChildren('/sys/devices/system/cpu', /^cpu\d+$/);
  for (const cpu of cpus) {
    const idleBase = `/sys/devices/system/cpu/${cpu}/cpuidle`;
    for (const state of await existingChildren(idleBase, /^state\d+$/)) {
      const target = `${idleBase}/${state}/disable`;
      try {
        await fs.access(target);
        targets.push(target);
      } catch {
        // Not writable/exposed on this CPU.
      }
    }
  }
  return host.writeDiscoveredTargets(targets, 1, 'CPU C-state controls are unavailable');
}

export async function disableEnergyPerformancePreference(host: TuningSysfsHost): Promise<Record<string, unknown>> {
  const targets = (await host.cpuFrequencyTargets())
    .map(base => `${base}/energy_performance_preference`);
  const existing = [];
  for (const target of targets) {
    try {
      await fs.access(target);
      existing.push(target);
    } catch {
      // EPP unsupported by this driver.
    }
  }
  return host.writeDiscoveredTargets(existing, 'performance', 'CPU energy preference controls are unavailable');
}

export async function setTurboBoost(host: TuningSysfsHost, enabled: boolean): Promise<Record<string, unknown>> {
  if (typeof enabled !== 'boolean') return { success: false, error: 'Turbo value must be boolean' };
  const candidates: Array<[string, number]> = [
    ['/sys/devices/system/cpu/intel_pstate/no_turbo', enabled ? 0 : 1],
    ['/sys/devices/system/cpu/cpufreq/boost', enabled ? 1 : 0],
  ];
  for (const [target, value] of candidates) {
    try {
      await fs.access(target);
      await host.writePrivilegedFile(target, value);
      return { success: true };
    } catch (error: unknown) {
      if (errorCode(error) !== 'ENOENT') {
        return { success: false, error: errorMessage(error) };
      }
    }
  }
  return { success: false, error: 'Turbo Boost controls are unavailable' };
}

