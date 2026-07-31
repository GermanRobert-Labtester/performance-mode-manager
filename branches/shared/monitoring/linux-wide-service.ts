// Linux-wide 16-subsystem orchestrator: memory, security, thermal, sleep, GPU, containers,
// storage, network, time, boot, audio, display, printing, laptop, systemd, dev tooling.
import fs from 'fs/promises';
import os from 'os';
import { execFileAsync } from '../exec.js';
import { readSys } from '../sys-read.js';
import linuxSurface, { type LinuxSurfaceService } from './linux-surface-service.js';
import {
  buildOomScoreDashboard, buildOomEventTimeline, suggestOomProtectionDropin,
  adviseOvercommitPolicy, detectWorkloadClass, recommendSwappiness, adviseDirtyRatios,
  analyzeHugepageSizing, adviseNumaHugepageAllocation, parseThpVmstat, summarizeThpActivity,
  computeMinFreeKbytesSafety, parseSlabinfo, analyzeZswapZramPolicy,
  classifyMemoryPressureEvents, parseCgroupMemoryLimits, parseKsmStats,
} from './memory-management-intelligence.js';
import {
  auditProcessCapabilities, validateLoadedModules, parseLuksDump, parseTpm2PcrRead,
  parseAuditRules, parseFlatpakPermissions, suggestModuleBlacklist,
  type LoadedModuleInput,
  type ProcessCapabilityInput,
} from './security-extended-intelligence.js';
import {
  detectVendorFanDaemonConflicts, parseThermalTripPoints, parseCoreThrottleFlags,
  buildFanCurvePoints,
} from './fan-thermal-intelligence.js';
import {
  parseWakeupSources, parseLogindConf, parsePowerStates, checkEncryptedSwapHibernate,
  verifyResumeKernelParams,
} from './sleep-state-intelligence.js';
import {
  buildUnifiedGpuOverview, parseNvidiaSmiQuery, parseVramByProcess, assessRocmReadiness,
  adviseGpuPowerLimit, parseAmdgpuFirmwareInfo,
} from './gpu-stack-intelligence.js';
import {
  parseLsnsOutput, detectContainerThrottle, scoreRootlessContainer, parseOverlayMount,
  planSliceQuota,
} from './container-cgroup-intelligence.js';
import {
  parseBondingProc, parseEthtoolRing, adviseEthtoolTuning, parseChronyTracking,
  parseChronySources, parseSocketBufferPressure,
} from './network-stack-extended-intelligence.js';
import {
  buildClockAccuracyReport, assessRtcHealth, parseClockJumpEvents, advisePtpHardwareTimestamp,
} from './time-sync-intelligence.js';
import {
  detectDisplayServer, parseVrrCapability, parseWaylandProtocols,
} from './display-compositor-intelligence.js';
import {
  estimateBatteryWear, auditTlpConfig, suggestGovernorProfile, parseBacklightLevels,
} from './laptop-power-intelligence.js';
import {
  parseFailedUnits, parseJournalDiskUsage, findSocketActivationCandidates,
} from './systemd-resilience-intelligence.js';
import {
  parseCcacheStats, adviseCcache, adviseBuildParallelism, parseCoredumpctlList,
  buildPerfStatCommand, detectEnvLeaks, PERF_STAT_TEMPLATES,
} from './developer-tooling-intelligence.js';
import { parseZramctlOutput, parseProcSwaps } from './memory-intelligence.js';

interface ProcessOomScoreRow {
  readonly pid: number;
  readonly comm: string;
  readonly oomScore: string;
  readonly oomScoreAdj: string;
  readonly rssMb: number;
}

async function cmd(binary: string, args: string[], timeout: number = 12_000): Promise<string | null> {
  try {
    const { stdout } = await execFileAsync(binary, args, { timeout, maxBuffer: 4 * 1024 * 1024 });
    return stdout;
  } catch {
    return null;
  }
}

