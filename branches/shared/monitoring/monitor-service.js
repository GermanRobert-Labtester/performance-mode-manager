// Monitoring layer: read-only system observation. Nothing in this file
// mutates host state — see ../tuning/tuning-service.js for that.
import { execFileAsync } from '../exec.js';
import fs from 'fs/promises';
import os from 'os';
import { SAFE_SERVICES } from '../tuning/core-profiles.js';
import { isKillableProcessName } from '../tuning/process-policy.js';
import { assertSafeSystemPath, sanitizeProcessCommand } from '../safe-path.js';
import { atIndex } from '../safe-iter.js';
import {
  LruCache, registerCache, topK, uniqueBy, internString, onCacheInvalidate
} from '../perf/index.js';
import { computeGpuBusyPercents, estimateProcessPower } from './process-power-estimate.js';
import { warn as logWarn } from '../log.js';

const SAFE_SERVICE_NAMES = new Set(Object.keys(SAFE_SERVICES));
// 2s TTL balances freshness against ps cost on busy systems; polls every 2s
// share one sample instead of spawning concurrent process listings.
const PROCESS_SAMPLE_TTL_MS = 2000;
const MAX_PROCESS_LINES = 1500;
const MAX_CACHED_PROCESSES = 400;
const SERVICES_TTL_MS = 3000;
const CPU_DETAILS_TTL_MS = 4000;
const DISKS_TTL_MS = 5000;
const SYSINFO_TTL_MS = 5 * 60 * 1000;
// Matches /proc/<pid>/fdinfo's documented DRM client accounting fields.
const DRM_ENGINE_PATTERN = /^drm-engine-(gfx|compute):\s+(\d+)/;

// One below the -20 nice floor, so real-time processes sort ahead of even the
// most favourably niced ordinary process — which is exactly how the kernel
// treats them.
export const REALTIME_NICE = -21;

async function readSysFile(filePath) {
  const safePath = assertSafeSystemPath(filePath, { forWrite: false });
  return (await fs.readFile(safePath, 'utf8')).trim();
}

async function settleReaders(readers, fallback, label) {
  const results = await Promise.allSettled(readers.map(reader => reader()));
  return results.map((result, index) => {
    if (result.status === 'fulfilled') return result.value;
    logWarn(`${label} reader ${index} failed:`, result.reason);
    return typeof fallback === 'function' ? fallback(index, result.reason) : fallback;
  });
}

export class MonitorService {
  constructor() {
    // Stats are read straight from /proc and /sys instead of spawning shell
    // pipelines (`top -bn1` alone cost ~250ms per poll). CPU usage needs two
    // samples, so the previous one is kept between calls; the sensor paths
    // below are discovered once and cached.
    this.lastCpuSample = null;
    this.lastPerCoreSample = null;
    this.tempZonePath = undefined;   // undefined = not probed, null = unavailable
    this.raplPath = undefined;       // undefined = not probed, null = unavailable
    this.lastRaplSample = null;      // { energyUj, timestamp } for package-power delta
    this.lastRaplPower = 0;
    this.gpuSource = undefined;      // { kind: 'nvidia' } | { kind: 'amd', path } | null
    this.gpuPowerPath = undefined;   // undefined = not probed, null = unavailable
    this.lastGpuProcessSample = null; // { engineNs: {[pid]: number}, timestamp } for per-process GPU busy% deltas
    this.netInterface = undefined;   // undefined = not probed, null = unavailable
    this.lastNetProbe = 0;
    this.lastNetSample = null;       // { rx, tx, timestamp } for throughput deltas
    this.processSampleCache = null;
    this.processSampleCachedAt = 0;
    this.processSampleInflight = null;

    // Layered LRU caches for semi-static system data (services, disks, CPU).
    this.servicesCache = registerCache('monitor:services', new LruCache({ max: 2, ttlMs: SERVICES_TTL_MS, name: 'services' }));
    this.cpuDetailsCache = registerCache('monitor:cpu-details', new LruCache({ max: 2, ttlMs: CPU_DETAILS_TTL_MS, name: 'cpu-details' }));
    this.disksCache = registerCache('monitor:disks', new LruCache({ max: 2, ttlMs: DISKS_TTL_MS, name: 'disks' }));
    this.sysInfoCache = registerCache('monitor:sysinfo', new LruCache({ max: 2, ttlMs: SYSINFO_TTL_MS, name: 'sysinfo' }));
    this.processesListCache = registerCache('monitor:processes-list', new LruCache({ max: 2, ttlMs: PROCESS_SAMPLE_TTL_MS, name: 'processes-list' }));

    this.unsubscribeInvalidate = onCacheInvalidate((scope) => {
      if (scope === '*' || scope === 'processes' || scope === 'services' || scope === 'system') {
        this.invalidate(scope);
      }
    });
  }

  invalidate(scope = '*') {
    if (scope === '*' || scope === 'processes') {
      this.clearProcessCache();
      this.processesListCache.clear();
    }
    if (scope === '*' || scope === 'services') this.servicesCache.clear();
    if (scope === '*' || scope === 'system') {
      this.cpuDetailsCache.clear();
      this.disksCache.clear();
      // sysinfo is very static — only wipe on full invalidation
      if (scope === '*') this.sysInfoCache.clear();
    }
  }

  getCacheStats() {
    return {
      services: this.servicesCache.stats(),
      cpuDetails: this.cpuDetailsCache.stats(),
      disks: this.disksCache.stats(),
      sysInfo: this.sysInfoCache.stats(),
      processesList: this.processesListCache.stats(),
      processSampleAgeMs: this.processSampleCachedAt
        ? Date.now() - this.processSampleCachedAt
        : null
    };
  }

  async getServices() {
    return this.servicesCache.getOrSet('all', () => this.readServices());
  }

