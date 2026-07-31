// Memory/Boot/Storage intelligence dashboard (zram, PSI, boot diff, I/O schedulers).
import type { IntelligenceFix } from '../shared/ipc-contracts/intelligence-fix.js';

type NoticeLevel = 'success' | 'error';

export interface IntelligenceViewOptions {
  readonly getSystemIntelligence: () => Promise<unknown>;
  readonly getBootPlotSvg?: (() => Promise<unknown>) | null;
  readonly onApplyFix?: ((fix: IntelligenceFix) => Promise<unknown>) | null;
  readonly notify?: (message: string, level: NoticeLevel) => void;
}

export interface MemoryView {
  readonly zramDevices: readonly {
    readonly name: string; readonly algorithm: string; readonly compRatio: number | null;
    readonly memorySavedBytes: number | null; readonly dataBytes: number | null;
  }[];
  readonly zramSummary: { readonly avgCompRatio: number | null; readonly totalSavedBytes: number | null };
  readonly algorithmHints: readonly {
    readonly device: string; readonly current: string; readonly suggested: string; readonly reason: string;
  }[];
  readonly pressure: {
    readonly level: string; readonly some10: number | null; readonly full10: number | null;
    readonly suggestions: readonly string[];
  };
  readonly zswapConflict: boolean;
  readonly vm: { readonly swappiness: number | null; readonly pageCluster: number | null; readonly needsTuning: boolean };
}

export interface BootView {
  readonly available: boolean;
  readonly reason: string;
  readonly timing: { readonly totalSec: number | null; readonly userspaceSec: number | null };
  readonly totalDeltaSec: number | null;
  readonly regressions: readonly { readonly unit: string; readonly deltaSec: number | null }[];
  readonly optimizations: readonly {
    readonly unit: string; readonly reason: string; readonly estimatedSavingSec: number; readonly action: string;
  }[];
  readonly initrd: { readonly sizeMb: number | null; readonly moduleCount: number | null; readonly hint: string } | null;
}

export interface CpuThermalView {
  readonly tempC: number | null;
  readonly throttle: { readonly throttling: boolean; readonly detail: string; readonly reason: string };
  readonly headroom: { readonly headroomC: number | null; readonly level: string };
  readonly governor: { readonly current: string; readonly recommended: string; readonly reason: string; readonly matches: boolean };
  readonly epp: {
    readonly current: string; readonly recommended: string;
    readonly presets: readonly { readonly label: string; readonly value: string }[];
  };
  readonly sparkline: {
    readonly min: number | null; readonly max: number | null;
    readonly points: readonly { readonly norm: number; readonly tempC: number | null; readonly throttling: boolean }[];
  } | null;
  readonly events: readonly { readonly at: number; readonly cpuPercent: number | null; readonly tempC: number | null }[];
}

export interface NetworkView {
  readonly gateway: string;
  readonly gatewayRttMs: number | null;
  readonly wifi: { readonly iface: string; readonly signalDbm: number | null; readonly txBitrate: string } | null;
  readonly throughputMbps: number | null;
  readonly dns: readonly { readonly label: string; readonly ok: boolean; readonly latencyMs: number | null }[];
  readonly bottleneckHints: readonly string[];
  readonly sysctlRecommendations: readonly {
    readonly key: string; readonly current: string; readonly value: string;
  }[];
  readonly sysctlDropInFilename: string;
}

export interface StorageView {
  readonly devices: readonly {
    readonly name: string; readonly deviceClass: string; readonly scheduler: string; readonly needsChange: boolean;
    readonly recommendation: { readonly suggested: string; readonly reason: string };
  }[];
  readonly fstrim: { readonly healthy: boolean } | null;
  readonly ioLatency: readonly {
    readonly device: string; readonly utilPercent: number | null; readonly avgReadLatencyMs: number | null;
    readonly avgWriteLatencyMs: number | null; readonly avgQueueLatencyMs: number | null;
  }[];
  readonly fragmentation: {
    readonly path: string; readonly extentCount: number | null; readonly fragmentedPercent: number | null;
  } | null;
}

export interface SystemIntelligenceView {
  readonly memory: MemoryView | null;
  readonly boot: BootView;
  readonly cpuThermal: CpuThermalView | null;
  readonly network: NetworkView | null;
  readonly storage: StorageView | null;
}

export interface BootPlotView {
  readonly svg: string;
}

export {
  parseMemory,
  parseBoot,
  parseCpuThermal,
  parseNetwork,
  parseStorage,
} from './gui-intelligence-parse-panels.js';

export {
  actionButton,
  actionResult,
  formatBytes,
  parseBootPlot,
  parseIntelligenceAction,
  parseSystemIntelligence,
} from './gui-intelligence-snapshot.js';