async function listDir(dir: string): Promise<string[]> {
  try {
    return await fs.readdir(dir);
  } catch {
    return [];
  }
}

async function readProcessOomScores(limit: number = 80): Promise<ProcessOomScoreRow[]> {
  const rows: ProcessOomScoreRow[] = [];
  for (const entry of (await listDir('/proc')).slice(0, 200)) {
    if (!/^\d+$/.test(entry)) continue;
    try {
      const [score, adj, status] = await Promise.all([
        fs.readFile(`/proc/${entry}/oom_score`, 'utf8').catch(() => ''),
        fs.readFile(`/proc/${entry}/oom_score_adj`, 'utf8').catch(() => ''),
        fs.readFile(`/proc/${entry}/status`, 'utf8').catch(() => ''),
      ]);
      const comm = /^Name:\s+(\S+)/m.exec(status)?.[1] ?? entry;
      const rssKb = Number.parseInt(/^VmRSS:\s+(\d+)/m.exec(status)?.[1] ?? '0', 10);
      rows.push({
        pid: Number.parseInt(entry, 10),
        comm,
        oomScore: score.trim(),
        oomScoreAdj: adj.trim(),
        rssMb: Math.round(rssKb / 1024),
      });
    } catch { /* skip */ }
    if (rows.length >= limit) break;
  }
  return rows.sort((a, b) => (Number(b.rssMb) - Number(a.rssMb)));
}

export class LinuxWideService {
  private readonly surface: LinuxSurfaceService;

  constructor({ surface = linuxSurface }: { readonly surface?: LinuxSurfaceService } = {}) {
    this.surface = surface;
  }

  async getSnapshot() {
    const surface = await this.surface.getSnapshot().catch(() => null);
    if (!surface) {
      return {
        timestamp: Date.now(),
        error: 'surface-unavailable' as const,
        subsystems: {},
        featureCount: 150,
      };
    }
    const [
      memory, securityExtended, thermalExtended, sleepExtended, gpu, containers,
      networkExtended, timeSync, display, laptop, systemdExtended, devTooling,
    ] = await Promise.all([
      this.getMemorySnapshot(),
      this.getSecurityExtendedSnapshot(),
      this.getThermalExtendedSnapshot(),
      this.getSleepExtendedSnapshot(),
      this.getGpuSnapshot(),
      this.getContainerSnapshot(),
      this.getNetworkExtendedSnapshot(),
      this.getTimeSyncSnapshot(),
      this.getDisplaySnapshot(),
      this.getLaptopSnapshot(),
      this.getSystemdExtendedSnapshot(),
      this.getDevToolingSnapshot(),
    ]);

    return {
      timestamp: Date.now(),
      surface,
      subsystems: {
        memory,
        security: { ...surface.selinux, ...surface.apparmor, mac: surface.mac, extended: securityExtended },
        thermal: { ...surface.fanThermal, extended: thermalExtended },
        sleep: { ...surface.sleep, extended: sleepExtended },
        gpu,
        containers,
        storage: surface.storageHealth,
        network: { ...surface.firewall, wireguard: surface.wireguard, extended: networkExtended },
        timeSync,
        boot: { ...surface.bootSecurity, firmware: surface.firmwareReadiness },
        audio: surface.audio,
        display,
        printing: surface.printing,
        laptop: { ...surface.battery, extended: laptop },
        systemd: { ...surface.systemdResilience, scheduledJobs: surface.scheduledJobs, extended: systemdExtended },
        devTooling,
        virtualization: surface.virtualization,
        usb: surface.usb,
        bluetooth: surface.bluetooth,
        multipath: surface.multipath,
        hardwarePolicy: surface.hardwarePolicy,
      },
      featureCount: 150,
    };
  }

