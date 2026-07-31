// Read-only system intelligence for GUI, TUI, and Diagnosis.
import { commandAvailable, execFileAsync } from '../exec.js';
import dns from 'dns/promises';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import defaultMonitor from './monitor-service.js';
import { assertSafeSystemPath } from '../safe-path.js';
import { warn as logWarn } from '../log.js';
import {
  parseZramctlOutput,
  parseProcSwaps,
  parseMemoryPsi,
  detectZswapZramConflict,
  recommendZramAlgorithm,
  zramVmTuningRecommendation,
  classifyMemoryPressure,
  summarizeZramDevices,
} from './memory-intelligence.js';
import {
  buildBootSnapshot,
  diffBootSnapshots,
  suggestBootOptimizations,
  parseInitrdImageInfo,
  normalizeBootSnapshot,
  type BootSnapshot,
} from './boot-intelligence.js';
import {
  classifyBlockDevice,
  parseSchedulerFile,
  recommendScheduler,
  parseDiskstatsLine,
  computeIoLatencySnapshot,
  parseFstrimTimerStatus,
  parseFilefragSummary,
} from './storage-intelligence.js';
import {
  parseThermalZones,
  pickPrimaryTempC,
  parseSensorsText,
  detectFrequencyThrottle,
  buildThermalHeadroom,
  appendThermalSample,
  correlateThrottleEvents,
  recommendGovernor,
  recommendEpp,
  parseEppState,
  buildThermalSparkline,
  EPP_PRESETS,
  normalizeThermalHistory,
  type SensorReading,
  type ThermalSample,
} from './cpu-thermal-intelligence.js';
import {
  parseSysctlValue,
  parsePingRtt,
  parseIperf3Json,
  parseIwLink,
  parseProcWireless,
  classifyDnsLatency,
  rankDnsResolvers,
  classifyNetworkBottleneck,
  recommendNetworkSysctl,
  buildSysctlDropIn,
  estimateLocalThroughput,
  NETWORK_SYSCTL_DEFAULTS,
} from './network-intelligence.js';
import { sanitizeErrorMessage } from '../safe-error.js';
import type { DiskstatsSnapshot } from './storage-intelligence.js';

export const HISTORY_DIR = path.join(os.homedir(), '.config', 'performance-mode-manager');
export const BOOT_HISTORY_FILE = path.join(HISTORY_DIR, 'boot-history.json');
export const BOOT_PLOT_FILE = path.join(HISTORY_DIR, 'boot-plot.svg');
export const THERMAL_HISTORY_FILE = path.join(HISTORY_DIR, 'thermal-history.json');
export const MAX_BOOT_HISTORY = 20;
export const DNS_PROBE_HOST = 'fedoraproject.org';
export const DNS_RESOLVERS = [
  { id: 'system', label: 'System resolver', servers: null },
  { id: 'cloudflare', label: '1.1.1.1', servers: ['1.1.1.1'] },
  { id: 'google', label: '8.8.8.8', servers: ['8.8.8.8'] },
];

export interface MonitorStats {
  readonly cpu?: unknown;
  readonly temp?: unknown;
}

export interface CpuDetails {
  readonly curFreqMhz?: number | null;
  readonly maxFreqMhz?: number | null;
  readonly governor?: string | null;
  readonly epp?: string | null;
  readonly eppAvailable?: readonly string[] | null;
}

export interface BatteryDetails {
  readonly status?: string | null;
}

export interface MonitorContract {
  getSystemStats(): Promise<unknown>;
  readCpuDetails(): Promise<unknown>;
  readBattery(): Promise<unknown>;
}

export interface NetworkTotals {
  readonly rx: number;
  readonly tx: number;
}

