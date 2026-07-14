# Three-Layer Architecture — Shared Backend (Plan 1 of 3) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Split `branches/shared/system-controller.js` into three real modules —
Monitoring (read-only), Tuning (mutates system state, with a declarative
`TUNABLE_SETTINGS` registry replacing the `applyProfile` if-chain), and a new
Diagnosis rule engine — without changing any observable behavior of the TUI or
GUI, which keep using the untouched `system-controller.js` until Plans 2 and 3
migrate them.

**Architecture:** Extraction, not rewrite. Every Monitoring/Tuning method body
is moved verbatim from `system-controller.js`. The only new logic is the
`TUNABLE_SETTINGS` registry, `TuningService.getCurrentProfileKey()`, one new
Monitoring method (`readSwappiness()`), and the five Diagnosis rules. See the
approved design spec: `docs/superpowers/specs/2026-07-14-three-layer-architecture-design.md`.

**Tech Stack:** Vanilla ES modules (`"type": "module"` in package.json), Node.js
built-ins only (`child_process`, `fs/promises`, `os`, `util`) — no new
dependencies. No test framework exists in this repo; verification is manual,
via temporary `node` scripts that are run and then discarded (not committed),
consistent with `ARCHITECTURE.md`'s existing "Manual Testing Checklist"
approach.

## Global Constraints

- Work only inside `branched-performance-mode-manager/`. Never edit anything
  under `git/` (those are frozen release snapshots, not source).
- No new npm dependencies. Everything needed is a Node.js built-in.
- Preserve all existing behavior exactly — this plan is a structural
  refactor, not a functional change. `branches/tui/tui-app.js` and
  `branches/gui/main.js` must still import and use `system-controller.js`
  unchanged after every task in this plan (they are migrated in Plans 2/3,
  not here), **except** for the one import-path fix in Task 1.
- Do not introduce a test framework (jest/vitest/etc.) — this repo has none
  today and adding one is out of scope for this refactor.
- Every new file is an ES module (`import`/`export`), matching every existing
  file in `branches/`.

---

## Task 1: Move `core-profiles.js` into the Tuning layer's directory

`core-profiles.js` is tuning configuration data (profiles, safe-service
metadata, critical-service list) and belongs under `branches/shared/tuning/`
per the design spec's file layout. It's a pure location move — no content
changes — but its three import sites need their paths updated in the same
commit so nothing breaks.

**Files:**
- Move: `branches/shared/core-profiles.js` → `branches/shared/tuning/core-profiles.js`
- Modify: `branches/shared/system-controller.js:6`
- Modify: `branches/tui/tui-app.js:5`
- Modify: `branches/gui/gui-renderer.js:4`

**Interfaces:**
- Produces: `branches/shared/tuning/core-profiles.js` exporting exactly what
  `branches/shared/core-profiles.js` exported before —
  `PROFILES`, `PROFILES_REQUIRING_CONFIRMATION`, `PROFILE_RECOMMENDATIONS`,
  `SAFE_SERVICES`, `CRITICAL_SERVICES`. Every later task in this plan imports
  from this new path.

- [ ] **Step 1: Move the file with git, so history is preserved**

Run:
```bash
cd /home/robertsrff/performance-mode-manager/branched-performance-mode-manager
mkdir -p branches/shared/tuning
git mv branches/shared/core-profiles.js branches/shared/tuning/core-profiles.js
```
Expected: `git status` shows a rename (`renamed: branches/shared/core-profiles.js -> branches/shared/tuning/core-profiles.js`), not a delete+add.

- [ ] **Step 2: Update the three import sites**

In `branches/shared/system-controller.js`, change line 6 from:
```js
import { SAFE_SERVICES } from './core-profiles.js';
```
to:
```js
import { SAFE_SERVICES } from './tuning/core-profiles.js';
```

In `branches/tui/tui-app.js`, change line 5 from:
```js
import { PROFILES, SAFE_SERVICES, PROFILES_REQUIRING_CONFIRMATION } from '../shared/core-profiles.js';
```
to:
```js
import { PROFILES, SAFE_SERVICES, PROFILES_REQUIRING_CONFIRMATION } from '../shared/tuning/core-profiles.js';
```

In `branches/gui/gui-renderer.js`, change line 4 from:
```js
import { PROFILES, SAFE_SERVICES, PROFILES_REQUIRING_CONFIRMATION } from '../shared/core-profiles.js';
```
to:
```js
import { PROFILES, SAFE_SERVICES, PROFILES_REQUIRING_CONFIRMATION } from '../shared/tuning/core-profiles.js';
```

- [ ] **Step 3: Verify no stale references remain and syntax is valid**

Run:
```bash
cd /home/robertsrff/performance-mode-manager/branched-performance-mode-manager
grep -rn "shared/core-profiles.js'\|'\./core-profiles.js'" branches/
node --check branches/shared/system-controller.js
node --check branches/shared/tuning/core-profiles.js
node --check branches/tui/tui-app.js
node --check branches/gui/gui-renderer.js
```
Expected: the `grep` prints nothing (no stale import paths anywhere), and all
four `node --check` commands print nothing (silent success).

- [ ] **Step 4: Smoke-test that the app still boots on the new path**

Run:
```bash
cd /home/robertsrff/performance-mode-manager/branched-performance-mode-manager
timeout 5 node -e "
import('./branches/shared/system-controller.js').then(async m => {
  const stats = await m.default.getSystemStats();
  console.log('OK, sample stats:', stats);
}).catch(e => { console.error('FAILED', e); process.exit(1); });
"
```
Expected: prints `OK, sample stats: { cpu: ..., ram: ..., ... }` — confirms
`system-controller.js` still works end-to-end after the import-path change.

- [ ] **Step 5: Commit**

```bash
cd /home/robertsrff/performance-mode-manager/branched-performance-mode-manager
git add branches/shared/tuning/core-profiles.js branches/shared/system-controller.js branches/tui/tui-app.js branches/gui/gui-renderer.js
git status
git commit -m "refactor: move core-profiles.js into shared/tuning/"
```

---

## Task 2: Create the Monitoring layer

Extract every read-only method from `system-controller.js` into a new
`MonitorService`, verbatim, plus one new method (`readSwappiness()`) that the
Tuning registry and Diagnosis rules need in later tasks. `system-controller.js`
itself is **not modified or deleted** in this task — it keeps its own copies
of these methods and TUI/GUI keep using it unchanged. This task only adds a
new, currently-unused file.