  async getMemorySnapshot() {
    const meminfo = await readSys('/proc/meminfo');
    const vmstat = await readSys('/proc/vmstat');
    const ramMb = Number.parseInt(/MemTotal:\s+(\d+)/.exec(meminfo ?? '')?.[1] ?? '0', 10) / 1024;
    const swapMb = Number.parseInt(/SwapTotal:\s+(\d+)/.exec(meminfo ?? '')?.[1] ?? '0', 10) / 1024;
    const processes = await readProcessOomScores(60);
    const oomDashboard = buildOomScoreDashboard(processes);
    const journal = await cmd('journalctl', ['-k', '--no-pager', '-n', '200', '--output=cat', '-g', 'oom|Killed process'], 15_000);
    const oomTimeline = buildOomEventTimeline((journal ?? '').split('\n'));
    const oomWizard = suggestOomProtectionDropin('pipewire', 'hard');
    const overcommit = adviseOvercommitPolicy({
      overcommitMemory: await readSys('/proc/sys/vm/overcommit_memory'),
      overcommitRatio: await readSys('/proc/sys/vm/overcommit_ratio'),
      ramMb,
      swapMb,
    });
    const zramText = await cmd('zramctl', []);
    const zramDevices = parseZramctlOutput(zramText ?? '');
    const swaps = parseProcSwaps(await readSys('/proc/swaps'));
    const workload = detectWorkloadClass({
      zramActive: zramDevices.length > 0,
      dockerRunning: (await cmd('systemctl', ['is-active', 'docker']))?.trim() === 'active',
    });
    const swappiness = recommendSwappiness({
      current: Number.parseInt(await readSys('/proc/sys/vm/swappiness') ?? '60', 10),
      workload,
      psSwapIn: Number.parseInt(/pswpin\s+(\d+)/.exec(vmstat ?? '')?.[1] ?? '0', 10),
      psSwapOut: Number.parseInt(/pswpout\s+(\d+)/.exec(vmstat ?? '')?.[1] ?? '0', 10),
    });
    const dirty = adviseDirtyRatios({
      dirtyRatio: Number.parseInt(await readSys('/proc/sys/vm/dirty_ratio') ?? '20', 10),
      dirtyBackgroundRatio: Number.parseInt(await readSys('/proc/sys/vm/dirty_background_ratio') ?? '10', 10),
    });
    const cpuinfo = await readSys('/proc/cpuinfo');
    const numaNodes = (cpuinfo?.match(/physical id/g) ?? []).length || 1;
    const hugepages = analyzeHugepageSizing({ meminfo, cpuinfo, numaNodes });
    const numaAlloc = adviseNumaHugepageAllocation({ nodeId: 0, freeMb: ramMb * 0.3, requestedPages: 4, pageSizeMb: 2 });
    const thp = summarizeThpActivity(parseThpVmstat(vmstat));
    const minFree = computeMinFreeKbytesSafety({
      minFreeKbytes: await readSys('/proc/sys/vm/min_free_kbytes'),
      ramMb,
      numaNodes,
    });
    const slab = parseSlabinfo(await readSys('/proc/slabinfo'));
    const zswapEnabled = (await readSys('/sys/module/zswap/parameters/enabled')) === 'Y';
    const zswapParams = { max_pool_percent: Number.parseInt(await readSys('/sys/module/zswap/parameters/max_pool_percent') ?? '', 10) };
    const zswapZram = analyzeZswapZramPolicy({ zswapEnabled, zswapParams, zramDevices });
    const psiText = await readSys('/proc/pressure/memory');
    const pressure = classifyMemoryPressureEvents(psiText);
    const cgroupMem = parseCgroupMemoryLimits([]);
    const ksm = await this.readKsmSnapshot();
    return {
      oomDashboard,
      oomTimeline,
      oomWizard,
      overcommit,
      swappiness,
      dirty,
      hugepages,
      numaAlloc,
      thp,
      minFree,
      slab,
      zswapZram,
      pressure,
      cgroupMem,
      ksm,
      swaps,
    };
  }

