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

export async function setCPUGovernor(host: TuningSysfsHost, governor: unknown): Promise<Record<string, unknown>> {
  if (typeof governor !== 'string' || !/^[a-z0-9_-]{1,32}$/i.test(governor)) {
    return { success: false, error: 'Invalid CPU governor' };
  }
  const bases = await host.cpuFrequencyTargets();
  const targets = [];
  for (const base of bases) {
    const target = `${base}/scaling_governor`;
    try {
      const available = (await fs.readFile(`${base}/scaling_available_governors`, 'utf8'))
        .trim().split(/\s+/);
      if (!available.includes(governor)) {
        return { success: false, error: `Governor ${governor} is not available` };
      }
      targets.push(target);
    } catch {
      try {
        await fs.access(target);
        targets.push(target);
      } catch {
        // No governor control on this CPU.
      }
    }
  }
  return host.writeDiscoveredTargets(targets, governor, 'CPU governor controls are unavailable');
}

export async function setEnergyPerformancePreference(host: TuningSysfsHost, value: unknown): Promise<Record<string, unknown>> {
  if (typeof value !== 'string' || !EPP_VALUES.has(value)) {
    return { success: false, error: 'Invalid energy performance preference' };
  }
  const targets = (await host.cpuFrequencyTargets())
    .map(base => `${base}/energy_performance_preference`);
  const existing = [];
  for (const target of targets) {
    try {
      const available = (await fs.readFile(`${path.dirname(target)}/energy_performance_preference_available`, 'utf8'))
        .trim().split(/\s+/);
      if (!available.includes(value)) {
        return { success: false, error: `EPP ${value} is unavailable on this CPU` };
      }
      await fs.access(target);
      existing.push(target);
    } catch {
      // EPP unsupported on this CPU.
    }
  }
  return host.writeDiscoveredTargets(existing, value, 'CPU energy preference controls are unavailable');
}

export async function setCpuFreqMin(host: TuningSysfsHost, mhz: unknown): Promise<Record<string, unknown>> {
  if (!(typeof mhz === 'string' && /^(?:[2-9]\d\d|[1-9]\d{3,4})MHz$/.test(mhz))) {
    return { success: false, error: `Invalid minimum CPU frequency: ${mhz}` };
  }
  const requestedKhz = Number.parseInt(mhz, 10) * 1000;
  const targets = await host.cpuFrequencyTargets();
  if (targets.length === 0) return { success: false, error: 'CPU frequency controls are unavailable' };
  const warnings = [];
  for (const base of targets) {
    try {
      const hardwareMin = Number.parseInt(await fs.readFile(`${base}/cpuinfo_min_freq`, 'utf8'), 10);
      const hardwareMax = Number.parseInt(await fs.readFile(`${base}/cpuinfo_max_freq`, 'utf8'), 10);
      const value = Math.max(hardwareMin, Math.min(requestedKhz, hardwareMax));
      await host.writePrivilegedFile(`${base}/scaling_min_freq`, value);
    } catch (error) {
      warnings.push(`${path.basename(path.dirname(base))}: ${errorMessage(error)}`);
    }
  }
  return { success: warnings.length === 0, warnings, error: warnings.join('; ') };
}

export async function applyContextGovernor(host: TuningSysfsHost): Promise<Record<string, unknown>> {
  const [stats, cpu, battery] = await Promise.all([
    host.monitor.getSystemStats(),
    host.monitor.readCpuDetails(),
    host.monitor.readBattery(),
  ]);
  const onAc = !battery || battery.status !== 'Discharging';
  const profileKey = host.getCurrentProfileKey() || 'balanced';
  const tempC = Number(stats?.temp) || null;
  const throttle = detectFrequencyThrottle({
    curFreqKhz: (cpu?.curFreqMhz ?? 0) * 1000,
    maxFreqKhz: (cpu?.maxFreqMhz ?? 0) * 1000,
    cpuPercent: Number(stats?.cpu) || 0,
    tempC,
  });
  const headroom = buildThermalHeadroom({ tempC, tripC: 95 });
  const rec = recommendGovernor({
    onAc,
    profileKey,
    tempC,
    headroomC: headroom.headroomC,
    throttling: throttle.throttling,
  });
  const eppRec = recommendEpp({ onAc, profileKey, throttling: throttle.throttling });
  const results = [await host.setCPUGovernor(rec.governor)];
  if (rec.freqCapMhz) {
    results.push(await host.setCpuFreqMax(`${rec.freqCapMhz}MHz`));
  }
  if (eppRec?.value && cpu?.eppAvailable?.includes?.(eppRec.value)) {
    results.push(await host.setEnergyPerformancePreference(eppRec.value));
  }
  if (eppRec?.minFreqBoost) {
    results.push(await host.setCpuFreqMin('1800MHz'));
  }
  const failed = results.filter(result => !result?.success);
  if (failed.length) {
    return {
      success: false,
      error: failed.map(result => result.error).filter(Boolean).join('; '),
      recommendation: rec,
    };
  }
  return { success: true, recommendation: rec, epp: eppRec };
}