**Files:**
- Create: `branches/shared/monitoring/monitor-service.js`

**Interfaces:**
- Produces: default export `monitor` (a `MonitorService` instance) with:
  `getServices()`, `getProcesses()`, `sampleProcesses()`, `getSystemStats()`,
  `getExtendedStats()`, `readCpuDetails()`, `readMemDetails()`,
  `readAllDisks()`, `readBattery()`, `readTopProcesses(limit?)`,
  `readSysInfo()`, `readPerCoreCpuUsage()`, `readDiskUsage()`,
  `readNetworkThroughput()`, `readUptime()`, `readLoadAverage()`,
  `readCpuUsage()`, `readRamUsage()`, `readTemperature()`, `readPowerDraw()`,
  `readGpuUsage()`, `readSwappiness()` — all `async`, all returning the exact
  same shapes `system-controller.js`'s equivalents return today.
  Also exports `REALTIME_NICE` and the `MonitorService` class itself.
- Consumes: nothing from earlier tasks besides
  `SAFE_SERVICES` from `../tuning/core-profiles.js` (moved in Task 1).

- [ ] **Step 1: Create the directory and the file**

Run:
```bash
mkdir -p /home/robertsrff/performance-mode-manager/branched-performance-mode-manager/branches/shared/monitoring
```

Write `branches/shared/monitoring/monitor-service.js`:

```js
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
```

- [ ] **Step 2: Syntax check**

Run:
```bash
node --check /home/robertsrff/performance-mode-manager/branched-performance-mode-manager/branches/shared/monitoring/monitor-service.js
```
Expected: silent success (no output).

- [ ] **Step 3: Smoke-test it standalone**

Run (this is a throwaway verification command, not a file to commit):
```bash
cd /home/robertsrff/performance-mode-manager/branched-performance-mode-manager
node -e "
import('./branches/shared/monitoring/monitor-service.js').then(async m => {
  const monitor = m.default;
  console.log('getSystemStats:', await monitor.getSystemStats());
  console.log('readSwappiness:', await monitor.readSwappiness());
  const services = await monitor.getServices();
  console.log('getServices count:', services.length);
  if (services.length === 0) throw new Error('Expected at least one known service on this system');
  console.log('MONITOR SMOKE TEST PASSED');
}).catch(e => { console.error('FAILED', e); process.exit(1); });
"
```
Expected: prints stats, a numeric (or null) swappiness value, a services
count greater than 0, and `MONITOR SMOKE TEST PASSED`.

- [ ] **Step 4: Commit**

```bash
cd /home/robertsrff/performance-mode-manager/branched-performance-mode-manager
git add branches/shared/monitoring/monitor-service.js
git commit -m "feat: add MonitorService (read-only monitoring layer extraction)"
```

---

## Task 3: Create the `TUNABLE_SETTINGS` registry

This is the piece that replaces the `applyProfile` if-chain. It has no
dependency on `TuningService` (entries receive the controller as a parameter
at call time), so it can be created and verified before `TuningService`
exists.

**Files:**
- Create: `branches/shared/tuning/tunable-settings.js`

**Interfaces:**
- Produces: `TUNABLE_SETTINGS` — an array of
  `{ id: string, apply: (controller, value, allSettings?) => Promise<{success:boolean,error?:string,skipped?:boolean}>, readCurrent?: (monitor) => Promise<any> }`.
  Task 4's `TuningService.applyProfile` and Task 5's Diagnosis rules both
  depend on this exact shape and the exact `id` strings below.
- Consumes: nothing at import time (each entry's `controller`/`monitor`
  arguments are supplied by the caller).

- [ ] **Step 1: Write the file**

```js
// The registry that replaces the old 15-branch if-chain inside applyProfile.
// Each entry names one tunable system setting: how to apply a value, and
// (optionally) how to read its current value back. readCurrent is what lets
// the Diagnosis layer's profile-drift rule notice when something has changed
// a setting behind the app's back — it's omitted for one-shot actions
// (cache clearing, killing background processes) that have no meaningful
// "current value" to compare against.
//
// apply(controller, value, allSettings) receives the whole settings object as
// a third argument only because vmDirtyRatio needs its paired
// vmDirtyBackgroundRatio value; every other entry ignores it.
export const TUNABLE_SETTINGS = [
  {
    id: 'cpuGovernor',
    apply: (controller, value) => controller.setCPUGovernor(value),
    readCurrent: async (monitor) => (await monitor.readCpuDetails()).governor,
  },
  {
    id: 'turbo',
    apply: (controller, value) => controller.setTurboBoost(value),
    readCurrent: async (monitor) => (await monitor.readCpuDetails()).turbo,
  },
  {
    id: 'swappiness',
    apply: (controller, value) => controller.setSwappiness(value),
    readCurrent: async (monitor) => monitor.readSwappiness(),
  },
  {
    id: 'cpuFreqMax',
    apply: (controller, value) => controller.setCpuFreqMax(value),
  },
  {
    id: 'vmDirtyRatio',
    apply: (controller, value, allSettings) =>
      controller.setVmDirtyRatios(value, allSettings?.vmDirtyBackgroundRatio ?? 5),
  },
  {
    id: 'disableCStates',
    apply: (controller, value) =>
      value ? controller.disableCStates() : Promise.resolve({ success: true, skipped: true }),
  },
  {
    id: 'disableEnergyState',
    apply: (controller, value) =>
      value ? controller.disableEnergyPerformancePreference() : Promise.resolve({ success: true, skipped: true }),
  },
  {
    id: 'disableNicPowerSave',
    apply: (controller, value) =>
      value ? controller.disableNicPowerSave() : Promise.resolve({ success: true, skipped: true }),
  },
  {
    id: 'setIoSchedulerPerformance',
    apply: (controller, value) =>
      value ? controller.setIoSchedulerPerformance() : Promise.resolve({ success: true, skipped: true }),
  },
  {
    id: 'clearSystemCaches',
    apply: (controller, value) =>
      value ? controller.clearSystemCaches() : Promise.resolve({ success: true, skipped: true }),
  },
  {
    id: 'clearUserCaches',
    apply: (controller, value) =>
      value ? controller.clearUserCaches() : Promise.resolve({ success: true, skipped: true }),
  },
  {
    id: 'killBackgroundProcesses',
    apply: (controller, value) =>
      value ? controller.killHighResourceBackgroundProcesses() : Promise.resolve({ success: true, skipped: true }),
  },
];
```