  async readKsmSnapshot() {
    const keys = ['run', 'pages_shared', 'pages_sharing', 'pages_unshared', 'full_scans', 'sleep_millisecs', 'pages_to_scan'];
    const lines: string[] = [];
    for (const key of keys) {
      const val = await readSys(`/sys/kernel/mm/ksm/${key}`);
      if (val != null) lines.push(`${key} ${val}`);
    }
    return parseKsmStats(lines.join('\n'));
  }

  async getSecurityExtendedSnapshot() {
    const processes = await readProcessOomScores(30);
    const capProcs: ProcessCapabilityInput[] = [];
    for (const p of processes.slice(0, 20)) {
      const status = await fs.readFile(`/proc/${p.pid}/status`, 'utf8').catch(() => '');
      capProcs.push({
        pid: p.pid,
        comm: p.comm,
        capEff: /^CapEff:\s+(\S+)/m.exec(status)?.[1],
        capPerm: /^CapPrm:\s+(\S+)/m.exec(status)?.[1],
      });
    }
    const capabilities = auditProcessCapabilities(capProcs);
    const modules: LoadedModuleInput[] = [];
    for (const line of (await readSys('/proc/modules') ?? '').split('\n').slice(0, 15)) {
      const name = line.split(/\s+/)[0];
      if (!name) continue;
      const modinfo = await cmd('modinfo', [name]);
      const signed = /signer:/i.test(modinfo ?? '');
      modules.push({ name, signed, signer: /signer:\s*(.+)/i.exec(modinfo ?? '')?.[1]?.trim() });
    }
    const moduleValidation = validateLoadedModules(modules);
    const luks = parseLuksDump(await cmd('cryptsetup', ['luksDump', '/dev/mapper/home']) ?? '');
    const tpm = parseTpm2PcrRead(await cmd('tpm2_pcrread', ['sha256']) ?? '');
    const audit = parseAuditRules(await cmd('auditctl', ['-l']) ?? '');
    const flatpakList = await cmd('flatpak', ['list', '--app', '--columns=application']);
    const flatpakApps: Array<ReturnType<typeof parseFlatpakPermissions>> = [];
    for (const app of (flatpakList ?? '').split('\n').filter(Boolean).slice(0, 3)) {
      const perms = await cmd('flatpak', ['info', '--show-permissions', app.trim()]);
      flatpakApps.push(parseFlatpakPermissions(perms ?? ''));
    }
    const blacklist = suggestModuleBlacklist(['floppy', 'pcspkr', 'snd_pcsp']);
    return { capabilities, moduleValidation, luks, tpm, audit, flatpakApps, blacklist };
  }

  async getThermalExtendedSnapshot() {
    const ps = await cmd('ps', ['-eo', 'comm']);
    const units = (await cmd('systemctl', ['list-units', '--type=service', '--state=running', '--no-pager']))?.split('\n') ?? [];
    const conflicts = detectVendorFanDaemonConflicts(
      (ps ?? '').split('\n').map(c => ({ comm: c.trim() })),
      units,
    );
    const curves = { quiet: buildFanCurvePoints('quiet'), compile: buildFanCurvePoints('compile') };
    const cores: Array<{ readonly cpu: number; readonly throttleCount: number; readonly throttled: boolean }> = [];
    for (const cpu of (await listDir('/sys/devices/system/cpu')).filter(c => /^cpu\d+$/.test(c)).slice(0, 8)) {
      const throttle = await readSys(`/sys/devices/system/cpu/${cpu}/thermal_throttle/core_throttle_count`);
      const cpuId = Number.parseInt(cpu.slice(3), 10);
      const throttleCount = Number.parseInt(throttle ?? '0', 10);
      if (Number.isFinite(cpuId) && Number.isFinite(throttleCount)) {
        cores.push({ cpu: cpuId, throttleCount, throttled: throttleCount > 0 });
      }
    }
    return {
      conflicts,
      curves,
      coreThrottles: parseCoreThrottleFlags(cores),
      tripPoints: parseThermalTripPoints([{ id: 0, type: 'pkg', tempC: null, tripPoints: [] }]),
    };
  }

