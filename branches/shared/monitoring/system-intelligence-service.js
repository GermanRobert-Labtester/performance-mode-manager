// Read-only system intelligence for GUI, TUI, and Diagnosis.
import { execFile } from 'child_process';
import { promisify } from 'util';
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

const execFileAsync = promisify(execFile);
const HISTORY_DIR = path.join(os.homedir(), '.config', 'performance-mode-manager');
const BOOT_HISTORY_FILE = path.join(HISTORY_DIR, 'boot-history.json');
const BOOT_PLOT_FILE = path.join(HISTORY_DIR, 'boot-plot.svg');
const THERMAL_HISTORY_FILE = path.join(HISTORY_DIR, 'thermal-history.json');
const MAX_BOOT_HISTORY = 20;
const DNS_PROBE_HOST = 'fedoraproject.org';
const DNS_RESOLVERS = [
  { id: 'system', label: 'System resolver', servers: null },
  { id: 'cloudflare', label: '1.1.1.1', servers: ['1.1.1.1'] },
  { id: 'google', label: '8.8.8.8', servers: ['8.8.8.8'] },
];

async function readSys(filePath) {
  const safe = assertSafeSystemPath(filePath, { forWrite: false });
  return (await fs.readFile(safe, 'utf8')).trim();
}

async function commandOutput(binary, args) {
  const { stdout } = await execFileAsync(binary, args, { timeout: 15_000, maxBuffer: 4 * 1024 * 1024 });
  return stdout;
}

async function commandAvailable(binary) {
  try {
    await execFileAsync('which', [binary], { timeout: 3000 });
    return true;
  } catch {
    return false;
  }
}

export class SystemIntelligenceService {
  constructor({
    historyFile = BOOT_HISTORY_FILE,
    plotFile = BOOT_PLOT_FILE,
    thermalHistoryFile = THERMAL_HISTORY_FILE,
    monitor = defaultMonitor,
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
      logWarn('zramctl failed:', error?.message || error);
    }
    try {
      swapsText = await readSys('/proc/swaps');
      psiText = await readSys('/proc/pressure/memory');
      swappiness = Number.parseInt(await readSys('/proc/sys/vm/swappiness'), 10);
      pageCluster = Number.parseInt(await readSys('/proc/sys/vm/page-cluster'), 10);
    } catch (error) {
      logWarn('memory intelligence proc reads failed:', error?.message || error);
    }

    const zramDevices = parseZramctlOutput(zramText);
    const swapEntries = parseProcSwaps(swapsText);
    const psi = parseMemoryPsi(psiText);
    const zswapEnabled = await this.readZswapEnabled();
    const zramActive = zramDevices.length > 0 || swapEntries.some(entry => entry.isZram);
    const conflict = detectZswapZramConflict({ zramActive, zswapEnabled, swapEntries });
    const pressure = classifyMemoryPressure(psi);
    const stats = await this.monitor?.getSystemStats?.().catch(() => ({}));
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

  async loadBootHistory() {
    try {
      const raw = await fs.readFile(this.historyFile, 'utf8');
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed?.snapshots) ? parsed.snapshots : [];
    } catch {
      return [];
    }
  }