- [ ] **Step 2: Syntax check**

Run:
```bash
node --check /home/robertsrff/performance-mode-manager/branched-performance-mode-manager/branches/shared/tuning/tunable-settings.js
```
Expected: silent success.

- [ ] **Step 3: Verify every profile's settings keys resolve as expected**

Run (throwaway verification, not committed):
```bash
cd /home/robertsrff/performance-mode-manager/branched-performance-mode-manager
node -e "
import('./branches/shared/tuning/tunable-settings.js').then(async ({ TUNABLE_SETTINGS }) => {
  const { PROFILES } = await import('./branches/shared/tuning/core-profiles.js');
  for (const [key, profile] of Object.entries(PROFILES)) {
    const unresolved = Object.keys(profile.settings || {}).filter(
      k => !TUNABLE_SETTINGS.find(e => e.id === k)
    );
    console.log(key, 'unresolved settings keys:', unresolved);
  }
  console.log('REGISTRY SMOKE TEST PASSED');
});
"
```
Expected: `balanced`, `power-saver`, `performance` print `unresolved settings
keys: []`. `extreme-power` prints `[ 'screenBrightness', 'keyboardBrightness'
]` (these were never wired to anything in the original `applyProfile` either
— confirmed dead settings, not a regression). `extreme-performance` prints
`[ 'vmDirtyBackgroundRatio' ]` (intentionally consumed as a companion value
by the `vmDirtyRatio` entry, not iterated on its own). `custom` prints `[]`.

- [ ] **Step 4: Commit**

```bash
cd /home/robertsrff/performance-mode-manager/branched-performance-mode-manager
git add branches/shared/tuning/tunable-settings.js
git commit -m "feat: add TUNABLE_SETTINGS registry"
```

---

## Task 4: Create the Tuning layer

Extract every mutating method from `system-controller.js` into a new
`TuningService`, verbatim, except `applyProfile` — which is rewritten to
iterate `TUNABLE_SETTINGS` instead of the old if-chain — and
`killHighResourceBackgroundProcesses`, which now reads the process list from
`MonitorService` instead of a same-class `getProcesses()`. Adds
`currentProfileKey` tracking so the Diagnosis layer (Task 5) can know which
profile is active. `system-controller.js` is still untouched otherwise.

**Files:**
- Create: `branches/shared/tuning/tuning-service.js`

**Interfaces:**
- Consumes: `monitor` default export from `../monitoring/monitor-service.js`
  (Task 2), `TUNABLE_SETTINGS` from `./tunable-settings.js` (Task 3).
- Produces: default export `tuning` (a `TuningService` instance) with:
  `stopService(name)`, `startService(name)`, `killProcess(pid)`,
  `killProcessesByPattern(pattern)`, `killHighResourceBackgroundProcesses(cpuThreshold?)`,
  `clearSystemCaches()`, `clearUserCaches()`, `setVmDirtyRatios(dirtyRatio, backgroundRatio)`,
  `setCpuFreqMax(mode)`, `disableCStates()`, `disableEnergyPerformancePreference()`,
  `disableNicPowerSave()`, `setIoSchedulerPerformance()`, `setTurboBoost(enabled)`,
  `setCPUGovernor(governor)`, `setSwappiness(value)`,
  `applyProfile(profile, profileKey?)` returning `{ success, warnings[] }`,
  `getCurrentProfileKey()` returning `string|null`. All later Diagnosis rules
  (Task 5) call `tuning.stopService`, `tuning.applyProfile`, and
  `tuning.getCurrentProfileKey`.

- [ ] **Step 1: Write the file**