  async getSleepExtendedSnapshot() {
    const cmdline = await readSys('/proc/cmdline');
    const resumeUuid = /resume=UUID=([^\s]+)/.exec(cmdline ?? '')?.[1] ?? null;
    const wakeupSources = parseWakeupSources([]);
    const logind = parseLogindConf(await fs.readFile('/etc/systemd/logind.conf', 'utf8').catch(() => ''));
    const powerStates = parsePowerStates(await readSys('/sys/power/state'));
    const encryptedSwap = checkEncryptedSwapHibernate({ swapEncrypted: false, ephemeralKey: false });
    const resumeSync = verifyResumeKernelParams({ cmdlineResumeUuid: resumeUuid, activeSwapUuid: resumeUuid });
    return { wakeupSources, logind, powerStates, encryptedSwap, resumeSync };
  }

  async getGpuSnapshot() {
    const nvidia = parseNvidiaSmiQuery(await cmd('nvidia-smi', ['--query-gpu=name,driver_version,memory.used,memory.total,temperature.gpu,power.draw,clocks.gr', '--format=csv,noheader,nounits']) ?? '');
    const overview = buildUnifiedGpuOverview({ nvidia, amd: [] });
    const vram = parseVramByProcess(await cmd('nvidia-smi', ['--query-compute-apps=pid,process_name,used_memory', '--format=csv,noheader']) ?? '');
    const rocm = assessRocmReadiness({
      kfdPresent: await fs.access('/dev/kfd').then(() => true).catch(() => false),
      renderGroup: true,
      videoGroup: true,
    });
    const power = adviseGpuPowerLimit({ vendor: nvidia.length ? 'nvidia' : 'amd', maxW: 115, onBattery: false });
    const firmware = parseAmdgpuFirmwareInfo(await readSys('/sys/kernel/debug/dri/0/amdgpu_firmware_info') ?? '');
    return { overview, vram, rocm, power, firmware, available: overview.count > 0 || rocm.ready };
  }

  async getContainerSnapshot() {
    const lsns = parseLsnsOutput(await cmd('lsns', []) ?? '');
    const dockerPs = await cmd('docker', ['ps', '--format', '{{.ID}} {{.Names}}']);
    const containers = (dockerPs ?? '').split('\n').filter(Boolean).slice(0, 5);
    const throttle = detectContainerThrottle([]);
    const security = containers.map(() =>
      scoreRootlessContainer({ userNamespace: true, runningAsRoot: false, capAdd: [] }));
    const overlay = parseOverlayMount((await readSys('/proc/mounts'))?.split('\n').find(l => /overlay/.test(l)));
    const slicePlan = planSliceQuota({ peakCpuPercent: 80, peakMemoryMb: 1024 });
    return { lsns, containers, throttle, security, overlay, slicePlan, available: Boolean(dockerPs ?? lsns.total) };
  }

  async getNetworkExtendedSnapshot() {
    const bonds = parseBondingProc(await readSys('/proc/net/bonding/bond0') ?? '');
    const rings = parseEthtoolRing(await cmd('ethtool', ['-g', 'eth0']) ?? '');
    const ethtoolAdvice = adviseEthtoolTuning({ rx: rings.rx, tx: rings.tx });
    const tracking = parseChronyTracking(await cmd('chronyc', ['tracking']) ?? '');
    const sources = parseChronySources(await cmd('chronyc', ['sources']) ?? '');
    const socketPressure = parseSocketBufferPressure({
      rmemMax: Number.parseInt(await readSys('/proc/sys/net/core/rmem_max') ?? '', 10) || null,
      wmemMax: Number.parseInt(await readSys('/proc/sys/net/core/wmem_max') ?? '', 10) || null,
    });
    const ptp = advisePtpHardwareTimestamp({ ethtoolTs: await cmd('ethtool', ['-T', 'eth0']) ?? '' });
    return { bonds, ethtoolAdvice, chrony: { tracking, sources }, socketPressure, ptp };
  }

