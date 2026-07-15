# Per-Process Power Attribution Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show estimated per-process CPU and GPU power draw, plus real per-process GPU engine busy%, on a new GUI "Power" tab and TUI `p` screen — with an optional `powertop` cross-check when already running as root.

**Architecture:** A pure estimation module (`process-power-estimate.js`) combines existing CPU% data with new GPU engine-time sampling (`/proc/[pid]/fdinfo`) and a new GPU-specific power sysfs reading, all added to the existing `MonitorService`. A separate, sudo-gated `PowertopService` parses `powertop --csv` output defensively as a supplementary cross-check. Both frontends get a new read-only tab/screen.

**Tech Stack:** Node.js (`fs/promises`, `child_process.execFile`), vanilla DOM (GUI), `node --test`. No new npm dependencies.

**Design doc:** `docs/superpowers/specs/2026-07-15-per-process-power-attribution-design.md`.

## Global Constraints

- Never build shell command strings — always `execFile(cmd, [args])`.
- No new npm dependencies.
- No new mutation surface — this is entirely Monitoring-layer, read-only.
- `estGpuPowerW` must be `null` (not `0`) specifically when no GPU power sensor exists system-wide; a real `0` means the sensor exists but this process's measured share is zero. These are semantically different and callers must not conflate them.
- `powertop` is only ever invoked when `process.getuid?.() === 0`; never attempt privilege escalation.
- `npm test` and `npm run lint` must stay clean after every task.
- This plan modifies `branches/gui/main.js`, `preload.cjs`, `gui-renderer.js`, `enhanced-index.html`, and `branches/tui/tui-app.js` in their **current** state — no prior session's unexecuted Timeline plan changes exist in these files yet.

---

## Task 1: Pure power-estimation math

**Files:**
- Create: `branches/shared/monitoring/process-power-estimate.js`
- Test: `tests/process-power-estimate.test.js`

**Interfaces:**
- Produces: `computeGpuBusyPercents(previousEngineNs, currentEngineNs, deltaMs) => {[pid]: percent}`, `estimateProcessPower({processes, gpuBusyPercents, totalPowerW, totalGpuPowerW}) => Array<{pid, name, cpuPercent, estCpuPowerW, gpuPercent, estGpuPowerW}>`. Consumed by Task 2.

- [ ] **Step 1: Write the failing tests**

Create `tests/process-power-estimate.test.js`:

```js
import assert from 'node:assert/strict';
import test from 'node:test';
import { computeGpuBusyPercents, estimateProcessPower } from '../branches/shared/monitoring/process-power-estimate.js';

test('computeGpuBusyPercents computes percent busy from a nanosecond delta', () => {
  const previous = { 100: 0 };
  const current = { 100: 500_000_000 }; // 0.5s of engine time
  const result = computeGpuBusyPercents(previous, current, 1000); // over 1s wall time
  assert.equal(result[100], 50);
});

test('computeGpuBusyPercents clamps to 100 when engine time exceeds wall-clock delta', () => {
  const previous = { 100: 0 };
  const current = { 100: 2_000_000_000 }; // 2s of engine time in 1s wall time (concurrent engines)
  const result = computeGpuBusyPercents(previous, current, 1000);
  assert.equal(result[100], 100);
});

test('computeGpuBusyPercents tolerates a counter reset (pid reused) as zero activity', () => {
  const previous = { 100: 900_000_000 };
  const current = { 100: 100_000_000 };
  const result = computeGpuBusyPercents(previous, current, 1000);
  assert.equal(result[100], 0);
});

test('computeGpuBusyPercents returns {} when there is no previous sample', () => {
  assert.deepEqual(computeGpuBusyPercents(null, { 100: 5 }, 1000), {});
});

test('estimateProcessPower apportions CPU power by CPU% share', () => {
  const processes = [
    { pid: 1, name: 'a', cpu: 30 },
    { pid: 2, name: 'b', cpu: 10 }
  ];
  const result = estimateProcessPower({ processes, totalPowerW: 8, totalGpuPowerW: 0 });
  const a = result.find(r => r.pid === 1);
  const b = result.find(r => r.pid === 2);
  assert.equal(a.estCpuPowerW, 6); // 30/40 * 8
  assert.equal(b.estCpuPowerW, 2); // 10/40 * 8
});

test('estimateProcessPower reports estGpuPowerW as null when no GPU power sensor exists', () => {
  const processes = [{ pid: 1, name: 'a', cpu: 10 }];
  const result = estimateProcessPower({ processes, gpuBusyPercents: { 1: 50 }, totalPowerW: 5, totalGpuPowerW: 0 });
  assert.equal(result[0].estGpuPowerW, null);
});

test('estimateProcessPower reports a real 0 (not null) when a sensor exists but this process is GPU-idle', () => {
  const processes = [
    { pid: 1, name: 'a', cpu: 10 },
    { pid: 2, name: 'b', cpu: 5 }
  ];
  const result = estimateProcessPower({ processes, gpuBusyPercents: { 2: 100 }, totalPowerW: 5, totalGpuPowerW: 10 });
  const a = result.find(r => r.pid === 1);
  assert.equal(a.estGpuPowerW, 0);
  assert.notEqual(a.estGpuPowerW, null);
});

test('estimateProcessPower filters out fully-idle processes', () => {
  const processes = [
    { pid: 1, name: 'busy', cpu: 5 },
    { pid: 2, name: 'idle', cpu: 0 }
  ];
  const result = estimateProcessPower({ processes, totalPowerW: 5, totalGpuPowerW: 0 });
  assert.equal(result.length, 1);
  assert.equal(result[0].name, 'busy');
});

test('estimateProcessPower sorts by combined estimated wattage descending', () => {
  const processes = [
    { pid: 1, name: 'low', cpu: 5 },
    { pid: 2, name: 'high', cpu: 30 }
  ];
  const result = estimateProcessPower({ processes, totalPowerW: 10, totalGpuPowerW: 0 });
  assert.equal(result[0].name, 'high');
  assert.equal(result[1].name, 'low');
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `node --test tests/process-power-estimate.test.js`
Expected: FAIL — module not found

- [ ] **Step 3: Write the implementation**

Create `branches/shared/monitoring/process-power-estimate.js`:

```js
// Pure combination of per-process CPU/GPU activity into wattage estimates.
// No I/O here — MonitorService supplies the raw samples; this module only
// does arithmetic, so it's testable with plain objects.