  async saveBootHistory(snapshots) {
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
      logWarn('systemd-analyze plot failed:', error?.message || error);
      return null;
    }
  }

  async getBootIntelligence({ recordSnapshot = true } = {}) {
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
      logWarn('systemd-analyze failed:', error?.message || error);
      return { timestamp, available: false, reason: error?.message || 'systemd-analyze failed' };
    }

    const snapshot = buildBootSnapshot({ timeText, blameText, kernel, recordedAt: timestamp });
    const history = await this.loadBootHistory();
    const previous = history.length ? history[history.length - 1] : null;
    const diff = diffBootSnapshots(previous, snapshot);
    const optimizations = suggestBootOptimizations(snapshot.blame);

    let plot = null;
    let initrd = null;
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

  async listBlockDevices() {
    const names = await fs.readdir('/sys/block');
    const devices = [];
    for (const name of names) {
      if (/^(loop|ram|zram|dm-)/.test(name)) continue;
      const base = `/sys/block/${name}`;
      try {
        assertSafeSystemPath(`${base}/queue/rotational`, { forWrite: false });
      } catch {
        continue;
      }
      let rotational = 0;
      let scheduler = { active: null, available: [] };
      let model = '';
      try {
        rotational = Number.parseInt(await readSys(`${base}/queue/rotational`), 10);
        scheduler = parseSchedulerFile(await readSys(`${base}/queue/scheduler`));
        model = await readSys(`${base}/device/model`).catch(() => '');
      } catch {
        // Skip unreadable device nodes.
      }
      const deviceClass = classifyBlockDevice({ name, rotational, model });
      const recommendation = recommendScheduler(deviceClass, scheduler.available);
      devices.push({
        name,
        deviceClass,
        model: model.trim(),
        rotational: Number(rotational) === 1,
        scheduler: scheduler.active,
        availableSchedulers: scheduler.available,
        recommendation,
        needsChange: recommendation.suggested && scheduler.active !== recommendation.suggested,
      });
    }
    return devices.sort((a, b) => a.name.localeCompare(b.name));
  }

  async sampleIoLatency(intervalMs = 1000) {
    const waitMs = Math.min(Math.max(Number(intervalMs) || 1000, 250), 5000);
    let diskstats = '';
    try {
      diskstats = await readSys('/proc/diskstats');
    } catch {
      return [];
    }
    const hasBaseline = this.diskstatsPrevAt > 0 && this.diskstatsPrev.size > 0;
    if (!hasBaseline) {
      this.#storeDiskstatsSample(diskstats);
      await new Promise(resolve => setTimeout(resolve, waitMs));
      try {
        diskstats = await readSys('/proc/diskstats');
      } catch {
        return [];
      }
    }
    const now = Date.now();
    const elapsed = hasBaseline ? now - this.diskstatsPrevAt : waitMs;
    const samples = [];
    for (const line of diskstats.split('\n')) {
      const current = parseDiskstatsLine(line);
      if (!current || /^(loop|ram|zram)/.test(current.device)) continue;
      const prev = this.diskstatsPrev.get(current.device);
      if (prev && elapsed > 0) {
        const latency = computeIoLatencySnapshot(prev, current, elapsed);
        if (latency) samples.push(latency);
      }
      this.diskstatsPrev.set(current.device, current);
    }
    this.diskstatsPrevAt = now;
    return samples.sort((a, b) => b.utilPercent - a.utilPercent);
  }

  #storeDiskstatsSample(diskstats) {
    const now = Date.now();
    for (const line of diskstats.split('\n')) {
      const current = parseDiskstatsLine(line);
      if (!current || /^(loop|ram|zram)/.test(current.device)) continue;
      this.diskstatsPrev.set(current.device, current);
    }
    this.diskstatsPrevAt = now;
  }

  async getFstrimStatus() {
    let isActive = 'unknown';
    try {
      isActive = (await execFileAsync('systemctl', ['is-active', 'fstrim.timer'], { timeout: 5000 })).stdout.trim();
    } catch (error) {
      isActive = error?.stdout?.trim() || 'inactive';
    }
    return parseFstrimTimerStatus({ isActive: isActive === 'active' });
  }

  async getStorageIntelligence() {
    const timestamp = Date.now();
    const [devices, fstrim, ioLatency] = await Promise.all([
      this.listBlockDevices(),
      this.getFstrimStatus(),
      this.sampleIoLatency(1000),
    ]);

    let fragmentation = null;
    if (await commandAvailable('filefrag')) {
      try {
        const home = os.homedir();
        const output = await commandOutput('filefrag', ['-v', home]);
        fragmentation = { path: home, ...parseFilefragSummary(output) };
      } catch {
        // filefrag often needs root or unsupported fs — skip quietly.
      }
    }

    return {
      timestamp,
      devices,
      fstrim,
      ioLatency,
      fragmentation,
      suboptimalSchedulers: devices.filter(dev => dev.needsChange),
    };
  }

  async loadThermalHistory() {
    try {
      const raw = await fs.readFile(this.thermalHistoryFile, 'utf8');
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed?.samples) ? parsed.samples : [];
    } catch {
      return [];
    }
  }

  async saveThermalHistory(samples) {
    await fs.mkdir(HISTORY_DIR, { recursive: true });
    await fs.writeFile(this.thermalHistoryFile, JSON.stringify({ samples }, null, 2));
    return samples;
  }

  async listThermalZones() {
    let names = [];
    try {
      names = (await fs.readdir('/sys/class/thermal')).filter(name => name.startsWith('thermal_zone'));
    } catch {
      return [];
    }
    const zones = [];
    for (const zone of names) {
      const base = `/sys/class/thermal/${zone}`;
      try {
        assertSafeSystemPath(`${base}/temp`, { forWrite: false });
        const [type, temp, trip] = await Promise.all([
          readSys(`${base}/type`).catch(() => 'unknown'),
          readSys(`${base}/temp`).catch(() => ''),
          readSys(`${base}/trip_point_0_temp`).catch(() => ''),
        ]);
        zones.push({
          id: zone,
          type,
          tempMilliC: Number.parseInt(temp, 10),
          tripMilliC: Number.parseInt(trip, 10),
        });
      } catch {
        // Skip unreadable zones.
      }
    }
    return parseThermalZones(zones);
  }

  async getCpuThermalIntelligence({ recordHistory = true, profileKey = null } = {}) {
    const timestamp = Date.now();
    const [stats, cpu, battery, zones] = await Promise.all([
      this.monitor.getSystemStats(),
      this.monitor.readCpuDetails(),
      this.monitor.readBattery(),
      this.listThermalZones(),
    ]);
    const onAc = !battery || battery.status !== 'Discharging';
    const tempC = Number(stats?.temp) || pickPrimaryTempC(zones);
    const primaryZone = zones.find(zone => zone.tempC === tempC) ?? zones[0] ?? null;
    const headroom = buildThermalHeadroom({
      tempC,
      tripC: primaryZone?.tripC ?? 95,
    });
    const throttle = detectFrequencyThrottle({
      curFreqKhz: (cpu?.curFreqMhz ?? 0) * 1000,
      maxFreqKhz: (cpu?.maxFreqMhz ?? 0) * 1000,
      cpuPercent: Number(stats?.cpu) || 0,
      tempC,
      tripC: primaryZone?.tripC ?? null,
    });
    const effectiveProfile = profileKey || 'balanced';
    const governorRec = recommendGovernor({
      onAc,
      profileKey: effectiveProfile,
      tempC,
      headroomC: headroom.headroomC,
      throttling: throttle.throttling,
    });
    const eppRec = recommendEpp({
      onAc,
      profileKey: effectiveProfile,
      throttling: throttle.throttling,
    });
    const epp = parseEppState({ current: cpu?.epp, available: cpu?.eppAvailable });

    let sensors = [];
    if (await commandAvailable('sensors')) {
      try {
        sensors = parseSensorsText(await commandOutput('sensors', []));
      } catch {
        // lm_sensors optional.
      }
    }

    const history = await this.loadThermalHistory();
    const sample = {
      timestamp,
      tempC,
      cpuPercent: Number(stats?.cpu) || 0,
      freqMhz: cpu?.curFreqMhz ?? null,
      throttling: throttle.throttling,
      throttleReason: throttle.reason,
    };
    const updatedHistory = recordHistory
      ? await this.saveThermalHistory(appendThermalSample(history, sample))
      : history;

    return {
      timestamp,
      tempC,
      cpuPercent: Number(stats?.cpu) || 0,
      zones,
      sensors,
      cpu,
      battery: battery ? { status: battery.status, onAc } : { status: 'Unknown', onAc: true },
      throttle,
      headroom,
      governor: {
        current: cpu?.governor ?? null,
        recommended: governorRec.governor,
        reason: governorRec.reason,
        freqCapMhz: governorRec.freqCapMhz,
        matches: cpu?.governor === governorRec.governor,
      },
      epp: {
        ...epp,
        recommended: eppRec.value,
        reason: eppRec.scenario,
        presets: Object.values(EPP_PRESETS),
      },
      history: updatedHistory,
      sparkline: buildThermalSparkline(updatedHistory),
      correlations: correlateThrottleEvents(updatedHistory),
    };
  }

  async probeDnsResolver({ id, label, servers }) {
    const resolver = new dns.Resolver();
    if (Array.isArray(servers) && servers.length > 0) resolver.setServers(servers);
    const started = performance.now();
    try {
      await resolver.resolve4(DNS_PROBE_HOST);
      return { id, label, servers, hostname: DNS_PROBE_HOST, latencyMs: performance.now() - started, ok: true };
    } catch (error) {
      return {
        id,
        label,
        servers,
        hostname: DNS_PROBE_HOST,
        latencyMs: null,
        ok: false,
        error: error?.code || error?.message || 'lookup failed',
      };
    }
  }

  async readNetworkSysctl() {
    const current = {};
    for (const key of Object.keys(NETWORK_SYSCTL_DEFAULTS)) {
      const procPath = `/proc/sys/${key.replaceAll('.', '/')}`;
      try {
        current[key] = parseSysctlValue(await readSys(procPath));
      } catch {
        current[key] = null;
      }
    }
    return current;
  }

  async readDefaultGateway() {
    try {
      const route = await commandOutput('ip', ['route', 'show', 'default']);
      const match = /default via ([\d.]+)/.exec(route);
      return match?.[1] ?? null;
    } catch {
      return null;
    }
  }

  async sampleNetworkThroughput(intervalMs = 1000) {
    let stats = '';
    try {
      stats = await readSys('/proc/net/dev');
    } catch {
      return null;
    }
    const parseTotals = text => {
      let rx = 0;
      let tx = 0;
      for (const line of text.split('\n').slice(2)) {
        const cols = line.trim().split(/\s+/);
        if (cols.length < 10 || cols[0] === 'lo:') continue;
        rx += Number.parseInt(cols[1], 10) || 0;
        tx += Number.parseInt(cols[9], 10) || 0;
      }
      return { rx, tx };
    };
    const hasBaseline = this.netStatsPrev && this.netStatsPrevAt > 0;
    if (!hasBaseline) {
      this.netStatsPrev = parseTotals(stats);
      this.netStatsPrevAt = Date.now();
      await new Promise(resolve => setTimeout(resolve, Math.min(Math.max(intervalMs, 250), 3000)));
      try {
        stats = await readSys('/proc/net/dev');
      } catch {
        return null;
      }
    }
    const current = parseTotals(stats);
    const elapsed = hasBaseline ? Date.now() - this.netStatsPrevAt : intervalMs;
    const estimate = estimateLocalThroughput({
      rxBytesDelta: current.rx - this.netStatsPrev.rx,
      txBytesDelta: current.tx - this.netStatsPrev.tx,
      intervalMs: elapsed,
    });
    this.netStatsPrev = current;
    this.netStatsPrevAt = Date.now();
    return estimate;
  }

  async getNetworkIntelligence() {
    const timestamp = Date.now();
    const gateway = await this.readDefaultGateway();
    const [sysctl, dnsResults, throughput] = await Promise.all([
      this.readNetworkSysctl(),
      Promise.all(DNS_RESOLVERS.map(entry => this.probeDnsResolver(entry))),
      this.sampleNetworkThroughput(1000),
    ]);

    let gatewayRttMs = null;
    if (gateway && await commandAvailable('ping')) {
      try {
        gatewayRttMs = parsePingRtt(await commandOutput('ping', ['-c', '3', '-W', '1', gateway]));
      } catch {
        // Gateway may not answer ping.
      }
    }

    let wifi = null;
    let iperf = null;
    if (await commandAvailable('iw')) {
      try {
        const links = await commandOutput('iw', ['dev']);
        const iface = (links.match(/Interface\s+(\w+)/) || [])[1];
        if (iface) {
          wifi = { iface, ...parseIwLink(await commandOutput('iw', ['dev', iface, 'link'])) };
        }
      } catch {
        // Wi-Fi details optional.
      }
    }
    if (!wifi) {
      try {
        wifi = parseProcWireless(await readSys('/proc/net/wireless'));
      } catch {
        // No wireless stats.
      }
    }

    if (await commandAvailable('iperf3')) {
      try {
        iperf = parseIperf3Json(await commandOutput('iperf3', ['-c', '127.0.0.1', '-t', '1', '-J']));
      } catch {
        // Loopback iperf server usually isn't running.
      }
    }

    const rankedDns = rankDnsResolvers(dnsResults);
    const fastestDns = rankedDns[0] ?? null;
    const bottleneck = classifyNetworkBottleneck({
      wifiSignalDbm: wifi?.signalDbm ?? null,
      dnsLatencyMs: fastestDns?.latencyMs ?? null,
      gatewayRttMs,
      linkMbps: iperf?.mbps ?? throughput?.mbps ?? null,
      congestionControl: sysctl['net.ipv4.tcp_congestion_control'],
    });
    const sysctlRecs = recommendNetworkSysctl({
      linkMbps: iperf?.mbps ?? throughput?.mbps ?? 100,
      rttMs: gatewayRttMs ?? 20,
      isWifi: !!wifi,
      current: sysctl,
    });
    const dropIn = buildSysctlDropIn(sysctlRecs);

    return {
      timestamp,
      gateway,
      gatewayRttMs,
      wifi,
      sysctl,
      dns: {
        probes: dnsResults,
        fastest: fastestDns,
        classification: classifyDnsLatency(fastestDns?.latencyMs),
        ranked: rankedDns,
      },
      throughput: {
        observed: throughput,
        iperfLoopback: iperf,
      },
      bottleneck,
      sysctlRecommendations: sysctlRecs,
      sysctlDropIn: dropIn,
    };
  }

  async getSystemIntelligence(options = {}) {
    const profileKey = options.profileKey ?? null;
    const [memory, boot, storage, cpuThermal, network] = await Promise.all([
      this.getMemoryIntelligence(),
      this.getBootIntelligence(options),
      this.getStorageIntelligence(),
      this.getCpuThermalIntelligence({ recordHistory: options.recordSnapshot !== false, profileKey }),
      this.getNetworkIntelligence(),
    ]);
    return { timestamp: Date.now(), memory, boot, storage, cpuThermal, network };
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

const service = new SystemIntelligenceService();
export default service;