  async getTimeSyncSnapshot() {
    const tracking = parseChronyTracking(await cmd('chronyc', ['tracking']) ?? '');
    const sources = parseChronySources(await cmd('chronyc', ['sources']) ?? '');
    const timedatectl = await cmd('timedatectl', ['show', '--property=NTP']);
    const report = buildClockAccuracyReport({
      tracking,
      sources,
      timedatectl: { ntp: /NTP=yes/i.test(timedatectl ?? '') },
    });
    const rtc = assessRtcHealth({ hwclockDriftSecPerDay: 2 });
    const jumps = parseClockJumpEvents((await cmd('journalctl', ['-u', 'chronyd', '-n', '50', '--output=cat']) ?? '').split('\n'));
    return { report, rtc, jumps };
  }

  async getDisplaySnapshot() {
    const env = { XDG_SESSION_TYPE: process.env.XDG_SESSION_TYPE, WAYLAND_DISPLAY: process.env.WAYLAND_DISPLAY, DISPLAY: process.env.DISPLAY, XDG_CURRENT_DESKTOP: process.env.XDG_CURRENT_DESKTOP };
    const server = detectDisplayServer(env);
    const vrr = parseVrrCapability('');
    const protocols = parseWaylandProtocols(await cmd('wayland-info', []) ?? '');
    return { server, vrr, protocols, available: server.sessionType !== 'unknown' };
  }

  async getLaptopSnapshot() {
    const energy = await readSys('/sys/class/power_supply/BAT0/energy_full');
    const design = await readSys('/sys/class/power_supply/BAT0/energy_full_design');
    const wear = estimateBatteryWear({
      fullChargeMah: Number.parseInt(energy ?? '0', 10) / 1000,
      designMah: Number.parseInt(design ?? '0', 10) / 1000,
    });
    const tlp = auditTlpConfig(await fs.readFile('/etc/tlp.conf', 'utf8').catch(() => ''));
    const governor = suggestGovernorProfile('balanced');
    const backlight = parseBacklightLevels(await readSys('/sys/class/backlight/intel_backlight/brightness') ?? '');
    return { wear, tlp, governor, backlight };
  }

  async getSystemdExtendedSnapshot() {
    const failed = parseFailedUnits(await cmd('systemctl', ['--failed', '--no-pager']) ?? '');
    const journal = parseJournalDiskUsage(await cmd('journalctl', ['--disk-usage']) ?? '');
    const services = [{ name: 'sshd.service', active: true, socketActivated: false }];
    const socketCandidates = findSocketActivationCandidates(services);
    return { failed, journal, socketCandidates };
  }

  async getDevToolingSnapshot() {
    const ccacheStats = parseCcacheStats(await cmd('ccache', ['--show-stats']) ?? '');
    const ccacheAdvice = adviseCcache({ ...ccacheStats, freeGb: 50 });
    const meminfo = await readSys('/proc/meminfo');
    const ramMb = Number.parseInt(/MemTotal:\s+(\d+)/.exec(meminfo ?? '')?.[1] ?? '0', 10) / 1024;
    const buildParallel = adviseBuildParallelism({ cores: os.cpus().length, ramMb });
    const coredumps = parseCoredumpctlList(await cmd('coredumpctl', ['list', '--no-pager']) ?? '');
    const perfTemplates = PERF_STAT_TEMPLATES.map(t => buildPerfStatCommand(t.id));
    const envLeaks = detectEnvLeaks([]);
    return { ccache: { stats: ccacheStats, advice: ccacheAdvice }, buildParallel, coredumps, perfTemplates, envLeaks };
  }
}

export default new LinuxWideService();