export interface DnsResolverDefinition {
  readonly id: string;
  readonly label: string;
  readonly servers: readonly string[] | null;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function normalizeMonitorStats(value: unknown): MonitorStats {
  return isRecord(value) ? { cpu: value.cpu, temp: value.temp } : {};
}

export function normalizeCpuDetails(value: unknown): CpuDetails {
  if (!isRecord(value)) return {};
  return {
    curFreqMhz: typeof value.curFreqMhz === 'number' && Number.isFinite(value.curFreqMhz) ? value.curFreqMhz : null,
    maxFreqMhz: typeof value.maxFreqMhz === 'number' && Number.isFinite(value.maxFreqMhz) ? value.maxFreqMhz : null,
    governor: typeof value.governor === 'string' ? value.governor : null,
    epp: typeof value.epp === 'string' ? value.epp : null,
    eppAvailable: Array.isArray(value.eppAvailable)
      ? value.eppAvailable.filter((item): item is string => typeof item === 'string')
      : null,
  };
}

export function normalizeBatteryDetails(value: unknown): BatteryDetails | null {
  return isRecord(value) ? { status: typeof value.status === 'string' ? value.status : null } : null;
}

export async function readSys(filePath: string): Promise<string> {
  const safe = assertSafeSystemPath(filePath, { forWrite: false });
  return (await fs.readFile(safe, 'utf8')).trim();
}

export async function commandOutput(binary: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync(binary, args, { timeout: 15_000, maxBuffer: 4 * 1024 * 1024 });
  return stdout;
}

export class SystemIntelligenceMemoryBoot {
  protected readonly historyFile: string;
  protected readonly plotFile: string;
  protected readonly thermalHistoryFile: string;
  protected readonly monitor: MonitorContract;
  protected readonly diskstatsPrev: Map<string, DiskstatsSnapshot>;
  protected diskstatsPrevAt: number;
  protected netStatsPrev: NetworkTotals | null;
  protected netStatsPrevAt: number;