```js
// Tuning layer: everything that mutates system state (services, processes,
// CPU/power settings, caches) plus the pkexec auth cache. Read-only
// observation lives in ../monitoring/monitor-service.js.
import { execFile } from 'child_process';
import { promisify } from 'util';
import monitor from '../monitoring/monitor-service.js';
import { TUNABLE_SETTINGS } from './tunable-settings.js';

const execFileAsync = promisify(execFile);
const SERVICE_NAME_PATTERN = /^[a-zA-Z0-9_.@-]+$/;

// Background apps commonly safe to terminate in extreme performance mode.
const KILLABLE_PROCESS_PATTERNS = [
  'firefox', 'chrome', 'chromium', 'brave', 'spotify', 'slack', 'discord',
  'telegram', 'teams', 'zoom', 'evolution', 'thunderbird', 'rhythmbox',
  'vlc', 'libreoffice', 'dropbox', 'onedrive', 'obs', 'steam',
];

// Never terminate these — desktop session, init, or this app would break.
const PROTECTED_PROCESS_PATTERNS = [
  'systemd', 'kernel', 'kthreadd', 'plasmashell', 'kwin', 'Xorg', 'Xwayland',
  'wayland', 'pipewire', 'wireplumber', 'pulseaudio', 'NetworkManager',
  'dbus', 'sshd', 'performance-mode', 'electron', 'node', 'java',
  'qemu', 'virt', 'dockerd', 'containerd', 'sddm', 'gdm', 'login',
  'polkit', 'udisks', 'upower', 'kwallet', 'ksmserver',
];

export class TuningService {
  constructor() {
    // Authentication caching for sudo mode
    this.isRoot = process.getuid && process.getuid() === 0;
    this.authCache = new Map(); // Cache successful authentications
    this.lastAuthTime = 0;
    this.authCacheDuration = 5 * 60 * 1000; // 5 minutes
    // The key of the last profile applied via applyProfile(profile, profileKey).
    // Read by the Diagnosis layer's profile-drift rule; null until a profile
    // (other than an ad-hoc custom one) has been applied this run.
    this.currentProfileKey = null;
  }

  async stopService(name) {
    if (!SERVICE_NAME_PATTERN.test(name)) {
      return { success: false, error: `Invalid service name: ${name}` };
    }

    // Check if we're running as root or have cached auth
    const usePkexec = !this.isRoot && !this.checkAuthCache(name);

    try {
      if (usePkexec) {
        await execFileAsync('pkexec', ['systemctl', 'stop', `${name}.service`]);
        this.addToAuthCache(name); // Cache successful authentication
      } else {
        // Running as root or using cached auth - no pkexec needed
        await execFileAsync('systemctl', ['stop', `${name}.service`]);
      }
      return { success: true };
    } catch (e) {
      console.error(`Error stopping ${name}:`, e);
      return { success: false, error: e.message };
    }
  }

  async startService(name) {
    if (!SERVICE_NAME_PATTERN.test(name)) {
      return { success: false, error: `Invalid service name: ${name}` };
    }

    // Check if we're running as root or have cached auth
    const usePkexec = !this.isRoot && !this.checkAuthCache(name);

    try {
      if (usePkexec) {
        await execFileAsync('pkexec', ['systemctl', 'start', `${name}.service`]);
        this.addToAuthCache(name); // Cache successful authentication
      } else {
        // Running as root or using cached auth - no pkexec needed
        await execFileAsync('systemctl', ['start', `${name}.service`]);
      }
      return { success: true };
    } catch (e) {
      console.error(`Error starting ${name}:`, e);
      return { success: false, error: e.message };
    }
  }

  async killProcess(pid) {
    try {
      process.kill(parseInt(pid), 'SIGTERM');
      return { success: true };
    } catch (e) {
      console.error(`Error killing ${pid}:`, e);
      return { success: false, error: e.message };
    }
  }

  isProtectedProcess(name) {
    const lower = (name || '').toLowerCase();
    return PROTECTED_PROCESS_PATTERNS.some(p => lower.includes(p));
  }

  isKillableProcess(name) {
    const lower = (name || '').toLowerCase();
    if (this.isProtectedProcess(lower)) return false;
    return KILLABLE_PROCESS_PATTERNS.some(p => lower.includes(p));
  }

  async killProcessesByPattern(pattern) {
    try {
      await execFileAsync('pkill', ['-f', pattern]);
      return { success: true };
    } catch (e) {
      // pkill exits non-zero when no matching process is found
      return { success: true, skipped: true };
    }
  }

  async killHighResourceBackgroundProcesses(cpuThreshold = 3) {
    const warnings = [];
    let killed = 0;
    try {
      const processes = await monitor.getProcesses();
      const ownPid = process.pid;
      for (const proc of processes) {
        if (proc.pid === ownPid) continue;
        if (proc.cpu < cpuThreshold) continue;
        if (!this.isKillableProcess(proc.name)) continue;
        const result = await this.killProcess(proc.pid);
        if (result.success) killed++;
        else warnings.push(`PID ${proc.pid}: ${result.error}`);
      }
      return { success: warnings.length === 0, killed, warnings };
    } catch (e) {
      return { success: false, error: e.message, killed, warnings };
    }
  }

  async runPrivilegedShell(command) {
    if (this.isRoot) {
      await execFileAsync('sh', ['-c', command]);
    } else {
      await execFileAsync('pkexec', ['sh', '-c', command]);
    }
  }

  async clearSystemCaches() {
    try {
      await this.runPrivilegedShell('sync; echo 3 > /proc/sys/vm/drop_caches');
      return { success: true };
    } catch (e) {
      return { success: false, error: e.message };
    }
  }

  async clearUserCaches() {
    const warnings = [];
    const home = process.env.HOME || process.env.USERPROFILE;
    if (!home) return { success: false, error: 'HOME not set' };

    const cacheTargets = [
      `${home}/.cache/thumbnails`,
      `${home}/.cache/mozilla/firefox/*/cache2`,
      `${home}/.cache/google-chrome`,
      `${home}/.cache/chromium`,
      `${home}/.cache/spotify`,
      `${home}/.cache/fontconfig`,
    ];

    for (const target of cacheTargets) {
      try {
        await execFileAsync('sh', ['-c', `rm -rf ${target} 2>/dev/null || true`]);
      } catch (e) {
        warnings.push(`Cache ${target}: ${e.message}`);
      }
    }
    return { success: warnings.length === 0, warnings };
  }

  async setVmDirtyRatios(dirtyRatio, backgroundRatio) {
    try {
      await this.runPrivilegedShell(
        `sysctl -w vm.dirty_ratio=${dirtyRatio} vm.dirty_background_ratio=${backgroundRatio}`
      );
      return { success: true };
    } catch (e) {
      return { success: false, error: e.message };
    }
  }

  async setCpuFreqMax(mode) {
    if (mode !== 'max') return { success: true, skipped: true };
    try {
      const { stdout: cpus } = await execFileAsync('nproc', []);
      const count = parseInt(cpus.trim(), 10);
      const cmds = [];
      for (let i = 0; i < count; i++) {
        cmds.push(
          `if [ -f /sys/devices/system/cpu/cpu${i}/cpufreq/scaling_max_freq ]; then ` +
          `cat /sys/devices/system/cpu/cpu${i}/cpufreq/cpuinfo_max_freq > ` +
          `/sys/devices/system/cpu/cpu${i}/cpufreq/scaling_max_freq; fi`
        );
      }
      await this.runPrivilegedShell(cmds.join('; '));
      return { success: true };
    } catch (e) {
      return { success: false, error: e.message };
    }
  }

  async disableCStates() {
    try {
      await this.runPrivilegedShell(
        'for d in /sys/devices/system/cpu/cpu*/cpuidle/state*/disable; do ' +
        '[ -f "$d" ] && echo 1 > "$d" 2>/dev/null || true; done'
      );
      return { success: true };
    } catch (e) {
      return { success: false, error: e.message };
    }
  }

  async disableEnergyPerformancePreference() {
    try {
      await this.runPrivilegedShell(
        'for f in /sys/devices/system/cpu/cpu*/cpufreq/energy_performance_preference; do ' +
        '[ -f "$f" ] && echo performance > "$f" 2>/dev/null || true; done'
      );
      return { success: true };
    } catch (e) {
      return { success: false, error: e.message };
    }
  }

  async disableNicPowerSave() {
    try {
      await this.runPrivilegedShell(
        'for iface in /sys/class/net/*; do ' +
        'name=$(basename "$iface"); ' +
        '[ "$name" = "lo" ] && continue; ' +
        'command -v ethtool >/dev/null 2>&1 && ethtool -s "$name" wol g 2>/dev/null || true; ' +
        'done; ' +
        'for wdev in /sys/class/net/wlan* /sys/class/net/wlp*; do ' +
        '[ -e "$wdev" ] || continue; ' +
        'name=$(basename "$wdev"); ' +
        'command -v iw >/dev/null 2>&1 && iw dev "$name" set power_save off 2>/dev/null || true; ' +
        'done'
      );
      return { success: true };
    } catch (e) {
      return { success: false, error: e.message };
    }
  }

  async setIoSchedulerPerformance() {
    try {
      await this.runPrivilegedShell(
        'for dev in /sys/block/*/queue/scheduler; do ' +
        '[ -f "$dev" ] || continue; ' +
        'if grep -q "\\[none\\]" "$dev" 2>/dev/null; then echo none > "$dev" 2>/dev/null || true; ' +
        'elif grep -q "\\[mq-deadline\\]" "$dev" 2>/dev/null; then echo mq-deadline > "$dev" 2>/dev/null || true; ' +
        'elif grep -q "\\[bfq\\]" "$dev" 2>/dev/null; then echo bfq > "$dev" 2>/dev/null || true; fi; ' +
        'done'
      );
      return { success: true };
    } catch (e) {
      return { success: false, error: e.message };
    }
  }

  async setTurboBoost(enabled) {
    try {
      const intelPath = '/sys/devices/system/cpu/intel_pstate/no_turbo';
      const amdPath = '/sys/devices/system/cpu/cpufreq/boost';
      const value = enabled ? '1' : '0';
      const intelValue = enabled ? '0' : '1'; // intel_pstate uses inverted no_turbo flag

      // Check if we're running as root
      const usePkexec = !this.isRoot;

      if (usePkexec) {
        await execFileAsync('pkexec', [
          'sh', '-c',
          `if [ -f ${intelPath} ]; then echo ${intelValue} > ${intelPath}; elif [ -f ${amdPath} ]; then echo ${value} > ${amdPath}; fi`
        ]);
      } else {
        // Running as root - no pkexec needed
        await execFileAsync('sh', [
          '-c',
          `if [ -f ${intelPath} ]; then echo ${intelValue} > ${intelPath}; elif [ -f ${amdPath} ]; then echo ${value} > ${amdPath}; fi`
        ]);
      }
      return { success: true };
    } catch (e) {
      return { success: false, error: e.message };
    }
  }

  async setCPUGovernor(governor) {
    try {
      const { stdout: cpus } = await execFileAsync('nproc', []);
      const count = parseInt(cpus.trim());

      // Check if we're running as root
      const usePkexec = !this.isRoot;

      for (let i = 0; i < count; i++) {
        if (usePkexec) {
          await execFileAsync('pkexec', [
            'sh', '-c',
            `echo ${governor} > /sys/devices/system/cpu/cpu${i}/cpufreq/scaling_governor`
          ]);
        } else {
          // Running as root - no pkexec needed
          await execFileAsync('sh', [
            '-c',
            `echo ${governor} > /sys/devices/system/cpu/cpu${i}/cpufreq/scaling_governor`
          ]);
        }
      }
      return { success: true };
    } catch (e) {
      return { success: false, error: e.message };
    }
  }

  async setSwappiness(value) {
    try {
      // Check if we're running as root
      const usePkexec = !this.isRoot;

      if (usePkexec) {
        await execFileAsync('pkexec', ['sysctl', `vm.swappiness=${value}`]);
      } else {
        // Running as root - no pkexec needed
        await execFileAsync('sysctl', [`vm.swappiness=${value}`]);
      }
      return { success: true };
    } catch (e) {
      return { success: false, error: e.message };
    }
  }

  getCurrentProfileKey() {
    return this.currentProfileKey;
  }

  // Replaces the old hand-written if-chain: iterate the settings the profile
  // actually declares, look each one up in the TUNABLE_SETTINGS registry, and
  // apply it. A setting key with no registry entry (e.g. the unused
  // screenBrightness/keyboardBrightness/vmDirtyBackgroundRatio companion
  // values) is silently skipped — the same as today, where they were never
  // wired to a branch either. Iteration follows the order settings are
  // defined in core-profiles.js rather than the old hardcoded call order;
  // that's safe because none of these actions read another's result.
  async applyProfile(profile, profileKey = null) {
    const warnings = [];
    try {
      for (const service of profile.services || []) {
        const result = await this.stopService(service);
        if (!result.success) warnings.push(`${service}: ${result.error}`);
      }
      for (const processName of profile.processes || []) {
        await this.killProcessesByPattern(processName);
      }
      for (const [key, value] of Object.entries(profile.settings || {})) {
        const entry = TUNABLE_SETTINGS.find(e => e.id === key);
        if (!entry) continue;
        const result = await entry.apply(this, value, profile.settings);
        if (result && result.success === false) warnings.push(`${key}: ${result.error}`);
      }
      if (profileKey) this.currentProfileKey = profileKey;
      return { success: warnings.length === 0, warnings };
    } catch (e) {
      console.error('Error applying profile:', e);
      return { success: false, error: e.message, warnings };
    }
  }

  // Authentication cache management
  checkAuthCache(serviceName) {
    if (this.isRoot) return true; // No auth needed if running as root

    const now = Date.now();
    if (now - this.lastAuthTime > this.authCacheDuration) {
      this.authCache.clear();
    }
    this.lastAuthTime = now;

    return this.authCache.has(serviceName);
  }

  addToAuthCache(serviceName) {
    this.authCache.set(serviceName, true);
    this.lastAuthTime = Date.now();
  }

  clearAuthCache() {
    this.authCache.clear();
    this.lastAuthTime = 0;
  }
}

