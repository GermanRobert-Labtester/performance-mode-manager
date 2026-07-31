import type { PrivilegedResult, TuningSysfsHost } from './tuning-sysfs-types.js';
// Sysfs/tunable method bodies attached onto TuningService.
import * as sysfs from './tuning-sysfs-ops.js';

export const tuningSysfsMethods = {
  async clearSystemCaches(this: TuningSysfsHost): Promise<PrivilegedResult> {
    return sysfs.clearSystemCaches(this);
  },

  async clearUserCaches(this: TuningSysfsHost): Promise<Record<string, unknown>> {
    return sysfs.clearUserCaches(this);
  },

  async setVmDirtyRatios(this: TuningSysfsHost, dirtyRatio: unknown, backgroundRatio: unknown): Promise<Record<string, unknown>> {
    return sysfs.setVmDirtyRatios(this, dirtyRatio, backgroundRatio);
  },

  async setCpuFreqMax(this: TuningSysfsHost, mode: unknown): Promise<Record<string, unknown>> {
    return sysfs.setCpuFreqMax(this, mode);
  },

  async disableCStates(this: TuningSysfsHost): Promise<Record<string, unknown>> {
    return sysfs.disableCStates(this);
  },

  async disableEnergyPerformancePreference(this: TuningSysfsHost): Promise<Record<string, unknown>> {
    return sysfs.disableEnergyPerformancePreference(this);
  },

  async disableNicPowerSave(this: TuningSysfsHost): Promise<Record<string, unknown>> {
    return sysfs.disableNicPowerSave(this);
  },

  async setIoSchedulerPerformance(this: TuningSysfsHost): Promise<Record<string, unknown>> {
    return sysfs.setIoSchedulerPerformance(this);
  },

  async setTurboBoost(this: TuningSysfsHost, enabled: boolean): Promise<Record<string, unknown>> {
    return sysfs.setTurboBoost(this, enabled);
  },

  async setCPUGovernor(this: TuningSysfsHost, governor: unknown): Promise<Record<string, unknown>> {
    return sysfs.setCPUGovernor(this, governor);
  },

  async setSwappiness(this: TuningSysfsHost, value: unknown): Promise<Record<string, unknown>> {
    return sysfs.setSwappiness(this, value);
  },

  async setPageCluster(this: TuningSysfsHost, value: unknown): Promise<Record<string, unknown>> {
    return sysfs.setPageCluster(this, value);
  },

  async applyZramVmTuning(this: TuningSysfsHost): Promise<Record<string, unknown>> {
    return sysfs.applyZramVmTuning(this);
  },

  async disableZswap(this: TuningSysfsHost): Promise<Record<string, unknown>> {
    return sysfs.disableZswap(this);
  },

  async setEnergyPerformancePreference(this: TuningSysfsHost, value: unknown): Promise<Record<string, unknown>> {
    return sysfs.setEnergyPerformancePreference(this, value);
  },

  async setCpuFreqMin(this: TuningSysfsHost, mhz: unknown): Promise<Record<string, unknown>> {
    return sysfs.setCpuFreqMin(this, mhz);
  },

  async applyContextGovernor(this: TuningSysfsHost): Promise<Record<string, unknown>> {
    return sysfs.applyContextGovernor(this);
  },

  async applyNetworkSysctl(this: TuningSysfsHost, entries: unknown): Promise<Record<string, unknown>> {
    return sysfs.applyNetworkSysctl(this, entries);
  },

  async setDeviceIoScheduler(this: TuningSysfsHost, device: unknown, scheduler: unknown): Promise<Record<string, unknown>> {
    return sysfs.setDeviceIoScheduler(this, device, scheduler);
  },

  async maskBootService(this: TuningSysfsHost, name: unknown): Promise<Record<string, unknown>> {
    return sysfs.maskBootService(this, name);
  },

  async enableSystemdTimer(this: TuningSysfsHost, name: unknown): Promise<Record<string, unknown>> {
    return sysfs.enableSystemdTimer(this, name);
  },
};
