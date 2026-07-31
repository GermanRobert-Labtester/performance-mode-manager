// Shared host interface for tuning sysfs helpers.
import type { BatterySnapshot, CpuDetails, MonitorProcess } from '../monitoring/monitor-service.js';
import type { TunableMonitor } from './tunable-settings.js';

export interface PrivilegedResult {
  success: boolean;
  stdout?: string;
  stderr?: string;
  error?: string;
  code?: number | null;
}

export interface TuningSysfsHost {
  writePrivilegedFile(filePath: string, value: string | number | boolean): Promise<PrivilegedResult>;
  runPrivilegedFile(command: string, args?: readonly (string | number)[], options?: object): Promise<PrivilegedResult>;
  cpuFrequencyTargets(): Promise<string[]>;
  writeDiscoveredTargets(targets: readonly string[], value: string | number, unavailableMessage: string): Promise<Record<string, unknown>>;
  commandAvailable(command: string): Promise<boolean>;
  getCurrentProfileKey(): string | null;
  validateBlockDevice(name: unknown): name is string;
  // Self-delegation targets used by composite helpers (applyContextGovernor / applyZramVmTuning).
  setCPUGovernor(governor: unknown): Promise<Record<string, unknown>>;
  setCpuFreqMax(mode: unknown): Promise<Record<string, unknown>>;
  setEnergyPerformancePreference(value: unknown): Promise<Record<string, unknown>>;
  setCpuFreqMin(mhz: unknown): Promise<Record<string, unknown>>;
  setSwappiness(value: unknown): Promise<Record<string, unknown>>;
  setPageCluster(value: unknown): Promise<Record<string, unknown>>;
  // Omit narrow TunableMonitor.readCpuDetails so CpuDetails fields remain visible.
  monitor: Omit<TunableMonitor, 'readCpuDetails'> & {
    sampleProcesses(): Promise<MonitorProcess[]>;
    getProcesses(): Promise<MonitorProcess[]>;
    getSystemStats(): Promise<{ readonly cpu: number; readonly temp: number }>;
    readCpuDetails(): Promise<CpuDetails>;
    readBattery(): Promise<BatterySnapshot | null>;
  };
}