export default new TuningService();
```

- [ ] **Step 2: Syntax check**

Run:
```bash
node --check /home/robertsrff/performance-mode-manager/branched-performance-mode-manager/branches/shared/tuning/tuning-service.js
```
Expected: silent success.

- [ ] **Step 3: Smoke-test the registry-driven applyProfile lookup and profile-key tracking**

Run (throwaway verification, not committed — does not actually apply a
profile, since that requires pkexec/root and would touch real system
settings; it only exercises the lookup and bookkeeping logic):
```bash
cd /home/robertsrff/performance-mode-manager/branched-performance-mode-manager
node -e "
import('./branches/shared/tuning/tuning-service.js').then(async m => {
  const tuning = m.default;
  console.log('getCurrentProfileKey (initial):', tuning.getCurrentProfileKey());
  if (tuning.getCurrentProfileKey() !== null) throw new Error('Expected null before any profile applied');
  console.log('isKillableProcess(\"firefox\"):', tuning.isKillableProcess('firefox'));
  console.log('isKillableProcess(\"systemd\"):', tuning.isKillableProcess('systemd'));
  console.log('isProtectedProcess(\"NetworkManager\"):', tuning.isProtectedProcess('NetworkManager'));
  console.log('TUNING SMOKE TEST PASSED');
}).catch(e => { console.error('FAILED', e); process.exit(1); });
"
```
Expected: `getCurrentProfileKey (initial): null`, `isKillableProcess(\"firefox\"): true`,
`isKillableProcess(\"systemd\"): false`, `isProtectedProcess(\"NetworkManager\"): true`,
then `TUNING SMOKE TEST PASSED`.

- [ ] **Step 4: Commit**

```bash
cd /home/robertsrff/performance-mode-manager/branched-performance-mode-manager
git add branches/shared/tuning/tuning-service.js
git commit -m "feat: add TuningService (mutating tuning layer extraction + registry-driven applyProfile)"
```

---

## Task 5: Create the Diagnosis layer

Adds the rule engine: five rule files, a shared `reapplySetting` helper used
by two of them, the `Finding` shape, and `DiagnosisService` that runs every
rule and exposes `getFindings()` / `applyFix(id)`. This is the layer that
doesn't exist anywhere today.

**Files:**
- Create: `branches/shared/diagnosis/finding.js`
- Create: `branches/shared/diagnosis/rules/reapply-setting.js`
- Create: `branches/shared/diagnosis/rules/conflicting-daemons.js`
- Create: `branches/shared/diagnosis/rules/profile-drift.js`
- Create: `branches/shared/diagnosis/rules/thermal.js`
- Create: `branches/shared/diagnosis/rules/swap-pressure.js`
- Create: `branches/shared/diagnosis/rules/battery-mismatch.js`
- Create: `branches/shared/diagnosis/diagnosis-service.js`

**Interfaces:**
- Consumes: `monitor` (Task 2), `tuning` + `TUNABLE_SETTINGS` (Tasks 3-4),
  `PROFILES` from `../tuning/core-profiles.js` (Task 1).
- Produces: default export `diagnosis` (a `DiagnosisService` instance) with
  `getFindings(): Promise<Finding[]>` and
  `applyFix(findingId: string): Promise<{success:boolean,error?:string}>`.
  This is what Plans 2 and 3 (TUI/GUI integration) will call directly. A
  `Finding` is `{ id, severity: 'critical'|'warning'|'info', title, detail, suggestedFix?: { label, action } }`.

- [ ] **Step 1: Write `finding.js`**

```js
// The shape every diagnosis rule returns.
//
// @typedef {Object} Finding
// @property {string} id - stable within one getFindings() call; used to look
//   the finding back up when applyFix(id) is called from the UI.
// @property {'critical'|'warning'|'info'} severity
// @property {string} title - one line, shown in the findings list.
// @property {string} detail - one or two sentences of explanation.
// @property {{ label: string, action: () => Promise<{success:boolean,error?:string}> }} [suggestedFix]
//   - optional; omitted when there's no safe automatic fix (e.g. thermal warnings).

export const SEVERITY_ORDER = { critical: 0, warning: 1, info: 2 };
```

- [ ] **Step 2: Write `rules/reapply-setting.js`**

```js
// Shared by any rule whose suggested fix is "re-apply one TUNABLE_SETTINGS
// entry to the value the current profile declares" (profile-drift and
// swap-pressure both do this).
import tuning from '../../tuning/tuning-service.js';
import { TUNABLE_SETTINGS } from '../../tuning/tunable-settings.js';

export function reapplySetting(key, value) {
  const entry = TUNABLE_SETTINGS.find(e => e.id === key);
  if (!entry) return Promise.resolve({ success: false, error: `Unknown setting: ${key}` });
  return Promise.resolve(entry.apply(tuning, value, {}));
}
```

- [ ] **Step 3: Write `rules/conflicting-daemons.js`**

```js
// Warns when a power/CPU-tuning daemon that fights this app's own profile
// application is currently running. SAFE_SERVICES already documents these
// conflicts in prose (see core-profiles.js); this rule turns that into an
// active finding instead of text nobody reads until they open the Services tab.
import tuning from '../../tuning/tuning-service.js';

const CONFLICTING_DAEMON_NAMES = [
  'tuned', 'tuned-ppd', 'tlp', 'auto-cpufreq', 'power-profiles-daemon',
];

export function conflictingDaemonsRule(context) {
  const findings = [];
  for (const service of context.services ?? []) {
    if (!CONFLICTING_DAEMON_NAMES.includes(service.name)) continue;
    if (!service.active) continue;
    findings.push({
      id: `conflicting-daemon-${service.name}`,
      severity: 'warning',
      title: `${service.name} is running alongside this app`,
      detail: `${service.name} manages CPU governor/power settings independently of ` +
        `Performance Mode Manager and can override or fight the profile you've applied. ` +
        `Stop one of the two to avoid them fighting over the same settings.`,
      suggestedFix: {
        label: `Stop ${service.name}`,
        action: () => tuning.stopService(service.name),
      },
    });
  }
  return findings;
}
```

- [ ] **Step 4: Write `rules/profile-drift.js`**

```js
// Warns when a setting the currently-selected profile declares no longer
// matches what's actually on the system — i.e. something changed it after
// the profile was applied (manual `cpupower` call, another tool, etc.).
import { reapplySetting } from './reapply-setting.js';