  constructor({
    historyFile = BOOT_HISTORY_FILE,
    plotFile = BOOT_PLOT_FILE,
    thermalHistoryFile = THERMAL_HISTORY_FILE,
    monitor = defaultMonitor,
  }: {
    readonly historyFile?: string;
    readonly plotFile?: string;
    readonly thermalHistoryFile?: string;
    readonly monitor?: MonitorContract;
  } = {}) {
    this.historyFile = historyFile;
    this.plotFile = plotFile;
    this.thermalHistoryFile = thermalHistoryFile;
    this.monitor = monitor;
    this.diskstatsPrev = new Map();
    this.diskstatsPrevAt = 0;
    this.netStatsPrev = null;
    this.netStatsPrevAt = 0;
  }
  async readZswapEnabled() {
    try {
      const value = await readSys('/sys/module/zswap/parameters/enabled');
      return value === 'Y' || value === '1' || value === 'true';
    } catch {
      return false;
    }
  }
  async getMemoryIntelligence() {
    const timestamp = Date.now();
    let zramText = '';
    let swapsText = '';
    let psiText = '';
    let swappiness = null;
    let pageCluster = null;
    try {
      if (await commandAvailable('zramctl')) {
        zramText = await commandOutput('zramctl', ['--output-all']);
      }
    } catch (error) {
      logWarn('zramctl failed:', sanitizeErrorMessage(error));
    }
    try {
      swapsText = await readSys('/proc/swaps');
      psiText = await readSys('/proc/pressure/memory');
      swappiness = Number.parseInt(await readSys('/proc/sys/vm/swappiness'), 10);
      pageCluster = Number.parseInt(await readSys('/proc/sys/vm/page-cluster'), 10);
    } catch (error) {
      logWarn('memory intelligence proc reads failed:', sanitizeErrorMessage(error));
    }

    const zramDevices = parseZramctlOutput(zramText);
    const swapEntries = parseProcSwaps(swapsText);
    const psi = parseMemoryPsi(psiText);
    const zswapEnabled = await this.readZswapEnabled();
    const zramActive = zramDevices.length > 0 || swapEntries.some(entry => entry.isZram);
    const conflict = detectZswapZramConflict({ zramActive, zswapEnabled, swapEntries });
    const pressure = classifyMemoryPressure(psi);
    const stats = normalizeMonitorStats(await this.monitor.getSystemStats().catch(() => null));
    const cpu = Number(stats?.cpu ?? 0);
    const algorithmHints = zramDevices.map(dev => ({
      device: dev.name,
      ...recommendZramAlgorithm({ algorithm: dev.algorithm, cpuConstrained: cpu > 75 }),
    }));
    const vmTuning = zramVmTuningRecommendation({
      zramActive,
      swappiness: Number.isFinite(swappiness) ? swappiness : null,
      pageCluster: Number.isFinite(pageCluster) ? pageCluster : null,
    });

    return {
      timestamp,
      zramDevices,
      zramSummary: summarizeZramDevices(zramDevices),
      swapEntries,
      psi,
      pressure,
      zswap: conflict,
      vm: {
        swappiness: Number.isFinite(swappiness) ? swappiness : null,
        pageCluster: Number.isFinite(pageCluster) ? pageCluster : null,
        zramTuning: vmTuning,
      },
      algorithmHints,
    };
  }
  async loadBootHistory(): Promise<BootSnapshot[]> {
    try {
      const raw = await fs.readFile(this.historyFile, 'utf8');
      const parsed: unknown = JSON.parse(raw);
      const snapshots = isRecord(parsed) && Array.isArray(parsed.snapshots) ? parsed.snapshots : [];
      return snapshots
        .map(normalizeBootSnapshot)
        .filter((snapshot): snapshot is BootSnapshot => snapshot !== null)
        .slice(-MAX_BOOT_HISTORY);
    } catch {
      return [];
    }
  }
  async saveBootHistory(snapshots: readonly BootSnapshot[]): Promise<BootSnapshot[]> {
    await fs.mkdir(HISTORY_DIR, { recursive: true });
    const trimmed = snapshots.slice(-MAX_BOOT_HISTORY);
    await fs.writeFile(this.historyFile, JSON.stringify({ snapshots: trimmed }, null, 2));
    return trimmed;
  }
  async captureBootPlot() {
    if (!await commandAvailable('systemd-analyze')) return null;
    try {
      const svg = await commandOutput('systemd-analyze', ['plot']);
      await fs.mkdir(HISTORY_DIR, { recursive: true });
      await fs.writeFile(this.plotFile, svg, 'utf8');
      return { path: this.plotFile, bytes: Buffer.byteLength(svg, 'utf8') };
    } catch (error) {
      logWarn('systemd-analyze plot failed:', sanitizeErrorMessage(error));
      return null;
    }
  }
  async getBootIntelligence({ recordSnapshot = true }: { readonly recordSnapshot?: boolean } = {}) {
    const timestamp = Date.now();
    if (!await commandAvailable('systemd-analyze')) {
      return { timestamp, available: false, reason: 'systemd-analyze not found' };
    }
    let timeText = '';
    let blameText = '';
    let kernel = '';
    try {
      [timeText, blameText, kernel] = await Promise.all([
        commandOutput('systemd-analyze', ['time']),
        commandOutput('systemd-analyze', ['blame']),
        readSys('/proc/sys/kernel/osrelease').catch(() => ''),
      ]);
    } catch (error) {
      logWarn('systemd-analyze failed:', sanitizeErrorMessage(error));
      return { timestamp, available: false, reason: sanitizeErrorMessage(error) || 'systemd-analyze failed' };
    }

    const snapshot = buildBootSnapshot({ timeText, blameText, kernel, recordedAt: timestamp });
    const history = await this.loadBootHistory();
    const previous = history.length ? history[history.length - 1] : null;
    const diff = diffBootSnapshots(previous, snapshot);
    const optimizations = suggestBootOptimizations(snapshot.blame);

    let plot: Awaited<ReturnType<SystemIntelligenceMemoryBoot['captureBootPlot']>> = null;
    let initrd: ReturnType<typeof parseInitrdImageInfo> | null = null;
    try {
      plot = await this.captureBootPlot();
      const initrdPath = `/boot/initramfs-${kernel}.img`;
      const stat = await fs.stat(initrdPath);
      let moduleCount = null;
      if (await commandAvailable('lsinitrd')) {
        try {
          const listing = await commandOutput('lsinitrd', [initrdPath]);
          moduleCount = (listing.match(/\.ko(\.xz|\.zst)?/g) ?? []).length;
        } catch {
          // lsinitrd may require root on some systems.
        }
      }
      initrd = parseInitrdImageInfo({ imagePath: initrdPath, sizeBytes: stat.size, moduleCount });
    } catch {
      // Boot extras are best-effort.
    }

    let updatedHistory = history;
    if (recordSnapshot) {
      const last = history[history.length - 1];
      const shouldRecord = !last
        || last.kernel !== snapshot.kernel
        || Math.abs((last.timing?.totalSec ?? 0) - (snapshot.timing?.totalSec ?? 0)) > 0.25;
      if (shouldRecord) {
        updatedHistory = await this.saveBootHistory([...history, snapshot]);
      }
    }

    return {
      timestamp,
      available: true,
      snapshot,
      diff,
      optimizations,
      plot,
      initrd,
      historyCount: updatedHistory.length,
    };
  }
  async readBootPlotSvg() {
    try {
      const svg = await fs.readFile(this.plotFile, 'utf8');
      if (!svg.includes('<svg')) return null;
      return { path: this.plotFile, svg };
    } catch {
      return null;
    }
  }
}