  async readServices() {
    // list-unit-files includes installed-but-unloaded services, unlike
    // list-units. That makes inactive services visible and startable in the UI.
    const { stdout: filesOut } = await execFileAsync('systemctl', [
      'list-unit-files', '--type=service', '--no-pager', '--no-legend'
    ], { maxBuffer: 4 * 1024 * 1024 });
    const units = filesOut.trim().split('\n')
      .map(line => {
        const parts = line.trim().split(/\s+/);
        return atIndex(parts, 0, '');
      })
      .filter(unit => typeof unit === 'string' && unit.endsWith('.service'))
      .filter(unit => SAFE_SERVICE_NAMES.has(unit.slice(0, -'.service'.length)));
    if (units.length === 0) return [];

    const { stdout: showOut } = await execFileAsync('systemctl', [
      'show', '--no-pager', '--property=Id,Description,ActiveState,SubState', ...units
    ], { maxBuffer: 4 * 1024 * 1024 });
    return showOut.trim().split(/\n\s*\n/).map(block => {
      if (!block || typeof block !== 'string') return null;
      const properties = Object.fromEntries(block.split('\n').map(line => {
        const separator = line.indexOf('=');
        return separator < 0 ? [line, ''] : [line.slice(0, separator), line.slice(separator + 1)];
      }));
      const name = properties.Id?.replace(/\.service$/, '');
      if (!name || !SAFE_SERVICE_NAMES.has(name)) return null;
      return {
        name: internString(name),
        description: properties.Description || name,
        active: properties.ActiveState === 'active' && properties.SubState === 'running',
        safe: SAFE_SERVICES[name]?.safe ?? true,
      };
    }).filter(Boolean);
  }

  async sampleProcesses() {
    const now = Date.now();
    if (this.processSampleCache && now - this.processSampleCachedAt < PROCESS_SAMPLE_TTL_MS) {
      return this.processSampleCache;
    }
    if (this.processSampleInflight) return this.processSampleInflight;

    this.processSampleInflight = this.readProcessSample()
      .then(sample => {
        // Cap retained sample size so a pathological host cannot pin multi-MB
        // process tables in the renderer process indefinitely.
        this.processSampleCache = Array.isArray(sample)
          ? sample.slice(0, MAX_CACHED_PROCESSES)
          : [];
        this.processSampleCachedAt = Date.now();
        return this.processSampleCache;
      })
      .catch(error => {
        this.processSampleCache = null;
        this.processSampleCachedAt = 0;
        throw error;
      })
      .finally(() => {
        this.processSampleInflight = null;
      });
    return this.processSampleInflight;
  }

  clearProcessCache() {
    this.processSampleCache = null;
    this.processSampleCachedAt = 0;
    this.processSampleInflight = null;
  }

  async readProcessSample() {
    const { stdout } = await execFileAsync('ps', [
      '-eo', 'pid,user,pri,ni,pcpu,pmem,rss,stat,args', '--no-headers'
    ], { maxBuffer: 4 * 1024 * 1024 });

    // Parse line-by-line without materializing intermediate arrays for garbage
    // rows. Cap line count so pathological process tables cannot exhaust memory.
    const processes = [];
    let lines = 0;
    for (const line of stdout.split('\n')) {
      if (lines >= MAX_PROCESS_LINES) break;
      const trimmed = line.trim();
      if (!trimmed) continue;
      lines += 1;

      const parts = trimmed.split(/\s+/);
      if (parts.length < 8) continue;

      // Real-time processes (SCHED_FIFO/RR — compositors, audio) are off the
      // nice scale entirely and ps prints "-" for them. They outrank every
      // niced process, so they get a sentinel below the -20 floor rather than
      // a NaN that would poison the sort and render as "NaN".
      const pid = parseInt(parts[0], 10);
      if (!Number.isFinite(pid) || pid <= 0) continue;
      const niceRaw = parseInt(parts[3], 10);
      const realtime = !Number.isFinite(niceRaw);
      const cpu = parseFloat(parts[4]);
      const mem = parseFloat(parts[5]);
      const rssKb = parseInt(parts[6], 10);
      if (!Number.isFinite(cpu) || !Number.isFinite(mem)) continue;
      const rss = Number.isFinite(rssKb) ? rssKb * 1024 : 0;
      // Kernel threads sit at nice -20 with no resident memory, so leaving them
      // in would fill the priority ranking with kworkers the user can neither
      // interpret nor kill. A zero RSS is the reliable tell for them (it also
      // drops zombies, which are equally unactionable).
      if (rss <= 0) continue;

      const command = internString(sanitizeProcessCommand(parts.slice(8).join(' ') || '?'));
      const user = internString(sanitizeProcessCommand(parts[1] || '?', 64));
      const state = internString(sanitizeProcessCommand(parts[7] || '?', 16));
      const priority = parseInt(parts[2], 10);
      const nice = realtime ? REALTIME_NICE : niceRaw;
      if (!Number.isFinite(nice)) continue;

      processes.push({
        pid,
        user,
        priority: Number.isFinite(priority) ? priority : 0,
        nice,
        realtime,
        cpu,
        mem,
        rss,
        state,
        name: command,
        killable: pid > 1
          && pid !== process.pid
          && isKillableProcessName(command),
      });
    }
    return processes;
  }

  async getProcesses() {
    try {
      return await this.processesListCache.getOrSet('top50', async () => {
        const all = await this.sampleProcesses();
        // Early filter then top-K by CPU — avoids sorting the full table.
        const interesting = [];
        for (const p of all) {
          if (p.cpu > 0.1 || p.rss > 10 * 1024 * 1024) interesting.push(p);
        }
        return topK(interesting, (a, b) => b.cpu - a.cpu, 50);
      });
    } catch (e) {
      logWarn('Error getting processes:', e);
      return [];
    }
  }

