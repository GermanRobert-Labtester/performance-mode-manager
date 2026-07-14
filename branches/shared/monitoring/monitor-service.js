// Monitoring layer: read-only system observation. Nothing in this file
// mutates host state — see ../tuning/tuning-service.js for that.
import { execFile } from 'child_process';
import { promisify } from 'util';
import fs from 'fs/promises';
import os from 'os';
import { SAFE_SERVICES } from '../tuning/core-profiles.js';

const execFileAsync = promisify(execFile);
const SAFE_SERVICE_NAMES = new Set(Object.keys(SAFE_SERVICES));

// One below the -20 nice floor, so real-time processes sort ahead of even the
// most favourably niced ordinary process — which is exactly how the kernel
// treats them.
export const REALTIME_NICE = -21;

async function readSysFile(path) {
  return (await fs.readFile(path, 'utf8')).trim();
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
    this.netInterface = undefined;   // undefined = not probed, null = unavailable
    this.lastNetSample = null;       // { rx, tx, timestamp } for throughput deltas
  }

  async getServices() {
    try {
      const { stdout } = await execFileAsync('systemctl', [
        'list-units', '--type=service', '--all', '--no-pager', '--output=json'
      ]);
      const allServices = JSON.parse(stdout);
      return allServices
        .filter(s => SAFE_SERVICE_NAMES.has(s.unit.replace('.service', '')))
        .map(s => {
          const name = s.unit.replace('.service', '');
          return {
            name,
            description: s.description,
            active: s.active === 'active' && s.sub === 'running',
            safe: SAFE_SERVICES[name]?.safe ?? true
          };
        });
    } catch (e) {
      console.error('Error getting services:', e);
      return [];
    }
  }

  async sampleProcesses() {
    const { stdout } = await execFileAsync('ps', [
      '-eo', 'pid,user,pri,ni,pcpu,pmem,rss,stat,args', '--no-headers'
    ], { maxBuffer: 8 * 1024 * 1024 });

    return stdout.trim().split('\n')
      .map(line => {
        const parts = line.trim().split(/\s+/);
        // Real-time processes (SCHED_FIFO/RR — compositors, audio) are off the
        // nice scale entirely and ps prints "-" for them. They outrank every
        // niced process, so they get a sentinel below the -20 floor rather than
        // a NaN that would poison the sort and render as "NaN".
        const nice = parseInt(parts[3], 10);
        const realtime = !Number.isFinite(nice);

        return {
          pid:      parseInt(parts[0], 10),
          user:     parts[1],
          priority: parseInt(parts[2], 10),
          nice:     realtime ? REALTIME_NICE : nice,
          realtime,
          cpu:      parseFloat(parts[4]),
          mem:      parseFloat(parts[5]),
          rss:      parseInt(parts[6], 10) * 1024,
          state:    parts[7] || '?',
          name:     parts.slice(8).join(' ') || '?'
        };
      })
      // Kernel threads sit at nice -20 with no resident memory, so leaving them
      // in would fill the priority ranking with kworkers the user can neither
      // interpret nor kill. A zero RSS is the reliable tell for them (it also
      // drops zombies, which are equally unactionable).
      .filter(p => Number.isFinite(p.pid) && Number.isFinite(p.cpu) && p.rss > 0);
  }

  async getProcesses() {
    try {
      const all = await this.sampleProcesses();
      return all
        .filter(p => p.cpu > 0.1 || p.rss > 10 * 1024 * 1024)
        .sort((a, b) => b.cpu - a.cpu)
        .slice(0, 50);
    } catch (e) {
      console.error('Error getting processes:', e);
      return [];
    }
  }

  async getSystemStats() {
    const [cpu, ram, gpu, power, temp] = await Promise.all([
      this.readCpuUsage(),
      this.readRamUsage(),
      this.readGpuUsage(),
      this.readPowerDraw(),
      this.readTemperature()
    ]);
    return { cpu, ram, gpu, power, temp, timestamp: Date.now() };
  }

  async getExtendedStats() {
    const [perCoreCpu, disk, network, uptime, loadAvg,
           cpuDetails, memDetails, allDisks, battery, topProcesses, sysInfo] = await Promise.all([
      this.readPerCoreCpuUsage(),
      this.readDiskUsage(),
      this.readNetworkThroughput(),
      this.readUptime(),
      this.readLoadAverage(),
      this.readCpuDetails(),
      this.readMemDetails(),
      this.readAllDisks(),
      this.readBattery(),
      this.readTopProcesses(),
      this.readSysInfo()
    ]);
    return { perCoreCpu, disk, network, uptime, loadAvg,
             cpuDetails, memDetails, allDisks, battery, topProcesses, sysInfo,
             timestamp: Date.now() };
  }

  async readCpuDetails() {
    const result = { governor: null, curFreqMhz: null, minFreqMhz: null, maxFreqMhz: null, turbo: null, modelName: null, coreCount: null };
    try {
      // Governor for cpu0
      try {
        result.governor = await readSysFile('/sys/devices/system/cpu/cpu0/cpufreq/scaling_governor');
      } catch (e) { /* no cpufreq sysfs */ }

      // Current, min, max frequency in kHz → MHz
      try {
        const cur = parseInt(await readSysFile('/sys/devices/system/cpu/cpu0/cpufreq/scaling_cur_freq'), 10);
        const min = parseInt(await readSysFile('/sys/devices/system/cpu/cpu0/cpufreq/scaling_min_freq'), 10);
        const max = parseInt(await readSysFile('/sys/devices/system/cpu/cpu0/cpufreq/scaling_max_freq'), 10);
        if (cur > 0) result.curFreqMhz = Math.round(cur / 1000);
        if (min > 0) result.minFreqMhz = Math.round(min / 1000);
        if (max > 0) result.maxFreqMhz = Math.round(max / 1000);
      } catch (e) { /* unavailable */ }

      // Turbo boost (Intel no_turbo = 0 means turbo ON; AMD boost = 1 means ON)
      try {
        const noTurbo = parseInt(await readSysFile('/sys/devices/system/cpu/intel_pstate/no_turbo'), 10);
        result.turbo = noTurbo === 0;
      } catch (e) {
        try {
          const boost = parseInt(await readSysFile('/sys/devices/system/cpu/cpufreq/boost'), 10);
          result.turbo = boost === 1;
        } catch (e2) { /* unavailable */ }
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
    try {
      const { stdout } = await execFileAsync('df', ['-B1', '--output=source,target,size,used,avail,pcent'], { maxBuffer: 4 * 1024 * 1024 });
      const lines = stdout.trim().split('\n').slice(1); // skip header
      return lines
        .map(line => {
          const parts = line.trim().split(/\s+/);
          if (parts.length < 6) return null;
          const [source, target, size, used, avail, pcent] = parts;
          // Skip pseudo/virtual filesystems
          if (source.startsWith('tmpfs') || source.startsWith('devtmpfs') ||
              source.startsWith('udev') || source.startsWith('none') ||
              target.startsWith('/proc') || target.startsWith('/sys') ||
              target.startsWith('/dev/') || target.startsWith('/run')) return null;
          const sizeN = parseInt(size, 10);
          const usedN = parseInt(used, 10);
          if (!sizeN) return null;
          return {
            source,
            target,
            sizeBytes: sizeN,
            usedBytes: usedN,
            availBytes: parseInt(avail, 10),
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
      for (const supply of supplies) {
        if (!supply.startsWith('BAT')) continue;
        const base = `/sys/class/power_supply/${supply}`;
        const readField = async field => {
          try { return await readSysFile(`${base}/${field}`); } catch (e) { return null; }
        };
        const status  = await readField('status');  // Charging / Discharging / Full / Unknown
        const capStr  = await readField('capacity'); // 0–100
        const energyNow  = parseInt(await readField('energy_now')  || '0', 10);
        const energyFull = parseInt(await readField('energy_full') || '0', 10);
        const powerUw = await this.readSupplyPowerMicrowatts(base);

        const capacity = capStr ? parseInt(capStr, 10) : (energyFull > 0 ? Math.round((energyNow / energyFull) * 100) : null);
        let timeRemainingMin = null;
        if (powerUw > 0) {
          if (status === 'Discharging' && energyNow > 0) {
            timeRemainingMin = Math.round((energyNow / powerUw) * 60);
          } else if (status === 'Charging' && energyFull > 0 && energyNow < energyFull) {
            timeRemainingMin = Math.round(((energyFull - energyNow) / powerUw) * 60);
          }
        }
        return {
          name: supply,
          status: status || 'Unknown',
          capacity,
          timeRemainingMin,
          powerNowW: powerUw > 0 ? powerUw / 1e6 : null
        };
      }
      return null; // no battery (desktop)
    } catch (e) {
      return null;
    }
  }

  async readTopProcesses(limit = 25) {
    try {
      const all = await this.sampleProcesses();
      const topBy = compare => [...all].sort(compare).slice(0, limit);
      const candidates = [
        ...topBy((a, b) => b.cpu - a.cpu),
        ...topBy((a, b) => b.rss - a.rss),
        // Lower nice = more favourable scheduling, so ascending nice ranks the
        // highest-priority processes first; CPU breaks ties among the many at 0.
        ...topBy((a, b) => a.nice - b.nice || b.cpu - a.cpu)
      ];

      const byPid = new Map();
      for (const proc of candidates) {
        if (!byPid.has(proc.pid)) byPid.set(proc.pid, proc);
      }
      return [...byPid.values()];
    } catch (e) {
      return [];
    }
  }

  async readSysInfo() {
    const result = { hostname: null, kernel: null, arch: null, distro: null };
    try {
      const { stdout: hostname } = await execFileAsync('hostname', []);
      result.hostname = hostname.trim();
    } catch (e) { /* no hostname cmd */ }
    try {
      const { stdout: uname } = await execFileAsync('uname', ['-r']);
      result.kernel = uname.trim();
    } catch (e) { /* no uname */ }
    try {
      const { stdout: arch } = await execFileAsync('uname', ['-m']);
      result.arch = arch.trim();
    } catch (e) { /* no arch */ }
    try {
      // Try /etc/os-release for distro name
      const osRelease = await readSysFile('/etc/os-release');
      const prettyName = /PRETTY_NAME="?([^"\n]+)"?/.exec(osRelease);
      if (prettyName) result.distro = prettyName[1].trim();
    } catch (e) { /* no os-release */ }
    return result;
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
      const netContent = await readSysFile('/proc/net/dev');
      const lines = netContent.split('\n').slice(2);
      let best = null;
      let bestBytes = -1;
      for (const line of lines) {
        const [ifaceRaw, rest] = line.split(':');
        if (!ifaceRaw || !rest) continue;
        const iface = ifaceRaw.trim();
        if (iface === 'lo' || !iface) continue;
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

  async readNetworkThroughput() {
    if (this.netInterface === undefined) {
      this.netInterface = await this.findNetInterface();
    }
    if (!this.netInterface) return { rxBytesPerSec: 0, txBytesPerSec: 0 };
    try {
      const netContent = await readSysFile('/proc/net/dev');
      const line = netContent.split('\n').find(l => l.trim().startsWith(`${this.netInterface}:`));
      if (!line) return { rxBytesPerSec: 0, txBytesPerSec: 0 };
      const [, rest] = line.split(':');
      const fields = rest.trim().split(/\s+/).map(Number);
      const rx = fields[0] || 0;
      const tx = fields[8] || 0;
      const now = Date.now();

      const previous = this.lastNetSample;
      this.lastNetSample = { rx, tx, timestamp: now };
      if (!previous) return { rxBytesPerSec: 0, txBytesPerSec: 0 };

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
        totalUw += await this.readSupplyPowerMicrowatts(`/sys/class/power_supply/${supply}`);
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
      let totalUw = 0;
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
            if (uw > 0) totalUw += uw;
          } catch (e) { /* unreadable sensor */ }
        }
      }
      return totalUw / 1e6;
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
    // NVIDIA exposes utilization only through nvidia-smi; AMD/Intel expose a
    // sysfs percentage we can read for free.
    try {
      await execFileAsync('nvidia-smi', ['-L'], { timeout: 2000 });
      return { kind: 'nvidia' };
    } catch (e) { /* no NVIDIA driver */ }
    try {
      const cards = (await fs.readdir('/sys/class/drm')).filter(c => /^card\d+$/.test(c));
      for (const card of cards) {
        const path = `/sys/class/drm/${card}/device/gpu_busy_percent`;
        try {
          await fs.access(path);
          return { kind: 'sysfs', path };
        } catch (e) { /* this card has no busy metric */ }
      }
    } catch (e) { }
    return null;
  }

  async readGpuUsage() {
    if (this.gpuSource === undefined) {
      this.gpuSource = await this.findGpuSource();
    }
    if (!this.gpuSource) return 0;
    try {
      if (this.gpuSource.kind === 'nvidia') {
        const { stdout } = await execFileAsync('nvidia-smi', [
          '--query-gpu=utilization.gpu', '--format=csv,noheader,nounits'
        ], { timeout: 2000 });
        return parseFloat(stdout.trim()) || 0;
      }
      return parseInt(await readSysFile(this.gpuSource.path), 10) || 0;
    } catch (e) {
      return 0;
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
}

export default new MonitorService();