const SETTING_LABELS = {
  cpuGovernor: 'CPU governor',
  turbo: 'Turbo boost',
  swappiness: 'Swappiness',
};

export function profileDriftRule(context) {
  const { profile, profileKey, tunableCurrentValues } = context;
  if (!profile || !profileKey || profileKey === 'custom') return [];

  const findings = [];
  for (const [key, declaredValue] of Object.entries(profile.settings || {})) {
    if (!(key in (tunableCurrentValues || {}))) continue;
    const currentValue = tunableCurrentValues[key];
    if (currentValue === null || currentValue === undefined) continue;
    if (currentValue === declaredValue) continue;

    const label = SETTING_LABELS[key] || key;
    findings.push({
      id: `profile-drift-${key}`,
      severity: 'info',
      title: `${label} no longer matches ${profile.name}`,
      detail: `${profile.name} sets ${label.toLowerCase()} to ${declaredValue}, but it's ` +
        `currently ${currentValue}. Something changed it after the profile was applied.`,
      suggestedFix: {
        label: `Reapply ${label.toLowerCase()}`,
        action: () => reapplySetting(key, declaredValue),
      },
    });
  }
  return findings;
}
```

- [ ] **Step 5: Write `rules/thermal.js`**

```js
// Matches the color thresholds the TUI's formatTemp() already uses
// (branches/tui/themes.js) so "warning" here means the same temperature the
// UI already shows orange, and "critical" means the same one it shows red.
const THERMAL_WARNING_C = 60;
const THERMAL_CRITICAL_C = 80;