  async getSystemStats() {
    try {
      const [cpu, ram, gpu, power, temp] = await settleReaders([
        () => this.readCpuUsage(),
        () => this.readRamUsage(),
        () => this.readGpuUsage(),
        () => this.readPowerDraw(),
        () => this.readTemperature()
      ], 0, 'getSystemStats');
      return {
        cpu: Number.isFinite(cpu) ? cpu : 0,
        ram: Number.isFinite(ram) ? ram : 0,
        gpu: Number.isFinite(gpu) ? gpu : 0,
        power: Number.isFinite(power) ? power : 0,
        temp: Number.isFinite(temp) ? temp : 0,
        timestamp: Date.now()
      };
    } catch (error) {
      logWarn('getSystemStats failed:', error);
      return { cpu: 0, ram: 0, gpu: 0, power: 0, temp: 0, timestamp: Date.now() };
    }
  }

  async getExtendedStats() {
    try {
      const [perCoreCpu, network, uptime, loadAvg,
             cpuDetails, memDetails, allDisks, battery, topProcesses, sysInfo] = await settleReaders([
        () => this.readPerCoreCpuUsage(),
        () => this.readNetworkThroughput(),
        () => this.readUptime(),
        () => this.readLoadAverage(),
        () => this.readCpuDetails(),
        () => this.readMemDetails(),
        () => this.readAllDisks(),
        () => this.readBattery(),
        () => this.readTopProcesses(),
        () => this.readSysInfo()
      ], (index) => {
        if (index === 0) return [];
        if (index === 1) return { rxBytesPerSec: 0, txBytesPerSec: 0 };
        if (index === 2) return 0;
        if (index === 3) return { one: 0, five: 0, fifteen: 0 };
        if (index === 5) return null;
        if (index === 6) return [];
        if (index === 8) return [];
        if (index === 9) return {};
        return null;
      }, 'getExtendedStats');

      const disks = Array.isArray(allDisks) ? allDisks.filter(entry => entry && typeof entry === 'object') : [];
      const rootDisk = disks.find(entry => entry.target === '/');
      let disk = null;
      if (rootDisk) {
        disk = {
          usedPercent: rootDisk.usedPercent,
          total: rootDisk.sizeBytes,
          used: rootDisk.usedBytes
        };
      } else {
        try {
          disk = await this.readDiskUsage();
        } catch (error) {
          logWarn('Root disk fallback failed:', error);
          disk = null;
        }
      }
      return {
        perCoreCpu: Array.isArray(perCoreCpu) ? perCoreCpu : [],
        disk,
        network: network ?? { rxBytesPerSec: 0, txBytesPerSec: 0 },
        uptime: Number.isFinite(uptime) ? uptime : 0,
        loadAvg: loadAvg ?? { one: 0, five: 0, fifteen: 0 },
        cpuDetails: cpuDetails ?? {},
        memDetails,
        allDisks: disks,
        battery,
        topProcesses: Array.isArray(topProcesses) ? topProcesses : [],
        sysInfo: sysInfo ?? {},
        timestamp: Date.now()
      };
    } catch (error) {
      logWarn('getExtendedStats failed:', error);
      return {
        perCoreCpu: [],
        disk: null,
        network: { rxBytesPerSec: 0, txBytesPerSec: 0 },
        uptime: 0,
        loadAvg: { one: 0, five: 0, fifteen: 0 },
        cpuDetails: {},
        memDetails: null,
        allDisks: [],
        battery: null,
        topProcesses: [],
        sysInfo: {},
        timestamp: Date.now()
      };
    }
  }

  async readCpuDetails() {
    // Memoize for a few seconds — governor/freq don't need sub-second refresh.
    return this.cpuDetailsCache.getOrSet('cpu0', () => this.readCpuDetailsUncached());
  }

  async readCpuDetailsUncached() {
    const result = {
      governor: null, curFreqMhz: null, minFreqMhz: null, maxFreqMhz: null,
      turbo: null, modelName: null, coreCount: null,
      epp: null, eppAvailable: [],
    };
    try {
      // Batch cpufreq reads in parallel to cut serial sysfs latency.
      const [governor, curStr, minStr, maxStr, noTurboStr, boostStr, eppStr, eppAvailStr] = await Promise.all([
        readSysFile('/sys/devices/system/cpu/cpu0/cpufreq/scaling_governor').catch(() => null),
        readSysFile('/sys/devices/system/cpu/cpu0/cpufreq/scaling_cur_freq').catch(() => null),
        readSysFile('/sys/devices/system/cpu/cpu0/cpufreq/scaling_min_freq').catch(() => null),
        readSysFile('/sys/devices/system/cpu/cpu0/cpufreq/scaling_max_freq').catch(() => null),
        readSysFile('/sys/devices/system/cpu/intel_pstate/no_turbo').catch(() => null),
        readSysFile('/sys/devices/system/cpu/cpufreq/boost').catch(() => null),
        readSysFile('/sys/devices/system/cpu/cpu0/cpufreq/energy_performance_preference').catch(() => null),
        readSysFile('/sys/devices/system/cpu/cpu0/cpufreq/energy_performance_preference_available').catch(() => null),
      ]);
      if (governor) result.governor = internString(governor);
      const cur = parseInt(curStr || '', 10);
      const min = parseInt(minStr || '', 10);
      const max = parseInt(maxStr || '', 10);
      if (cur > 0) result.curFreqMhz = Math.round(cur / 1000);
      if (min > 0) result.minFreqMhz = Math.round(min / 1000);
      if (max > 0) result.maxFreqMhz = Math.round(max / 1000);
      if (noTurboStr != null) {
        result.turbo = parseInt(noTurboStr, 10) === 0;
      } else if (boostStr != null) {
        result.turbo = parseInt(boostStr, 10) === 1;
      }
      if (eppStr) result.epp = internString(eppStr);
      if (eppAvailStr) {
        result.eppAvailable = eppAvailStr.trim().split(/\s+/).filter(Boolean);
      }

      // CPU model and core count come from os.cpus(), NOT from parsing
      // /proc/cpuinfo.
      //
      // procfs files report st_size = 0 because their contents are generated on
      // read, and under Electron a read of one stops after the first 4KB page.
      // /proc/stat and /proc/meminfo are small enough to survive that, but
      // /proc/cpuinfo is ~19KB on a 12-thread machine, so parsing it there
      // counted only the first 2 processors and reported a 12-thread CPU as
      // having 2 cores. os.cpus() is the supported API and is correct in both
      // Node and Electron.
      const cpus = os.cpus();
      if (cpus.length > 0) {
        result.coreCount = cpus.length;
        result.modelName = cpus[0].model?.trim() || null;
      }
    } catch (e) { /* outer guard */ }
    return result;
  }

