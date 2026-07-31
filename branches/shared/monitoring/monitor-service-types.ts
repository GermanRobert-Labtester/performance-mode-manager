// Shared types and constants for MonitorService and its helper modules.

export const REALTIME_NICE = -21;

export interface MonitorProcess {
  readonly pid: number;
  readonly user: string;
  readonly priority: number;
  readonly nice: number;
  readonly realtime: boolean;
  readonly cpu: number;
  readonly mem: number;
  readonly rss: number;
  readonly state: string;
  readonly name: string;
  readonly killable: boolean;
}

export interface MonitorServiceRow {
  readonly name: string;
  readonly description: string;
  readonly active: boolean;
  readonly safe: boolean;
}

export interface CpuSample {
  readonly idle: number;
  readonly total: number;
}

export interface CpuDetails {
  governor: string | null;
  curFreqMhz: number | null;
  minFreqMhz: number | null;
  maxFreqMhz: number | null;
  turbo: boolean | null;
  modelName: string | null;
  coreCount: number | null;
  epp: string | null;
  eppAvailable: string[];
}

export interface MonitorDisk {
  readonly source?: string;
  readonly target: string;
  readonly sizeBytes: number;
  readonly usedBytes: number;
  readonly availBytes?: number;
  readonly usedPercent: number;
}

export interface BatterySnapshot {
  readonly name: string;
  readonly status: string;
  readonly capacity: number | null;
  readonly timeRemainingMin: number | null;
  readonly powerNowW: number | null;
}

export interface BatteryDevice {
  readonly name: string;
  readonly status: string;
  readonly capacity: number | null;
  readonly energyNow: number;
  readonly energyFull: number;
  readonly powerUw: number;
}

export interface NetworkSample {
  readonly rx: number;
  readonly tx: number;
  readonly timestamp: number;
}

export interface NetworkThroughput {
  readonly rxBytesPerSec: number;
  readonly txBytesPerSec: number;
}

export interface RaplSample {
  readonly energyUj: number;
  readonly timestamp: number;
}