export function thermalRule(context) {
  const temp = context.stats?.temp ?? 0;
  if (temp <= 0) return [];

  if (temp > THERMAL_CRITICAL_C) {
    return [{
      id: 'thermal-critical',
      severity: 'critical',
      title: `CPU temperature is critically high (${temp.toFixed(1)}°C)`,
      detail: `Sustained temperatures above ${THERMAL_CRITICAL_C}°C risk thermal ` +
        `throttling or shutdown. Switch to a cooler profile or check case airflow.`,
    }];
  }
  if (temp > THERMAL_WARNING_C) {
    return [{
      id: 'thermal-warning',
      severity: 'warning',
      title: `CPU temperature is elevated (${temp.toFixed(1)}°C)`,
      detail: `Temperature is above ${THERMAL_WARNING_C}°C. Worth watching if this ` +
        `persists at idle.`,
    }];
  }
  return [];
}
```

- [ ] **Step 6: Write `rules/swap-pressure.js`**

```js
// Flags the "why is my disk thrashing" combination: heavy swap usage while
// swappiness is also set high, which actively favors moving RAM to swap.
import { reapplySetting } from './reapply-setting.js';

const SWAP_USAGE_WARN_RATIO = 0.3;
const HIGH_SWAPPINESS_THRESHOLD = 80;
const RECOMMENDED_SWAPPINESS = 60;

export function swapPressureRule(context) {
  const mem = context.extendedStats?.memDetails;
  const swappiness = context.tunableCurrentValues?.swappiness;
  if (!mem || !mem.swapTotal) return [];

  const ratio = mem.swapUsed / mem.swapTotal;
  if (ratio <= SWAP_USAGE_WARN_RATIO) return [];
  if (typeof swappiness !== 'number' || swappiness < HIGH_SWAPPINESS_THRESHOLD) return [];

  return [{
    id: 'swap-pressure',
    severity: 'warning',
    title: `Heavy swap usage with high swappiness (${swappiness})`,
    detail: `${(ratio * 100).toFixed(0)}% of swap is in use while swappiness is set to ` +
      `${swappiness}, which favors moving RAM to swap. If the system feels sluggish, ` +
      `lowering swappiness will keep more in RAM.`,
    suggestedFix: {
      label: `Lower swappiness to ${RECOMMENDED_SWAPPINESS}`,
      action: () => reapplySetting('swappiness', RECOMMENDED_SWAPPINESS),
    },
  }];
}
```

- [ ] **Step 7: Write `rules/battery-mismatch.js`**

```js
// Warns when the selected profile favors performance over battery life while
// the battery is actually low and discharging.
import tuning from '../../tuning/tuning-service.js';
import { PROFILES } from '../../tuning/core-profiles.js';

const LOW_BATTERY_THRESHOLD_PERCENT = 20;
const PERFORMANCE_PROFILE_KEYS = new Set(['performance', 'extreme-performance']);

export function batteryMismatchRule(context) {
  const battery = context.extendedStats?.battery;
  const profileKey = context.profileKey;
  if (!battery || battery.status !== 'Discharging') return [];
  if (battery.capacity === null || battery.capacity > LOW_BATTERY_THRESHOLD_PERCENT) return [];
  if (!PERFORMANCE_PROFILE_KEYS.has(profileKey)) return [];

  const profileName = context.profile?.name ?? profileKey;
  return [{
    id: 'battery-mismatch',
    severity: 'warning',
    title: `Battery at ${battery.capacity}% while on ${profileName}`,
    detail: `${profileName} favors performance over battery life. At ${battery.capacity}% ` +
      `remaining and discharging, switching to Power Saver will extend runtime.`,
    suggestedFix: {
      label: 'Switch to Power Saver',
      action: () => tuning.applyProfile(PROFILES['power-saver'], 'power-saver'),
    },
  }];
}
```

- [ ] **Step 8: Write `diagnosis-service.js`**

```js
// Diagnosis layer: takes Monitoring's current readings and Tuning's current
// state, runs every rule against them, and returns the combined, severity-
// sorted Finding[]. Rules live one-per-file in ./rules/ so adding one is an
// additive change, not an edit to a growing function.
import monitor from '../monitoring/monitor-service.js';
import tuning from '../tuning/tuning-service.js';
import { PROFILES } from '../tuning/core-profiles.js';
import { TUNABLE_SETTINGS } from '../tuning/tunable-settings.js';
import { SEVERITY_ORDER } from './finding.js';
import { conflictingDaemonsRule } from './rules/conflicting-daemons.js';
import { profileDriftRule } from './rules/profile-drift.js';
import { thermalRule } from './rules/thermal.js';
import { swapPressureRule } from './rules/swap-pressure.js';
import { batteryMismatchRule } from './rules/battery-mismatch.js';

const RULES = [
  conflictingDaemonsRule,
  profileDriftRule,
  thermalRule,
  swapPressureRule,
  batteryMismatchRule,
];