  async readMemDetails() {
    try {
      const meminfo = await readSysFile('/proc/meminfo');
      const parseKb = key => {
        const m = new RegExp(`${key}:\\s+(\\d+)`).exec(meminfo);
        return m ? parseInt(m[1], 10) * 1024 : 0;
      };
      const total     = parseKb('MemTotal');
      const free      = parseKb('MemFree');
      const available = parseKb('MemAvailable');
      const buffers   = parseKb('Buffers');
      const cached    = parseKb('Cached') + parseKb('SReclaimable') - parseKb('Shmem');
      const used      = total - free - buffers - Math.max(0, cached);
      const swapTotal = parseKb('SwapTotal');
      const swapFree  = parseKb('SwapFree');
      const swapUsed  = swapTotal - swapFree;
      return { total, free, available, buffers, cached: Math.max(0, cached), used: Math.max(0, used), swapTotal, swapFree, swapUsed };
    } catch (e) {
      return null;
    }
  }

  async readAllDisks() {
    return this.disksCache.getOrSet('all', () => this.readAllDisksUncached());
  }

  async readAllDisksUncached() {
    try {
      const { stdout } = await execFileAsync('df', ['-B1', '--output=source,target,size,used,avail,pcent'], { maxBuffer: 4 * 1024 * 1024 });
      const lines = stdout.trim().split('\n').slice(1); // skip header
      if (!Array.isArray(lines) || lines.length === 0) return [];
      return lines
        .map(line => {
          const parts = line.trim().split(/\s+/);
          if (parts.length < 6) return null;
          const source = atIndex(parts, 0, '');
          const target = atIndex(parts, 1, '');
          const size = atIndex(parts, 2, '');
          const used = atIndex(parts, 3, '');
          const avail = atIndex(parts, 4, '');
          // Skip pseudo/virtual filesystems
          if (!source || !target) return null;
          if (source.startsWith('tmpfs') || source.startsWith('devtmpfs') ||
              source.startsWith('udev') || source.startsWith('none') ||
              target.startsWith('/proc') || target.startsWith('/sys') ||
              target.startsWith('/dev/') || target.startsWith('/run')) return null;
          const sizeN = parseInt(size, 10);
          const usedN = parseInt(used, 10);
          const availN = parseInt(avail, 10);
          if (!Number.isFinite(sizeN) || sizeN <= 0 || !Number.isFinite(usedN)) return null;
          return {
            source: internString(sanitizeProcessCommand(source, 128)),
            target: internString(sanitizeProcessCommand(target, 256)),
            sizeBytes: sizeN,
            usedBytes: usedN,
            availBytes: Number.isFinite(availN) ? availN : 0,
            usedPercent: Math.min(100, Math.max(0, (usedN / sizeN) * 100))
          };
        })
        .filter(Boolean);
    } catch (e) {
      return [];
    }
  }

  async readBattery() {
    try {
      const supplies = await fs.readdir('/sys/class/power_supply');
      const batteries = [];
      for (const supply of supplies) {
        if (!supply.startsWith('BAT')) continue;
        const base = `/sys/class/power_supply/${supply}`;
        const readField = async field => {
          try { return await readSysFile(`${base}/${field}`); } catch (e) { return null; }
        };
        const status  = await readField('status');  // Charging / Discharging / Full / Unknown
        const capStr  = await readField('capacity'); // 0–100
        const energyNow  = parseInt(await readField('energy_now') || '0', 10);
        const energyFull = parseInt(await readField('energy_full') || '0', 10);
        const powerUw = await this.readSupplyPowerMicrowatts(base);

        const capacity = capStr ? parseInt(capStr, 10) : (energyFull > 0 ? Math.round((energyNow / energyFull) * 100) : null);
        batteries.push({ name: supply, status: status || 'Unknown', capacity, energyNow, energyFull, powerUw });
      }
      if (batteries.length === 0) return null;

      const weighted = batteries.filter(battery => battery.energyFull > 0 && battery.capacity != null);
      const capacities = batteries.map(battery => battery.capacity).filter(Number.isFinite);
      const totalFull = weighted.reduce((sum, battery) => sum + battery.energyFull, 0);
      const capacity = totalFull > 0
        ? Math.round(weighted.reduce((sum, battery) => sum + battery.capacity * battery.energyFull, 0) / totalFull)
        : capacities.length ? Math.round(capacities.reduce((sum, value) => sum + value, 0) / capacities.length) : null;
      const status = batteries.some(battery => battery.status === 'Discharging') ? 'Discharging'
        : batteries.some(battery => battery.status === 'Charging') ? 'Charging'
        : batteries.every(battery => battery.status === 'Full') ? 'Full' : 'Unknown';
      const totalPowerUw = batteries.reduce((sum, battery) => sum + Math.max(0, battery.powerUw), 0);
      const totalNow = batteries.reduce((sum, battery) => sum + Math.max(0, battery.energyNow), 0);
      let timeRemainingMin = null;
      if (totalPowerUw > 0 && weighted.length === batteries.length) {
        const energy = status === 'Charging' ? Math.max(0, totalFull - totalNow) : totalNow;
        timeRemainingMin = Math.round((energy / totalPowerUw) * 60);
      }
      return {
        name: batteries.map(battery => battery.name).join(' + '),
        status,
        capacity,
        timeRemainingMin,
        powerNowW: totalPowerUw > 0 ? totalPowerUw / 1e6 : null,
      };
    } catch (e) {
      return null;
    }
  }