// Matches MonitorService.getProcesses()'s own cpu>0.1 filter, so this list
// and the existing Processes view agree on what counts as "idle."
const IDLE_CPU_THRESHOLD = 0.1;

export function computeGpuBusyPercents(previousEngineNs, currentEngineNs, deltaMs) {
  if (!previousEngineNs || !currentEngineNs || !Number.isFinite(deltaMs) || deltaMs <= 0) return {};
  const deltaSec = deltaMs / 1000;
  const result = {};
  for (const [pid, currentNs] of Object.entries(currentEngineNs)) {
    const previousNs = previousEngineNs[pid];
    if (!Number.isFinite(previousNs) || !Number.isFinite(currentNs)) continue;
    let deltaNs = currentNs - previousNs;
    if (deltaNs < 0) deltaNs = 0; // counter reset (pid reused) or wrapped
    const busySeconds = deltaNs / 1e9;
    result[pid] = Math.min(100, Math.max(0, (busySeconds / deltaSec) * 100));
  }
  return result;
}

export function estimateProcessPower({ processes, gpuBusyPercents = {}, totalPowerW = 0, totalGpuPowerW = 0 }) {
  const safeProcesses = Array.isArray(processes) ? processes : [];
  const totalCpuPercent = safeProcesses.reduce((sum, p) => sum + (Number.isFinite(p.cpu) ? p.cpu : 0), 0);
  const totalGpuPercent = Object.values(gpuBusyPercents).reduce((sum, v) => sum + (Number.isFinite(v) ? v : 0), 0);
  const gpuPowerAvailable = Number.isFinite(totalGpuPowerW) && totalGpuPowerW > 0;

  return safeProcesses
    .map(process => {
      const cpuPercent = Number.isFinite(process.cpu) ? process.cpu : 0;
      const gpuPercent = Number.isFinite(gpuBusyPercents[process.pid]) ? gpuBusyPercents[process.pid] : 0;
      const estCpuPowerW = totalCpuPercent > 0 && totalPowerW > 0
        ? totalPowerW * (cpuPercent / totalCpuPercent)
        : 0;
      const estGpuPowerW = !gpuPowerAvailable
        ? null
        : totalGpuPercent > 0
          ? totalGpuPowerW * (gpuPercent / totalGpuPercent)
          : 0;
      return {
        pid: process.pid,
        name: process.name,
        cpuPercent,
        estCpuPowerW,
        gpuPercent,
        estGpuPowerW
      };
    })
    .filter(entry => entry.cpuPercent > IDLE_CPU_THRESHOLD || entry.gpuPercent > 0)
    .sort((a, b) => (b.estCpuPowerW + (b.estGpuPowerW ?? 0)) - (a.estCpuPowerW + (a.estGpuPowerW ?? 0)));
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `node --test tests/process-power-estimate.test.js`
Expected: PASS (9 tests)

- [ ] **Step 5: Run lint**

Run: `npm run lint`
Expected: no errors.

- [ ] **Step 6: Commit**

```bash
git add branches/shared/monitoring/process-power-estimate.js tests/process-power-estimate.test.js
git commit -m "feat: add pure per-process power estimation (CPU/GPU proportional share)"
```

---

## Task 2: MonitorService GPU power + fdinfo sampling

**Files:**
- Modify: `branches/shared/monitoring/monitor-service.js`
- Test: `tests/monitor-service-gpu-power.test.js`

**Interfaces:**
- Consumes: `computeGpuBusyPercents`, `estimateProcessPower` from Task 1.
- Produces: `MonitorService.findGpuPowerPath()`, `.readGpuPowerWatts()`, `.sampleGpuEngineTimes(pids)`, `.getProcessPower()`. Consumed by Task 4 (GUI IPC) and Task 7 (TUI).

- [ ] **Step 1: Write the failing tests**

Create `tests/monitor-service-gpu-power.test.js`:

```js
import assert from 'node:assert/strict';
import test from 'node:test';
import { MonitorService } from '../branches/shared/monitoring/monitor-service.js';

test('sampleGpuEngineTimes returns a plain object keyed by pid without throwing', async () => {
  const service = new MonitorService();
  const result = await service.sampleGpuEngineTimes([process.pid, 1]);
  assert.equal(typeof result, 'object');
  assert.ok(result !== null);
  for (const value of Object.values(result)) {
    assert.ok(Number.isFinite(value) && value >= 0);
  }
});

test('sampleGpuEngineTimes ignores invalid pids without throwing', async () => {
  const service = new MonitorService();
  const result = await service.sampleGpuEngineTimes([-1, 'nope', null, undefined, 0]);
  assert.deepEqual(result, {});
});

test('findGpuPowerPath returns either null or a path ending in power1_input', async () => {
  const service = new MonitorService();
  const found = await service.findGpuPowerPath();
  assert.ok(found === null || found.endsWith('power1_input'));
});

test('readGpuPowerWatts returns a finite non-negative number', async () => {
  const service = new MonitorService();
  const watts = await service.readGpuPowerWatts();
  assert.ok(Number.isFinite(watts) && watts >= 0);
});

test('getProcessPower returns a correctly-shaped array and never throws', async () => {
  const service = new MonitorService();
  const result = await service.getProcessPower();
  assert.ok(Array.isArray(result));
  for (const entry of result) {
    assert.equal(typeof entry.pid, 'number');
    assert.equal(typeof entry.cpuPercent, 'number');
    assert.equal(typeof entry.estCpuPowerW, 'number');
    assert.equal(typeof entry.gpuPercent, 'number');
    assert.ok(entry.estGpuPowerW === null || typeof entry.estGpuPowerW === 'number');
  }
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `node --test tests/monitor-service-gpu-power.test.js`
Expected: FAIL — `service.sampleGpuEngineTimes is not a function`

- [ ] **Step 3: Add the new import and constant**

In `branches/shared/monitoring/monitor-service.js`, change the import block:

```js
import {
  LruCache, registerCache, topK, uniqueBy, internString, onCacheInvalidate
} from '../perf/index.js';
```

to:

```js
import {
  LruCache, registerCache, topK, uniqueBy, internString, onCacheInvalidate
} from '../perf/index.js';
import { computeGpuBusyPercents, estimateProcessPower } from './process-power-estimate.js';
```

Add this constant near the other module-level constants (right after `const SYSINFO_TTL_MS = 5 * 60 * 1000;`):

```js
// Matches /proc/<pid>/fdinfo's documented DRM client accounting fields.
const DRM_ENGINE_PATTERN = /^drm-engine-(gfx|compute):\s+(\d+)/;
```

- [ ] **Step 4: Add new constructor state**

Find:

```js
    this.gpuSource = undefined;      // { kind: 'nvidia' } | { kind: 'amd', path } | null
```

Add right after it:

```js
    this.gpuPowerPath = undefined;   // undefined = not probed, null = unavailable
    this.lastGpuProcessSample = null; // { engineNs: {[pid]: number}, timestamp } for per-process GPU busy% deltas
```

- [ ] **Step 5: Add the new methods**

Add these methods right after `readGpuUsage()` ends (right before the `// Reads /proc/sys/vm/swappiness` comment):

```js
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
      console.error('getProcessPower failed:', error);
      return [];
    }
  }

```

- [ ] **Step 6: Run the tests to verify they pass**

Run: `node --test tests/monitor-service-gpu-power.test.js`
Expected: PASS (5 tests)

- [ ] **Step 7: Run the full suite and lint**

Run: `npm test && npm run lint`
Expected: all PASS (this file is imported by `tests/monitor-service.test.js` too — confirm no regression there).

- [ ] **Step 8: Commit**

```bash
git add branches/shared/monitoring/monitor-service.js tests/monitor-service-gpu-power.test.js
git commit -m "feat: add GPU power sensor discovery and per-process fdinfo sampling to MonitorService"
```

---

## Task 3: Powertop cross-check service

**Files:**
- Create: `branches/shared/monitoring/powertop-service.js`
- Test: `tests/powertop-service.test.js`

**Interfaces:**
- Produces: `isRunningAsRoot()`, `parsePowertopCsv(csvText) => {available, byName}`, `class PowertopService` with `refresh()`, `getProcessEstimates()`; singleton export `powertop`. Consumed by Task 4 (GUI IPC) and Task 7 (TUI).

- [ ] **Step 1: Write the failing tests**

Create `tests/powertop-service.test.js`:

```js
import assert from 'node:assert/strict';
import test from 'node:test';
import { parsePowertopCsv, isRunningAsRoot } from '../branches/shared/monitoring/powertop-service.js';

test('isRunningAsRoot returns a boolean', () => {
  assert.equal(typeof isRunningAsRoot(), 'boolean');
});

test('parsePowertopCsv finds a semicolon-delimited power/process table', () => {
  // Representative sample based on documented PowerTOP CSV structure — NOT
  // verified against a live sudo run in this environment (no root
  // available in the session that wrote this parser). If real output uses
  // different column names, the header-driven lookup below should still
  // find them as long as they contain "power"/"watt"/"pw" and
  // "description"/"process"/"name" — if not, this degrades to unavailable
  // rather than misattributing wattage, which is the safe failure mode.
  const csv = [
    'PowerTOP 2.15',
    '',
    'Usage;Events/s;Category;Description;PW Estimate',
    '0.0%;12.0;Process;chromium;450 mW',
    '0.0%;3.0;Process;lutris;1.2 W',
    ''
  ].join('\n');
  const result = parsePowertopCsv(csv);
  assert.equal(result.available, true);
  assert.equal(result.byName['chromium'], 0.45);
  assert.equal(result.byName['lutris'], 1.2);
});

test('parsePowertopCsv finds a comma-delimited table too', () => {
  const csv = [
    'Usage,Events/s,Category,Description,Power Est.',
    '0.0%,1.0,Process,firefox,10 mW'
  ].join('\n');
  const result = parsePowertopCsv(csv);
  assert.equal(result.available, true);
  assert.equal(result.byName['firefox'], 0.01);
});

test('parsePowertopCsv reports unavailable for output with no recognizable header', () => {
  const csv = 'just;some;random;csv;data\n1;2;3;4;5';
  assert.deepEqual(parsePowertopCsv(csv), { available: false, byName: {} });
});

test('parsePowertopCsv reports unavailable for empty or missing input', () => {
  assert.deepEqual(parsePowertopCsv(''), { available: false, byName: {} });
  assert.deepEqual(parsePowertopCsv(null), { available: false, byName: {} });
});

test('parsePowertopCsv skips malformed rows without throwing and without false positives', () => {
  const csv = [
    'Usage;Description;Power Est.',
    'garbage row with wrong column count',
    '0.0%;chromium;not-a-number'
  ].join('\n');
  const result = parsePowertopCsv(csv);
  assert.equal(result.available, false); // no valid rows extracted from this header
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `node --test tests/powertop-service.test.js`
Expected: FAIL — module not found

- [ ] **Step 3: Write the implementation**

Create `branches/shared/monitoring/powertop-service.js`:

```js
// Optional sudo-mode cross-check: powertop's own per-process power
// estimates, parsed defensively since this environment could not run a real
// `sudo powertop` to verify the exact CSV column layout (see the design
// doc's "Known risk" note). Column lookup is header-driven, never
// fixed-position, so a differently-worded but structurally similar report
// still parses; if nothing recognizable is found, the whole refresh reports
// unavailable rather than showing a wrong number.
import { execFile } from 'child_process';
import { promisify } from 'util';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';

const execFileAsync = promisify(execFile);
const REFRESH_INTERVAL_MS = 60_000;
const SAMPLE_SECONDS = 5;
const POWER_VALUE_PATTERN = /([\d.]+)\s*(m?W)\b/i;

export function isRunningAsRoot() {
  return typeof process.getuid === 'function' && process.getuid() === 0;
}

function splitCsvLine(line, delimiter) {
  return line.split(delimiter).map(cell => cell.trim());
}

function detectDelimiter(lines) {
  const semicolonHits = lines.filter(line => line.includes(';')).length;
  const commaHits = lines.filter(line => line.includes(',')).length;
  return semicolonHits >= commaHits ? ';' : ',';
}

function isPowerColumn(header) {
  return /power|watt|\bpw\b/i.test(header);
}

function isNameColumn(header) {
  return /description|process|name/i.test(header);
}

function parsePowerValue(text) {
  const match = POWER_VALUE_PATTERN.exec(text ?? '');
  if (!match) return null;
  const value = parseFloat(match[1]);
  if (!Number.isFinite(value)) return null;
  return /mW/i.test(match[2]) ? value / 1000 : value;
}

export function parsePowertopCsv(csvText) {
  const lines = String(csvText ?? '').split('\n').map(line => line.trim()).filter(Boolean);
  if (lines.length === 0) return { available: false, byName: {} };
  const delimiter = detectDelimiter(lines);

  for (let i = 0; i < lines.length; i++) {
    const cells = splitCsvLine(lines[i], delimiter);
    const powerIndex = cells.findIndex(isPowerColumn);
    const nameIndex = cells.findIndex(isNameColumn);
    if (powerIndex === -1 || nameIndex === -1) continue;

    const byName = {};
    for (let j = i + 1; j < lines.length; j++) {
      const row = splitCsvLine(lines[j], delimiter);
      if (row.length <= Math.max(powerIndex, nameIndex)) continue;
      const watts = parsePowerValue(row[powerIndex]);
      const name = row[nameIndex]?.toLowerCase();
      if (watts != null && name) byName[name] = watts;
    }
    if (Object.keys(byName).length > 0) return { available: true, byName };
  }
  return { available: false, byName: {} };
}

export class PowertopService {
  constructor() {
    this.lastReport = { available: false, byName: {} };
    this.lastRefreshedAt = 0;
    this.refreshInFlight = null;
  }

  getProcessEstimates() {
    return this.lastReport;
  }

  async refresh() {
    if (!isRunningAsRoot()) return this.lastReport;
    if (Date.now() - this.lastRefreshedAt < REFRESH_INTERVAL_MS) return this.lastReport;
    if (this.refreshInFlight) return this.refreshInFlight;

    this.refreshInFlight = this.runPowertop()
      .then(report => {
        this.lastReport = report;
        this.lastRefreshedAt = Date.now();
        return report;
      })
      .catch(error => {
        console.warn('Powertop refresh failed:', error?.message || error);
        this.lastReport = { available: false, byName: {} };
        this.lastRefreshedAt = Date.now();
        return this.lastReport;
      })
      .finally(() => {
        this.refreshInFlight = null;
      });
    return this.refreshInFlight;
  }

  async runPowertop() {
    const tmpFile = path.join(os.tmpdir(), `pmm-powertop-${process.pid}-${Date.now()}.csv`);
    try {
      await execFileAsync('powertop', [
        `--csv=${tmpFile}`, `--time=${SAMPLE_SECONDS}`
      ], { timeout: (SAMPLE_SECONDS + 10) * 1000 });
      const csvText = await fs.readFile(tmpFile, 'utf8');
      return parsePowertopCsv(csvText);
    } finally {
      await fs.unlink(tmpFile).catch(() => {});
    }
  }
}

export const powertop = new PowertopService();
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `node --test tests/powertop-service.test.js`
Expected: PASS (6 tests)

- [ ] **Step 5: Run lint**

Run: `npm run lint`
Expected: no errors.

- [ ] **Step 6: Commit**

```bash
git add branches/shared/monitoring/powertop-service.js tests/powertop-service.test.js
git commit -m "feat: add sudo-mode powertop CSV cross-check (defensive, header-driven parser)"
```

---

## Task 4: GUI IPC wiring

**Files:**
- Modify: `branches/gui/main.js`
- Modify: `branches/gui/preload.cjs`

**Interfaces:**
- Consumes: `monitor.getProcessPower()` (Task 2), `powertop` singleton (Task 3).
- Produces: `window.api.getProcessPower() => Promise<Array>`, `window.api.getPowertopEstimates() => Promise<{available, byName}>`. Consumed by Task 6.

- [ ] **Step 1: Add the powertop import to `main.js`**

In `branches/gui/main.js`, add near the other backend-layer imports:

```js
import monitor from '../shared/monitoring/monitor-service.js';
import tuning from '../shared/tuning/tuning-service.js';
import diagnosis from '../shared/diagnosis/diagnosis-service.js';
import { powertop } from '../shared/monitoring/powertop-service.js';
```

- [ ] **Step 2: Add the two new IPC handlers**

Add right after the existing `ipcMain.handle('getTranslations', ...)` line:

```js
ipcMain.handle('getTranslations', () => TRANSLATIONS);

ipcMain.handle('getProcessPower', async () => {
  try {
    return await monitor.getProcessPower();
  } catch (error) {
    console.warn('IPC getProcessPower failed:', sanitizeErrorMessage(error));
    return [];
  }
});

ipcMain.handle('getPowertopEstimates', async () => {
  try {
    await powertop.refresh();
    return powertop.getProcessEstimates();
  } catch (error) {
    console.warn('IPC getPowertopEstimates failed:', sanitizeErrorMessage(error));
    return { available: false, byName: {} };
  }
});
```

- [ ] **Step 3: Expose the two channels in `preload.cjs`**

In `branches/gui/preload.cjs`, change:

```js
const ALLOWED_CHANNELS = new Set([
  'getServices', 'getProcesses', 'getSystemStats', 'getExtendedStats',
  'stopService', 'startService', 'killProcess', 'applyProfile',
  'getCurrentProfileKey', 'getDiagnosticFindings', 'applyDiagnosisFix',
  'getTranslations'
]);
```

to:

```js
const ALLOWED_CHANNELS = new Set([
  'getServices', 'getProcesses', 'getSystemStats', 'getExtendedStats',
  'stopService', 'startService', 'killProcess', 'applyProfile',
  'getCurrentProfileKey', 'getDiagnosticFindings', 'applyDiagnosisFix',
  'getTranslations', 'getProcessPower', 'getPowertopEstimates'
]);
```

Add to the exposed `api` object, right after `getTranslations: () => invoke('getTranslations'),`:

```js
  getTranslations: () => invoke('getTranslations'),
  getProcessPower: () => invoke('getProcessPower'),
  getPowertopEstimates: () => invoke('getPowertopEstimates'),
```

- [ ] **Step 4: Run the full test suite and lint**

Run: `npm test && npm run lint`
Expected: all PASS.

- [ ] **Step 5: Commit**

```bash
git add branches/gui/main.js branches/gui/preload.cjs
git commit -m "feat: wire getProcessPower/getPowertopEstimates IPC channels"
```

---

## Task 5: GUI Power tab (view + markup + locale)

**Files:**
- Create: `branches/gui/gui-power.js`
- Modify: `branches/gui/enhanced-index.html`
- Modify: `branches/gui/locales/en.json`
- Modify: `branches/gui/locales/ar.json`

**Interfaces:**
- Produces: `class PowerView` with `constructor({ getProcessPower, getPowertopEstimates })`, `mount()`, `destroy()`, `async refresh()`, `render()`. Consumed by Task 6.
- Reuses existing CSS classes only (`.service-item`, `.item-info`, `.item-name`, `.item-description`, `.action-btn`, `.pill`, `.seg`, `.seg-btn`, `.monitor-controls`, `.monitor-control`) — no new stylesheet needed.

- [ ] **Step 1: Add the new locale keys**

In `branches/gui/locales/en.json`, add:

```json
"power": "Power",
"powerHint": "Estimated per-process CPU and GPU power draw, based on CPU% share and real GPU engine-time sampling.",
"powerSampling": "Sampling CPU/GPU power…",
"powerFailed": "Failed to sample process power.",
"powerSortBy": "Sort by",
"powerSortCombined": "Combined",
"powerSortCpu": "CPU",
"powerSortGpu": "GPU",
"powerRefresh": "Refresh",
"powerNoConsumers": "No active CPU/GPU consumers detected.",
"powerNotAvailable": "n/a",
"powerCpuLabel": "CPU",
"powerGpuLabel": "GPU",
"powerPowertopHint": "Cross-check from powertop (sudo mode only)"
```

In `branches/gui/locales/ar.json`, add:

```json
"power": "الطاقة",
"powerHint": "تقدير استهلاك طاقة المعالج والمعالج الرسومي لكل عملية، بناءً على حصة استخدام المعالج وقياس فعلي لوقت محرك المعالج الرسومي.",
"powerSampling": "جارٍ أخذ عينة من طاقة المعالج/المعالج الرسومي…",
"powerFailed": "فشل أخذ عينة من طاقة العملية.",
"powerSortBy": "الترتيب حسب",
"powerSortCombined": "الإجمالي",
"powerSortCpu": "المعالج",
"powerSortGpu": "المعالج الرسومي",
"powerRefresh": "تحديث",
"powerNoConsumers": "لم يتم اكتشاف أي مستهلكين نشطين للمعالج/المعالج الرسومي.",
"powerNotAvailable": "غير متاح",
"powerCpuLabel": "المعالج",
"powerGpuLabel": "المعالج الرسومي",
"powerPowertopHint": "تدقيق مقارن من powertop (وضع sudo فقط)"
```

- [ ] **Step 2: Add the tab button and panel to `enhanced-index.html`**

Add the tab button right after the Diagnostics tab button:

```html
<button type="button" class="tab-btn" id="tab-diagnostics" data-tab="diagnostics" role="tab" aria-controls="diagnostics" aria-selected="false" tabindex="-1" data-i18n="diagnostics">Diagnostics</button>
<button type="button" class="tab-btn" id="tab-power" data-tab="power" role="tab" aria-controls="power" aria-selected="false" tabindex="-1" data-i18n="power">Power</button>
<button type="button" class="tab-btn" id="tab-info" data-tab="info" role="tab" aria-controls="info" aria-selected="false" tabindex="-1" data-i18n="info">Info</button>
```

Add the tab-content panel right after the Diagnostics tab-content `</div>` and before the Info tab-content:

```html
<!-- Power Tab -->
<div id="power" class="tab-content" role="tabpanel" aria-labelledby="tab-power" hidden>
  <h2 data-i18n="power">Power</h2>
  <p class="monitor-hint" data-i18n="powerHint">Estimated per-process CPU and GPU power draw, based on CPU% share and real GPU engine-time sampling.</p>
  <div id="power-content" role="list" aria-busy="true">
    <div class="loading">Sampling CPU/GPU power…</div>
  </div>
</div>
```

- [ ] **Step 3: Create `gui-power.js`**

Create `branches/gui/gui-power.js`:

```js
// The GUI's Per-Process Power view: fetches CPU/GPU power estimates from
// the Monitoring layer and renders them as a ranked list, following the
// same mount/refresh/render shape and card markup as gui-diagnostics.js.
import { escapeHtml, loadingState, emptyState } from './gui-dom.js';
import { t } from './i18n.js';

const SORT_OPTIONS = {
  combined: (a, b) => (b.estCpuPowerW + (b.estGpuPowerW ?? 0)) - (a.estCpuPowerW + (a.estGpuPowerW ?? 0)),
  cpu: (a, b) => b.estCpuPowerW - a.estCpuPowerW,
  gpu: (a, b) => (b.estGpuPowerW ?? -1) - (a.estGpuPowerW ?? -1)
};
const MAX_VISIBLE_ENTRIES = 20;

export class PowerView {
  constructor({ getProcessPower, getPowertopEstimates }) {
    this.getProcessPower = getProcessPower;
    this.getPowertopEstimates = getPowertopEstimates;
    this.root = null;
    this.entries = [];
    this.powertop = { available: false, byName: {} };
    this.sortBy = 'combined';
    this.listeners = null;
  }

  mount() {
    this.root = document.getElementById('power-content');
    if (!this.root) return;
    this.root.setAttribute('aria-live', 'polite');
    this.root.setAttribute('aria-busy', 'false');
    this.listeners = new AbortController();
    this.root.addEventListener('click', (e) => {
      const sortBtn = e.target.closest('[data-power-sort]');
      if (sortBtn) {
        this.sortBy = sortBtn.dataset.powerSort;
        this.render();
        return;
      }
      if (e.target.closest('[data-power-refresh]')) {
        this.refresh().catch(err => console.warn('Power refresh failed:', err));
      }
    }, { signal: this.listeners.signal });
  }

  destroy() {
    this.listeners?.abort();
    this.listeners = null;
    this.root = null;
    this.entries = [];
  }

  async refresh() {
    if (!this.root) return;
    this.root.setAttribute('aria-busy', 'true');
    this.root.innerHTML = loadingState(t('powerSampling'), { skeleton: true });
    try {
      const [entries, powertopEstimates] = await Promise.all([
        this.getProcessPower(),
        this.getPowertopEstimates()
      ]);
      this.entries = Array.isArray(entries) ? entries : [];
      this.powertop = powertopEstimates && typeof powertopEstimates === 'object'
        ? powertopEstimates
        : { available: false, byName: {} };
    } catch (e) {
      console.warn('Power fetch failed:', e);
      this.root.innerHTML = `
        ${loadingState(t('powerFailed'), { error: true })}
        <button type="button" class="action-btn" data-power-refresh>${escapeHtml(t('retry'))}</button>`;
      this.root.setAttribute('aria-busy', 'false');
      return;
    }
    this.render();
  }

  render() {
    if (!this.root) return;
    const sorted = [...this.entries].sort(SORT_OPTIONS[this.sortBy] ?? SORT_OPTIONS.combined);
    const visible = sorted.slice(0, MAX_VISIBLE_ENTRIES);

    const sortButton = (key, labelKey) =>
      `<button type="button" class="seg-btn" data-power-sort="${key}" aria-pressed="${this.sortBy === key}">${escapeHtml(t(labelKey))}</button>`;

    const controls = `
      <div class="monitor-controls">
        <div class="monitor-control">
          <span>${escapeHtml(t('powerSortBy'))}</span>
          <div class="seg">
            ${sortButton('combined', 'powerSortCombined')}
            ${sortButton('cpu', 'powerSortCpu')}
            ${sortButton('gpu', 'powerSortGpu')}
          </div>
        </div>
        <button type="button" class="action-btn" data-power-refresh>${escapeHtml(t('powerRefresh'))}</button>
      </div>`;

    if (visible.length === 0) {
      this.root.innerHTML = controls + emptyState(t('powerNoConsumers'), { icon: '🔋' });
      this.root.setAttribute('aria-busy', 'false');
      return;
    }

    const rows = visible.map(entry => {
      const gpuPowerLabel = entry.estGpuPowerW == null
        ? t('powerNotAvailable')
        : `${entry.estGpuPowerW.toFixed(1)} W`;
      const powertopWatts = this.powertop.available
        ? this.powertop.byName?.[entry.name?.toLowerCase()]
        : undefined;
      const powertopBadge = powertopWatts != null
        ? `<span class="pill" title="${escapeHtml(t('powerPowertopHint'))}">powertop: ${powertopWatts.toFixed(2)} W</span>`
        : '';
      return `
        <div class="service-item" role="listitem">
          <div class="service-item-header">
            <div class="item-info">
              <span class="item-name">${escapeHtml(entry.name)} <span class="item-description">PID ${entry.pid}</span></span>
              <span class="item-description">
                ${escapeHtml(t('powerCpuLabel'))} ${entry.cpuPercent.toFixed(1)}% — ${entry.estCpuPowerW.toFixed(1)} W
                &nbsp;·&nbsp;
                ${escapeHtml(t('powerGpuLabel'))} ${entry.gpuPercent.toFixed(1)}% — ${gpuPowerLabel}
                ${powertopBadge}
              </span>
            </div>
          </div>
        </div>`;
    }).join('');

    this.root.innerHTML = controls + `<div class="services-list" role="list">${rows}</div>`;
    this.root.setAttribute('aria-busy', 'false');
  }
}
```

- [ ] **Step 4: Run lint**

Run: `npm run lint`
Expected: no errors on the new file.

- [ ] **Step 5: Commit**

```bash
git add branches/gui/gui-power.js branches/gui/enhanced-index.html \
  branches/gui/locales/en.json branches/gui/locales/ar.json
git commit -m "feat: add GUI Power tab (per-process CPU/GPU estimates + optional powertop cross-check)"
```

---

## Task 6: Wire the Power tab into `gui-renderer.js`

**Files:**
- Modify: `branches/gui/gui-renderer.js`

**Interfaces:**
- Consumes: `PowerView` (Task 5), `window.api.getProcessPower`/`getPowertopEstimates` (Task 4).

- [ ] **Step 1: Import `PowerView`**

Add after the existing `DiagnosticsView` import:

```js
import { DiagnosticsView } from './gui-diagnostics.js';
import { PowerView } from './gui-power.js';
```

- [ ] **Step 2: Instantiate and mount it alongside Diagnostics**

Find:

```js
    this.diagnostics = new DiagnosticsView({
      getFindings: () => recovery.run('diagnostics', () => window.api.getDiagnosticFindings(), { retries: 1 }),
      onApplyFix: (findingId) => this.applyDiagnosisFix(findingId)
    });
```

Add right after it:

```js
    this.power = new PowerView({
      getProcessPower: () => recovery.run('process-power', () => window.api.getProcessPower(), { retries: 1 }),
      getPowertopEstimates: () => recovery.run('powertop-estimates', () => window.api.getPowertopEstimates(), { retries: 1 })
    });
```

Find:

```js
    this.monitor.mount();
    this.diagnostics.mount();
```

Change to:

```js
    this.monitor.mount();
    this.diagnostics.mount();
    this.power.mount();
```

- [ ] **Step 3: Add cleanup in `destroy()`**

Find:

```js
    this.monitor.destroy?.();
    this.diagnostics.destroy?.();
```

Change to:

```js
    this.monitor.destroy?.();
    this.diagnostics.destroy?.();
    this.power?.destroy?.();
```

- [ ] **Step 4: Add a `refreshPower()` method**

Find `refreshDiagnostics()`:

```js
  refreshDiagnostics() {
    return this.diagnostics.refresh();
  }
```

Add right after it:

```js
  refreshPower() {
    return this.power.refresh();
  }
```

- [ ] **Step 5: Refresh on tab switch**

Find in `switchTab`:

```js
    if (tab === 'diagnostics') {
      this.refreshDiagnostics()?.catch?.(err => console.warn('Diagnostics lazy refresh failed:', err));
    }
```

Add right after it:

```js
    if (tab === 'power') {
      this.refreshPower()?.catch?.(err => console.warn('Power lazy refresh failed:', err));
    }
```

- [ ] **Step 6: Verify the sandboxed import graph**

Run: `node --test tests/gui-import-graph.test.js`
Expected: PASS — `gui-power.js` only imports `./gui-dom.js` and `./i18n.js`, both already relative/browser-safe.

- [ ] **Step 7: Run the full test suite and lint**

Run: `npm test && npm run lint`
Expected: all PASS.

- [ ] **Step 8: Manual smoke test**

Run: `npm run start:gui`
Expected: a "Power" tab appears between "Diagnostics" and "Info". Clicking it shows a loading state, then a ranked list of processes with CPU%/Est. CPU Power and GPU%/Est. GPU Power (likely "n/a" for GPU power unless running as root — see Task 3's design). Clicking the "CPU"/"GPU"/"Combined" sort buttons reorders the list; clicking "Refresh" re-samples.

- [ ] **Step 9: Commit**

```bash
git add branches/gui/gui-renderer.js
git commit -m "feat: wire PowerView into gui-renderer.js"
```

---

## Task 7: TUI `p` screen

**Files:**
- Modify: `branches/tui/tui-app.js`

**Interfaces:**
- Consumes: `monitor.getProcessPower()` (Task 2), `powertop`/`isRunningAsRoot` (Task 3).

This follows `showDiagnostics()`'s simpler `this.ask()`-loop convention (readline-based, Enter works normally) rather than a raw-mode live-redraw loop, since this is a ranked snapshot refreshed on demand (`r`), not a continuously-live chart.

- [ ] **Step 1: Add the import**

Add near the other shared-monitoring imports (after `import { recovery } from '../shared/error-recovery.js';`):

```js
import { powertop, isRunningAsRoot } from '../shared/monitoring/powertop-service.js';
```

- [ ] **Step 2: Add the `'p'` main-menu shortcut**

Find:

```js
      case 'm': await this.showSystemMonitor(); break;
      case 'g': await this.showDiagnostics(); break;
```

Change to:

```js
      case 'm': await this.showSystemMonitor(); break;
      case 'g': await this.showDiagnostics(); break;
      case 'p': await this.showPower(); break;
```

- [ ] **Step 3: Update the compact-menu, detailed-menu, and help-screen strings**

Find (compact menu):

```js
        `${dim}6 Custom · 7 Services · 8 Processes · 9 Themes · m Monitor · g Diagnostics · ` +
```

Change to:

```js
        `${dim}6 Custom · 7 Services · 8 Processes · 9 Themes · m Monitor · g Diagnostics · p Power · ` +
```

Find (detailed menu):

```js
    console.log(`│  g. 🩺 ${bold}Diagnostics${reset} ${dim}— conflicts, drift, thermal warnings...${reset}`);
```

Add right after:

```js
    console.log(`│  p. 🔋 ${bold}Power${reset} ${dim}— estimated per-process CPU/GPU power draw${reset}`);
```

Find (help screen):

```js
    console.log(`│   ${dim}g${reset}               ${dim}—${reset} Diagnostics`);
```

Add right after:

```js
    console.log(`│   ${dim}p${reset}               ${dim}—${reset} Per-Process Power`);
```

- [ ] **Step 4: Add the `showPower()` method**

Add this new method right after `showDiagnostics()`:

```js
  async showPower() {
    while (this.running) {
      this.clear();
      this.printHeader();
      const { bold, dim, reset } = this.theme;

      console.log(`${bold}🔋 Per-Process Power${reset}`);
      console.log(`${dim}Estimated CPU/GPU power draw per process (proportional share, not true metering).${reset}\n`);
      this.showLoading('Sampling CPU/GPU power');

      let entries = [];
      let powertopEstimates = { available: false, byName: {} };
      try {
        entries = await monitor.getProcessPower();
        if (isRunningAsRoot()) {
          await powertop.refresh();
          powertopEstimates = powertop.getProcessEstimates();
        }
        this.clearLoading();
      } catch (error) {
        this.clearLoading();
        this.showError(`Failed to sample process power: ${error.message}`);
      }

      if (entries.length === 0) {
        console.log(`${dim}No active CPU/GPU consumers detected.${reset}`);
      } else {
        entries.slice(0, 15).forEach((entry, idx) => {
          const gpuLabel = entry.estGpuPowerW == null ? 'n/a' : `${entry.estGpuPowerW.toFixed(1)}W`;
          const powertopWatts = powertopEstimates.available
            ? powertopEstimates.byName[entry.name?.toLowerCase()]
            : undefined;
          const powertopLabel = powertopWatts != null ? ` ${dim}(powertop: ${powertopWatts.toFixed(2)}W)${reset}` : '';
          console.log(
            `${String(idx + 1).padStart(2)}. ${entry.name.substring(0, 20).padEnd(20)} ` +
            `${dim}CPU${reset} ${entry.cpuPercent.toFixed(1).padStart(5)}%  ` +
            `${dim}Est.${reset} ${entry.estCpuPowerW.toFixed(1)}W  ` +
            `${dim}GPU${reset} ${entry.gpuPercent.toFixed(1).padStart(5)}%  ` +
            `${dim}Est.${reset} ${gpuLabel}${powertopLabel}`
          );
        });
      }

      console.log(`\n${dim}Commands: r refresh · Enter back${reset}`);
      const answer = (await this.ask(`${this.theme.primary}> ${reset}`)).toLowerCase();
      if (!this.running || answer === '') return;
      if (answer === 'r') continue;
    }
  }
```

- [ ] **Step 5: Run the full test suite and lint**

Run: `npm test && npm run lint`
Expected: all PASS.

- [ ] **Step 6: Manual smoke test**

Run: `npm run start:tui`
Expected: press `p` from the main menu; the Power screen appears with a ranked process list showing CPU%/Est. power and GPU%/Est. power (likely "n/a" for GPU power unless running via `npm run start:tui-sudo`). Press `r` to re-sample. Press Enter to return to the main menu.

- [ ] **Step 7: Commit**

```bash
git add branches/tui/tui-app.js
git commit -m "feat: add TUI Power screen (p key)"
```

---

## Task 8: Final integration pass

**Files:**
- Modify: `AGENTS.md`

**Interfaces:** none (documentation + verification only).

- [ ] **Step 1: Run the full suite one more time**

Run: `npm test`
Expected: all tests PASS, including the 20 new tests added across Tasks 1–3 (9 + 5 + 6).

Run: `npm run lint`
Expected: no errors.

- [ ] **Step 2: Update `AGENTS.md` §3**

Add a new bullet to the "Already implemented" list:

```markdown
- ✅ Per-Process Power Attribution: `branches/shared/monitoring/{process-power-estimate,powertop-service}.js`
  + `MonitorService.{findGpuPowerPath,readGpuPowerWatts,sampleGpuEngineTimes,getProcessPower}`
  (fdinfo-based real per-process GPU engine%, proportional CPU/GPU wattage estimates,
  optional sudo-mode powertop CSV cross-check — parser unverified against a live
  powertop run, degrades to unavailable rather than showing wrong numbers). GUI
  Power tab (`branches/gui/gui-power.js`), TUI Power screen (`p` key in `tui-app.js`).
```

Update the `Last updated:` line near the top of `AGENTS.md` to today's date.

- [ ] **Step 3: Commit**

```bash
git add AGENTS.md
git commit -m "docs: record Per-Process Power Attribution in AGENTS.md"
```