export class DiagnosisService {
  async getFindings() {
    try {
      const [stats, extendedStats, services] = await Promise.all([
        monitor.getSystemStats(),
        monitor.getExtendedStats(),
        monitor.getServices(),
      ]);
      const profileKey = tuning.getCurrentProfileKey();
      const profile = profileKey ? PROFILES[profileKey] : null;

      const tunableCurrentValues = {};
      for (const entry of TUNABLE_SETTINGS) {
        if (!entry.readCurrent) continue;
        tunableCurrentValues[entry.id] = await entry.readCurrent(monitor);
      }

      const context = { stats, extendedStats, services, profileKey, profile, tunableCurrentValues };
      const findings = RULES.flatMap(rule => rule(context));
      return findings.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
    } catch (e) {
      console.error('Error computing diagnosis findings:', e);
      return [];
    }
  }

  async applyFix(findingId) {
    try {
      const findings = await this.getFindings();
      const finding = findings.find(f => f.id === findingId);
      if (!finding?.suggestedFix) return { success: false, error: 'No fix available for this finding' };
      const result = await finding.suggestedFix.action();
      return result ?? { success: true };
    } catch (e) {
      return { success: false, error: e.message };
    }
  }
}

export default new DiagnosisService();
```

- [ ] **Step 9: Syntax check all eight files**

Run:
```bash
cd /home/robertsrff/performance-mode-manager/branched-performance-mode-manager
for f in branches/shared/diagnosis/finding.js \
         branches/shared/diagnosis/rules/reapply-setting.js \
         branches/shared/diagnosis/rules/conflicting-daemons.js \
         branches/shared/diagnosis/rules/profile-drift.js \
         branches/shared/diagnosis/rules/thermal.js \
         branches/shared/diagnosis/rules/swap-pressure.js \
         branches/shared/diagnosis/rules/battery-mismatch.js \
         branches/shared/diagnosis/diagnosis-service.js; do
  node --check "$f" || echo "FAILED: $f"
done
echo "syntax check complete"
```
Expected: no `FAILED` lines printed, ends with `syntax check complete`.

- [ ] **Step 10: End-to-end smoke test of the whole Diagnosis engine**

Run (throwaway verification, not committed):
```bash
cd /home/robertsrff/performance-mode-manager/branched-performance-mode-manager
node -e "
import('./branches/shared/diagnosis/diagnosis-service.js').then(async m => {
  const diagnosis = m.default;
  const findings1 = await diagnosis.getFindings();
  console.log('Findings (no profile selected):', findings1.map(f => f.id));

  const noFix = await diagnosis.applyFix('does-not-exist');
  if (noFix.success !== false) throw new Error('Expected applyFix on unknown id to fail gracefully');
  console.log('applyFix(unknown id):', noFix);

  console.log('DIAGNOSIS SMOKE TEST PASSED');
}).catch(e => { console.error('FAILED', e); process.exit(1); });
"
```
Expected: prints an array of finding ids (may be empty or contain entries
like `thermal-warning`/`conflicting-daemon-*` depending on the machine this
runs on — that's fine, it's real system state), prints
`applyFix(unknown id): { success: false, error: 'No fix available for this finding' }`,
then `DIAGNOSIS SMOKE TEST PASSED`.

- [ ] **Step 11: Commit**

```bash
cd /home/robertsrff/performance-mode-manager/branched-performance-mode-manager
git add branches/shared/diagnosis
git commit -m "feat: add Diagnosis layer (rule engine + 5 rules)"
```

---

## Task 6: Verify TUI and GUI are still fully unaffected

Plan 1 must leave the app working exactly as before, since Plans 2/3 (not
part of this plan) are what actually switch the TUI and GUI onto the new
layers. This task is the final check that nothing broke.

**Files:** none modified — verification only.

- [ ] **Step 1: Confirm neither frontend imports anything new yet**

Run:
```bash
cd /home/robertsrff/performance-mode-manager/branched-performance-mode-manager
grep -n "^import" branches/tui/tui-app.js | head -5
grep -n "^import" branches/gui/main.js
```
Expected: `tui-app.js` still imports `systemController` from
`'../shared/system-controller.js'` (unchanged) and `PROFILES`/etc. from
`'../shared/tuning/core-profiles.js'` (the Task 1 path fix, and nothing
else). `main.js` still imports `systemController` from
`'../shared/system-controller.js'` only.

- [ ] **Step 2: Confirm system-controller.js still works standalone**

Run:
```bash
cd /home/robertsrff/performance-mode-manager/branched-performance-mode-manager
node -e "
import('./branches/shared/system-controller.js').then(async m => {
  const sc = m.default;
  console.log('getSystemStats:', await sc.getSystemStats());
  console.log('getServices count:', (await sc.getServices()).length);
  console.log('SYSTEM-CONTROLLER STILL WORKS');
}).catch(e => { console.error('FAILED', e); process.exit(1); });
"
```
Expected: prints stats, a services count, then `SYSTEM-CONTROLLER STILL
WORKS`.

- [ ] **Step 3: Launch both apps briefly to confirm no startup errors**

Run the TUI for a moment (it's interactive; just confirm it boots and exits
cleanly with Ctrl+C or `q`):
```bash
cd /home/robertsrff/performance-mode-manager/branched-performance-mode-manager
timeout 3 node branches/tui/tui-app.js < /dev/null; echo "exit code: $?"
```
Expected: no stack trace printed; exits (timeout or EOF-driven shutdown) —
matches pre-existing behavior for piped/non-interactive stdin, not a new
failure mode.

For the GUI, since Electron needs a display, just confirm the entry point
still resolves without syntax/import errors:
```bash
node --check /home/robertsrff/performance-mode-manager/branched-performance-mode-manager/branches/gui/main.js
```
Expected: silent success.

- [ ] **Step 4: No commit needed** — this task is verification-only. If any
check fails, stop and fix the relevant earlier task before proceeding to
Plan 2.

---

## What's next

This plan intentionally stops here — `system-controller.js` is **not**
deleted yet, and neither frontend has been switched onto the new layers.
Two follow-up plans (to be written next) cover:

- **Plan 2:** Migrate `branches/tui/tui-app.js` off `system-controller.js`
  onto `monitor`/`tuning`/`diagnosis` directly, and add the TUI's
  `Diagnostics` screen (`g` key).
- **Plan 3:** Migrate `branches/gui/` off `system-controller.js`, add the
  GUI's `Diagnostics` tab (`gui-diagnostics.js`), wire the two new IPC
  channels (`getDiagnosticFindings`, `applyDiagnosisFix`), and — as its final
  task — delete `system-controller.js` and confirm nothing still imports it.