  async readTopProcesses(limit = 25) {
    try {
      const all = await this.sampleProcesses();
      const candidates = [
        ...topK(all, (a, b) => b.cpu - a.cpu, limit),
        ...topK(all, (a, b) => b.rss - a.rss, limit),
        // Lower nice = more favourable scheduling, so ascending nice ranks the
        // highest-priority processes first; CPU breaks ties among the many at 0.
        ...topK(all, (a, b) => a.nice - b.nice || b.cpu - a.cpu, limit)
      ];
      return uniqueBy(candidates, proc => proc.pid);
    } catch (e) {
      return [];
    }
  }

  async readSysInfo() {
    return this.sysInfoCache.getOrSet('static', () => this.readSysInfoUncached());
  }

  async readSysInfoUncached() {
    const result = { hostname: null, kernel: null, arch: null, distro: null };
    // Parallel uname/hostname probes.
    const [hostnameR, kernelR, archR, osReleaseR] = await Promise.allSettled([
      execFileAsync('hostname', []),
      execFileAsync('uname', ['-r']),
      execFileAsync('uname', ['-m']),
      readSysFile('/etc/os-release')
    ]);
    if (hostnameR.status === 'fulfilled') result.hostname = hostnameR.value.stdout.trim();
    if (kernelR.status === 'fulfilled') result.kernel = kernelR.value.stdout.trim();
    if (archR.status === 'fulfilled') result.arch = archR.value.stdout.trim();
    if (osReleaseR.status === 'fulfilled') {
      const prettyName = /PRETTY_NAME="?([^"\n]+)"?/.exec(osReleaseR.value);
      if (prettyName) result.distro = prettyName[1].trim();
    }
    return Object.freeze(result);
  }

  parsePerCoreCpuLines(statContent) {
    const lines = statContent.split('\n').filter(l => /^cpu\d+ /.test(l));
    return lines.map(line => {
      const fields = line.trim().split(/\s+/).slice(1).map(Number);
      const idle = fields[3] + (fields[4] || 0);
      const total = fields.reduce((a, b) => a + (b || 0), 0);
      return { idle, total };
    });
  }

  async readPerCoreCpuUsage() {
    try {
      const statContent = await readSysFile('/proc/stat');
      const current = this.parsePerCoreCpuLines(statContent);
      const previous = this.lastPerCoreSample;
      this.lastPerCoreSample = current;

      if (!previous || previous.length !== current.length) {
        return current.map(() => 0);
      }
      return current.map((curr, i) => {
        const prev = previous[i];
        const totalDelta = curr.total - prev.total;
        if (totalDelta <= 0) return 0;
        const idleDelta = curr.idle - prev.idle;
        return Math.min(100, Math.max(0, (1 - idleDelta / totalDelta) * 100));
      });
    } catch (e) {
      return [];
    }
  }

  async readDiskUsage() {
    try {
      const { stdout } = await execFileAsync('df', ['-B1', '--output=size,used,avail', '/']);
      const line = stdout.trim().split('\n')[1];
      if (!line) return null;
      const [size, used] = line.trim().split(/\s+/).map(Number);
      if (!size) return null;
      return { usedPercent: Math.min(100, Math.max(0, (used / size) * 100)), total: size, used };
    } catch (e) {
      return null;
    }
  }

  async findNetInterface() {
    try {
      // Prefer the interface carrying the default route. Lifetime byte counts
      // can otherwise select a disconnected interface that happened to be busy
      // earlier in the boot.
      const routeContent = await readSysFile('/proc/net/route');
      for (const line of routeContent.split('\n').slice(1)) {
        const fields = line.trim().split(/\s+/);
        if (fields.length < 4 || fields[1] !== '00000000') continue;
        const flags = parseInt(fields[3], 16);
        if ((flags & 0x1) === 0) continue;
        const iface = fields[0];
        const state = await readSysFile(`/sys/class/net/${iface}/operstate`).catch(() => 'unknown');
        if (state !== 'down') return iface;
      }

      const netContent = await readSysFile('/proc/net/dev');
      const lines = netContent.split('\n').slice(2);
      let best = null;
      let bestBytes = -1;
      for (const line of lines) {
        const [ifaceRaw, rest] = line.split(':');
        if (!ifaceRaw || !rest) continue;
        const iface = ifaceRaw.trim();
        if (iface === 'lo' || !iface) continue;
        const state = await readSysFile(`/sys/class/net/${iface}/operstate`).catch(() => 'unknown');
        if (state === 'down') continue;
        const fields = rest.trim().split(/\s+/).map(Number);
        const rxBytes = fields[0] || 0;
        if (rxBytes > bestBytes) {
          bestBytes = rxBytes;
          best = iface;
        }
      }
      return best;
    } catch (e) {
      return null;
    }
  }

  async readNetworkThroughput(retry = true) {
    const probeTime = Date.now();
    if (this.netInterface === undefined || probeTime - this.lastNetProbe >= 10000) {
      const selectedInterface = await this.findNetInterface();
      this.lastNetProbe = probeTime;
      if (selectedInterface !== this.netInterface) this.lastNetSample = null;
      this.netInterface = selectedInterface;
    }
    if (!this.netInterface) return { rxBytesPerSec: 0, txBytesPerSec: 0 };
    try {
      const netContent = await readSysFile('/proc/net/dev');
      const line = netContent.split('\n').find(l => l.trim().startsWith(`${this.netInterface}:`));
      if (!line) {
        this.netInterface = undefined;
        this.lastNetProbe = 0;
        this.lastNetSample = null;
        return retry ? this.readNetworkThroughput(false) : { rxBytesPerSec: 0, txBytesPerSec: 0 };
      }
      const [, rest] = line.split(':');
      const fields = rest.trim().split(/\s+/).map(Number);
      const rx = fields[0] || 0;
      const tx = fields[8] || 0;
      const now = Date.now();

      const previous = this.lastNetSample;
      this.lastNetSample = { rx, tx, timestamp: now };
      if (!previous || rx < previous.rx || tx < previous.tx) {
        return { rxBytesPerSec: 0, txBytesPerSec: 0 };
      }

      const elapsedSec = (now - previous.timestamp) / 1000;
      if (elapsedSec <= 0) return { rxBytesPerSec: 0, txBytesPerSec: 0 };
      return {
        rxBytesPerSec: Math.max(0, (rx - previous.rx) / elapsedSec),
        txBytesPerSec: Math.max(0, (tx - previous.tx) / elapsedSec)
      };
    } catch (e) {
      return { rxBytesPerSec: 0, txBytesPerSec: 0 };
    }
  }

  async readUptime() {
    try {
      const content = await readSysFile('/proc/uptime');
      return parseFloat(content.split(' ')[0]) || 0;
    } catch (e) {
      return 0;
    }
  }

  async readLoadAverage() {
    try {
      const content = await readSysFile('/proc/loadavg');
      const [one, five, fifteen] = content.split(' ').slice(0, 3).map(Number);
      return { one: one || 0, five: five || 0, fifteen: fifteen || 0 };
    } catch (e) {
      return { one: 0, five: 0, fifteen: 0 };
    }
  }

  parseCpuLine(statContent) {
    // "cpu  user nice system idle iowait irq softirq steal ..."
    const fields = statContent.split('\n')[0].trim().split(/\s+/).slice(1).map(Number);
    const idle = fields[3] + (fields[4] || 0); // idle + iowait
    const total = fields.reduce((a, b) => a + (b || 0), 0);
    return { idle, total };
  }

  async readCpuUsage() {
    try {
      let current = this.parseCpuLine(await readSysFile('/proc/stat'));
      let previous = this.lastCpuSample;
      if (!previous) {
        // First call ever: take a short second sample so we can return a real
        // number instead of 0.
        previous = current;
        await new Promise(r => setTimeout(r, 150));
        current = this.parseCpuLine(await readSysFile('/proc/stat'));
      } else if (current.total <= previous.total) {
        // Called again before any jiffies elapsed — reuse the last reading
        // rather than blocking.
        return this.lastCpuPercent ?? 0;
      }
      this.lastCpuSample = current;
      const totalDelta = current.total - previous.total;
      if (totalDelta <= 0) return this.lastCpuPercent ?? 0;
      const idleDelta = current.idle - previous.idle;
      this.lastCpuPercent = Math.min(100, Math.max(0, (1 - idleDelta / totalDelta) * 100));
      return this.lastCpuPercent;
    } catch (e) {
      return 0;
    }
  }

  async readRamUsage() {
    try {
      const meminfo = await readSysFile('/proc/meminfo');
      const total = parseInt(/MemTotal:\s+(\d+)/.exec(meminfo)?.[1], 10);
      const available = parseInt(/MemAvailable:\s+(\d+)/.exec(meminfo)?.[1], 10);
      if (!total || Number.isNaN(available)) return 0;
      return Math.min(100, Math.max(0, (1 - available / total) * 100));
    } catch (e) {
      return 0;
    }
  }

  async findTempZone() {
    // Prefer the CPU package sensor; fall back to the hottest zone so we never
    // report a meaningless ambient sensor as "CPU temp".
    try {
      const zones = (await fs.readdir('/sys/class/thermal'))
        .filter(z => z.startsWith('thermal_zone'));
      let best = null;
      let hottest = null;
      for (const zone of zones) {
        const base = `/sys/class/thermal/${zone}`;
        try {
          const type = (await readSysFile(`${base}/type`)).toLowerCase();
          const temp = parseInt(await readSysFile(`${base}/temp`), 10);
          if (Number.isNaN(temp) || temp <= 0) continue;
          if (type.includes('pkg') || type.includes('cpu') || type.includes('tctl')) {
            best = `${base}/temp`;
            break;
          }
          if (!hottest || temp > hottest.temp) hottest = { path: `${base}/temp`, temp };
        } catch (e) { /* unreadable zone; skip */ }
      }
      return best || hottest?.path || null;
    } catch (e) {
      return null;
    }
  }

  async readTemperature() {
    if (this.tempZonePath === undefined) {
      this.tempZonePath = await this.findTempZone();
    }
    if (!this.tempZonePath) return 0;
    try {
      return parseInt(await readSysFile(this.tempZonePath), 10) / 1000;
    } catch (e) {
      // Sensor vanished (suspend/driver reload) — re-probe on the next call
      // instead of reporting 0 for the rest of the session.
      this.tempZonePath = undefined;
      return 0;
    }
  }

  async readSupplyPowerMicrowatts(basePath) {
    let uw = 0;
    try {
      uw = parseInt(await readSysFile(`${basePath}/power_now`), 10) || 0;
    } catch (e) { /* no power_now */ }
    if (uw > 0) return uw;

    try {
      const currentUa = parseInt(await readSysFile(`${basePath}/current_now`), 10) || 0;
      const voltageUv = parseInt(await readSysFile(`${basePath}/voltage_now`), 10) || 0;
      if (currentUa > 0 && voltageUv > 0) {
        uw = Math.round((currentUa * voltageUv) / 1e6);
      }
    } catch (e) { /* no current/voltage */ }
    return uw;
  }

  async readPowerFromSupplies() {
    try {
      const supplies = await fs.readdir('/sys/class/power_supply');
      let totalUw = 0;
      for (const supply of supplies) {
        const base = `/sys/class/power_supply/${supply}`;
        const type = await readSysFile(`${base}/type`).catch(() => '');
        const status = await readSysFile(`${base}/status`).catch(() => '');
        // Battery discharge rate approximates whole-system draw. Adapter and
        // charging-battery values overlap and must not be summed together.
        if (type !== 'Battery' || status !== 'Discharging') continue;
        totalUw += await this.readSupplyPowerMicrowatts(base);
      }
      return totalUw / 1e6;
    } catch (e) {
      return 0;
    }
  }

  async findRaplEnergyPath() {
    const preferred = [
      '/sys/devices/virtual/powercap/intel-rapl/intel-rapl:0/intel-rapl:0:0/energy_uj',
      '/sys/devices/virtual/powercap/intel-rapl/intel-rapl:0/energy_uj',
    ];
    for (const path of preferred) {
      try {
        await fs.access(path);
        return path;
      } catch (e) { /* try next */ }
    }
    try {
      const caps = await fs.readdir('/sys/devices/virtual/powercap');
      for (const cap of caps) {
        const path = `/sys/devices/virtual/powercap/${cap}/energy_uj`;
        try {
          await fs.access(path);
          return path;
        } catch (e) { /* not at this level */ }
      }
    } catch (e) { /* no powercap */ }
    return null;
  }

  async sampleRaplPowerWatts() {
    if (this.raplPath === undefined) {
      this.raplPath = await this.findRaplEnergyPath();
    }
    if (!this.raplPath) return 0;

    let energyUj;
    try {
      energyUj = parseInt(await readSysFile(this.raplPath), 10);
      if (!Number.isFinite(energyUj)) return this.lastRaplPower;
    } catch (e) {
      return this.lastRaplPower;
    }

    const now = Date.now();
    const previous = this.lastRaplSample;
    this.lastRaplSample = { energyUj, timestamp: now };

    if (!previous) {
      const firstUj = energyUj;
      const firstTime = now;
      await new Promise(r => setTimeout(r, 150));
      try {
        const secondUj = parseInt(await readSysFile(this.raplPath), 10);
        const secondTime = Date.now();
        this.lastRaplSample = { energyUj: secondUj, timestamp: secondTime };
        const deltaSec = (secondTime - firstTime) / 1000;
        if (deltaSec <= 0) return 0;
        const deltaUj = secondUj - firstUj;
        this.lastRaplPower = Math.max(0, (deltaUj / 1e6) / deltaSec);
        return this.lastRaplPower;
      } catch (e) {
        return 0;
      }
    }

    let deltaUj = energyUj - previous.energyUj;
    if (deltaUj < 0) deltaUj = 0; // counter wrapped or reset
    const deltaSec = (now - previous.timestamp) / 1000;
    if (deltaSec <= 0) return this.lastRaplPower;
    this.lastRaplPower = Math.max(0, (deltaUj / 1e6) / deltaSec);
    return this.lastRaplPower;
  }

  async readPowerFromHwmon() {
    try {
      const hwmons = (await fs.readdir('/sys/class/hwmon')).filter(name => name.startsWith('hwmon'));
      let maxUw = 0;
      for (const hwmon of hwmons) {
        const base = `/sys/class/hwmon/${hwmon}`;
        let entries;
        try {
          entries = await fs.readdir(base);
        } catch (e) {
          continue;
        }
        for (const entry of entries) {
          if (!/^power\d+_input$/.test(entry)) continue;
          try {
            const uw = parseInt(await readSysFile(`${base}/${entry}`), 10) || 0;
            if (uw > maxUw) maxUw = uw;
          } catch (e) { /* unreadable sensor */ }
        }
      }
      return maxUw / 1e6;
    } catch (e) {
      return 0;
    }
  }

  async readPowerDraw() {
    const supplyW = await this.readPowerFromSupplies();
    if (supplyW > 0) return supplyW;

    const raplW = await this.sampleRaplPowerWatts();
    if (raplW > 0) return raplW;

    return await this.readPowerFromHwmon();
  }

  async findGpuSource() {
    // NVIDIA exposes utilization through nvidia-smi; AMD/Intel expose sysfs
    // percentages. Keep every source so hybrid and multi-GPU systems report
    // the busiest device rather than whichever card happened to be first.
    const source = { nvidia: false, paths: [] };
    try {
      await execFileAsync('nvidia-smi', ['-L'], { timeout: 2000 });
      source.nvidia = true;
    } catch (e) { /* no NVIDIA driver */ }
    try {
      const cards = (await fs.readdir('/sys/class/drm')).filter(c => /^card\d+$/.test(c));
      for (const card of cards) {
        const gpuPath = `/sys/class/drm/${card}/device/gpu_busy_percent`;
        try {
          await fs.access(gpuPath);
          source.paths.push(gpuPath);
        } catch (e) { /* this card has no busy metric */ }
      }
    } catch (e) { }
    return source.nvidia || source.paths.length > 0 ? source : null;
  }

  async readGpuUsage() {
    if (this.gpuSource === undefined) {
      this.gpuSource = await this.findGpuSource();
    }
    if (!this.gpuSource) return 0;
    const values = [];
    if (this.gpuSource.nvidia) {
      try {
        const { stdout } = await execFileAsync('nvidia-smi', [
          '--query-gpu=utilization.gpu', '--format=csv,noheader,nounits'
        ], { timeout: 2000 });
        values.push(...stdout.trim().split('\n').map(Number).filter(Number.isFinite));
      } catch {
        this.gpuSource.nvidia = false;
      }
    }
    const survivingPaths = [];
    for (const gpuPath of this.gpuSource.paths) {
      try {
        const value = parseInt(await readSysFile(gpuPath), 10);
        if (Number.isFinite(value)) values.push(value);
        survivingPaths.push(gpuPath);
      } catch {
        // A hot-unplugged device is removed from the cache below.
      }
    }
    this.gpuSource.paths = survivingPaths;
    if (!this.gpuSource.nvidia && survivingPaths.length === 0) {
      // Hot-unplugged GPUs and restarted drivers should be re-probed rather
      // than remaining stuck at zero for the rest of the app session.
      this.gpuSource = undefined;
    }
    return values.length ? Math.max(...values) : 0;
  }

  async findGpuPowerPath() {
    // Mirrors findGpuSource(): AMD/Intel expose GPU-specific power via a
    // hwmon child of the DRM device node. Not every GPU has one.
    try {
      const cards = (await fs.readdir('/sys/class/drm')).filter(c => /^card\d+$/.test(c));
      for (const card of cards) {
        const hwmonBase = `/sys/class/drm/${card}/device/hwmon`;
        let hwmons;
        try {
          hwmons = await fs.readdir(hwmonBase);
        } catch (e) {
          continue;
        }
        for (const hwmon of hwmons) {
          const candidate = `${hwmonBase}/${hwmon}/power1_input`;
          try {
            await fs.access(candidate);
            return candidate;
          } catch (e) { /* this hwmon has no power1_input */ }
        }
      }
    } catch (e) { /* no drm class at all */ }
    return null;
  }

  async readGpuPowerWatts() {
    if (this.gpuPowerPath === undefined) {
      this.gpuPowerPath = await this.findGpuPowerPath();
    }
    if (!this.gpuPowerPath) return 0;
    try {
      const uw = parseInt(await readSysFile(this.gpuPowerPath), 10);
      return Number.isFinite(uw) ? uw / 1e6 : 0;
    } catch (e) {
      // Hot-unplugged/driver reload — re-probe next call rather than
      // sticking at 0 for the rest of the app session.
      this.gpuPowerPath = undefined;
      return 0;
    }
  }

  // Per-process GPU engine time from /proc/<pid>/fdinfo — the same source
  // nvtop/btop's GPU panels use. /proc/<pid>/fdinfo/<fd> is a plain
  // pseudo-file (not a symlink like /proc/<pid>/fd/<fd>), so it is not
  // caught by safe-path.js's PROC_ESCAPE guard, which specifically targets
  // the *fd* symlink directory.
  async sampleGpuEngineTimes(pids) {
    const result = {};
    await Promise.allSettled((pids ?? []).map(async pid => {
      const safePid = Number(pid);
      if (!Number.isSafeInteger(safePid) || safePid <= 0) return;
      const fdDir = `/proc/${safePid}/fdinfo`;
      let entries;
      try {
        entries = await fs.readdir(fdDir);
      } catch (e) {
        return; // process exited, or fdinfo not accessible (not our uid)
      }
      let totalNs = 0;
      let sawDrmClient = false;
      await Promise.allSettled(entries.map(async fd => {
        let content;
        try {
          content = await readSysFile(`${fdDir}/${fd}`);
        } catch (e) {
          return;
        }
        if (!content.includes('drm-driver:')) return;
        sawDrmClient = true;
        for (const line of content.split('\n')) {
          const match = DRM_ENGINE_PATTERN.exec(line);
          if (match) totalNs += parseInt(match[2], 10) || 0;
        }
      }));
      if (sawDrmClient) result[safePid] = totalNs;
    }));
    return result;
  }

  // Combines existing CPU%/power data with the new GPU engine sampling into
  // one ranked list. Scoped to getProcesses()'s existing top-50-by-CPU cache
  // rather than every system process, bounding the fdinfo I/O cost.
  async getProcessPower() {
    try {
      const [processes, totalPowerW, totalGpuPowerW] = await settleReaders([
        () => this.getProcesses(),
        () => this.readPowerDraw(),
        () => this.readGpuPowerWatts()
      ], (index) => index === 0 ? [] : 0, 'getProcessPower');

      const pids = processes.map(p => p.pid).filter(pid => Number.isSafeInteger(pid) && pid > 0);
      const currentSample = await this.sampleGpuEngineTimes(pids);
      const now = Date.now();

      let gpuBusyPercents = {};
      if (this.lastGpuProcessSample) {
        const deltaMs = now - this.lastGpuProcessSample.timestamp;
        gpuBusyPercents = computeGpuBusyPercents(this.lastGpuProcessSample.engineNs, currentSample, deltaMs);
      }
      this.lastGpuProcessSample = { engineNs: currentSample, timestamp: now };

      return estimateProcessPower({ processes, gpuBusyPercents, totalPowerW, totalGpuPowerW });
    } catch (error) {
      logWarn('getProcessPower failed:', error);
      return [];
    }
  }

  // Reads /proc/sys/vm/swappiness (0-100). Used by the Tuning layer's
  // TUNABLE_SETTINGS registry to report the current value of the
  // "swappiness" setting, and by Diagnosis's profile-drift and
  // swap-pressure rules.
  async readSwappiness() {
    try {
      const value = parseInt(await readSysFile('/proc/sys/vm/swappiness'), 10);
      return Number.isFinite(value) ? value : null;
    } catch (e) {
      return null;
    }
  }

  async readPageCluster() {
    try {
      const value = parseInt(await readSysFile('/proc/sys/vm/page-cluster'), 10);
      return Number.isFinite(value) ? value : null;
    } catch {
      return null;
    }
  }
}

export default new MonitorService();
