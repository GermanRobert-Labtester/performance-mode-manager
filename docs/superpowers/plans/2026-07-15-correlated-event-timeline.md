# Correlated Event Timeline Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give both the GUI and TUI a "Correlated Event Timeline" that keeps a rolling history of CPU/RAM/GPU/temp samples, ingests kernel/system log events (journalctl, falling back to dmesg), and visually + textually correlates metric spikes with nearby log events — so a lag spike's cause (i2c timeout, amdgpu DMCUB error, Bluetooth hiccup, ...) is visible at a glance instead of requiring manual log cross-referencing afterward.

**Architecture:** Three new pure/shared modules in `branches/shared/monitoring/` (a metric ring-buffer, a kernel-log classifier+parser+service, and a spike/event correlator), wired into a new GUI "Timeline" tab (canvas chart) and a new TUI `t` screen (block-glyph sparklines), both backed by an always-rendered accessible text list so screen-reader/no-color users get full value.

**Tech Stack:** Node.js (`child_process.execFile`, no shell strings), vanilla DOM + Canvas 2D API (no new npm dependency), `node --test` for tests. Follows the existing three-layer (monitoring/tuning/diagnosis) backend split and each frontend's existing tab/screen conventions.

**Design doc:** `docs/superpowers/specs/2026-07-15-correlated-event-timeline-design.md` — read it for the full rationale; this plan implements it task-by-task.

## Global Constraints

- Never build shell command strings — always `execFile(cmd, [args])`, matching `branches/shared/monitoring/monitor-service.js`'s existing convention.
- No new npm dependencies (no chart library) — per the design doc's non-goals and this repo's zero-new-runtime-deps posture.
- No persistence of raw metric samples or log lines to disk — everything is in-memory, resets on restart.
- GUI Timeline resolution options are `[2000, 5000, 10000]` ms (GUI's stats poll is a fixed 2000ms constant); TUI Timeline resolution options are `[1000, 2000, 5000, 10000]` ms (TUI already supports faster real polling inside a screen's own interval). Do not make these match — this asymmetry is intentional (see design doc Goal 1).
- Window options are `[300000, 600000, 1800000]` ms (5/10/30 min) on both frontends.
- Correlation window between a spike and a kernel event is a fixed constant, `5000` ms — not user-configurable.
- Every visual-only signal (canvas line, marker, shaded band) must have an equivalent always-rendered text representation — this app already treats color/shape-only signaling as a defect (Diagnostics findings, notification severities).
- `npm test` and `npm run lint` must stay clean after every task.

---

## Task 1: Export the thermal warning threshold so Monitoring and Diagnosis share one constant

**Files:**
- Modify: `branches/shared/diagnosis/rules/thermal.js`

**Interfaces:**
- Produces: `export const THERMAL_WARNING_C = 60` — consumed by Task 4's `metric-history.js`, so the Timeline's temperature-spike threshold and the Diagnostics thermal-warning finding never drift apart.

- [ ] **Step 1: Change the constant to a named export**

In `branches/shared/diagnosis/rules/thermal.js`, change line 4 from:

```js
const THERMAL_WARNING_C = 60;
```

to:

```js
export const THERMAL_WARNING_C = 60;
```

Leave `THERMAL_CRITICAL_C` (line 5) and the rest of the file unchanged.

- [ ] **Step 2: Run the existing test suite to confirm nothing broke**

Run: `npm test`
Expected: all existing tests still PASS (this is a pure additive export; `thermalRule` itself is untouched).

- [ ] **Step 3: Commit**

```bash
git add branches/shared/diagnosis/rules/thermal.js
git commit -m "refactor: export THERMAL_WARNING_C so Timeline can share the Diagnostics threshold"
```

---

## Task 2: Kernel event classifier (pure)

**Files:**
- Create: `branches/shared/monitoring/kernel-event-classifier.js`
- Test: `tests/kernel-event-classifier.test.js`

**Interfaces:**
- Produces: `classifySubsystem(message: string) => { id: string, label: string }`, `priorityToSeverity(priority: number) => 'critical'|'error'|'warning'|'info'`, `classifyEvent({ message, priority }) => { subsystem, subsystemLabel, severity }`. Consumed by Task 3's `kernel-log-parser.js`.

- [ ] **Step 1: Write the failing tests**

Create `tests/kernel-event-classifier.test.js`:

```js
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  classifySubsystem, priorityToSeverity, classifyEvent
} from '../branches/shared/monitoring/kernel-event-classifier.js';

test('classifySubsystem identifies an i2c timeout message', () => {
  const result = classifySubsystem('i2c_designware_platform: Timeout waiting for bus ready');
  assert.equal(result.id, 'i2c');
});

test('classifySubsystem identifies an amdgpu DMCUB error before the generic amdgpu rule', () => {
  const result = classifySubsystem('amdgpu 0000:03:00.0: [drm] DMCUB is not responding, resetting');
  assert.equal(result.id, 'amdgpu-dmcub');
});

test('classifySubsystem identifies a generic amdgpu message', () => {
  const result = classifySubsystem('amdgpu 0000:03:00.0: [drm] VM fault');
  assert.equal(result.id, 'amdgpu');
});

test('classifySubsystem identifies a Bluetooth driver hiccup', () => {
  const result = classifySubsystem('Bluetooth: hci0: urb 0000000012345678 failed with status -110');
  assert.equal(result.id, 'bluetooth');
});

test('classifySubsystem falls back to other for unrecognized messages', () => {
  const result = classifySubsystem('systemd[1]: Started Daily apt download activities.');
  assert.equal(result.id, 'other');
});

test('priorityToSeverity collapses syslog priority 0-7 into four severities', () => {
  assert.equal(priorityToSeverity(0), 'critical');
  assert.equal(priorityToSeverity(2), 'critical');
  assert.equal(priorityToSeverity(3), 'error');
  assert.equal(priorityToSeverity(4), 'warning');
  assert.equal(priorityToSeverity(6), 'info');
  assert.equal(priorityToSeverity(NaN), 'info');
});

test('classifyEvent combines subsystem classification and severity', () => {
  const result = classifyEvent({ message: 'amdgpu 0000:03:00.0: [drm] DMCUB is not responding', priority: 3 });
  assert.deepEqual(result, {
    subsystem: 'amdgpu-dmcub',
    subsystemLabel: 'AMD GPU (DMCUB)',
    severity: 'error'
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `node --test tests/kernel-event-classifier.test.js`
Expected: FAIL — `Cannot find module '../branches/shared/monitoring/kernel-event-classifier.js'`

- [ ] **Step 3: Write the implementation**

Create `branches/shared/monitoring/kernel-event-classifier.js`:

```js
// Classifies raw kernel/system log messages by subsystem and collapses
// syslog priority into a UI severity, so the GUI canvas overlay and the TUI
// sparkline markers share one classification instead of two.

// Ordered: first match wins. amdgpu-dmcub must precede the generic amdgpu
// rule, or a DMCUB message would just be classified as generic amdgpu.
const SUBSYSTEM_RULES = [
  { id: 'amdgpu-dmcub', label: 'AMD GPU (DMCUB)', pattern: /amdgpu.*(dmcub|dmub)/i },
  { id: 'amdgpu', label: 'AMD GPU', pattern: /amdgpu/i },
  { id: 'i2c', label: 'I2C', pattern: /i2c/i },
  { id: 'bluetooth', label: 'Bluetooth', pattern: /bluetooth|hci\d/i },
  { id: 'usb', label: 'USB', pattern: /\busb\d?\b/i },
  { id: 'thermal', label: 'Thermal', pattern: /thermal/i },
  { id: 'oom', label: 'Out of memory', pattern: /out of memory|oom[-_]kill/i },
  { id: 'acpi', label: 'ACPI', pattern: /\bacpi\b/i },
  { id: 'disk', label: 'Disk/Storage', pattern: /\b(ata\d|nvme\d|sd[a-z])\b/i },
  { id: 'network', label: 'Network', pattern: /\b(eth\d|wlan\d|iwlwifi|r8169|e1000)\b/i }
];

export function classifySubsystem(message) {
  const text = String(message ?? '');
  for (const rule of SUBSYSTEM_RULES) {
    if (rule.pattern.test(text)) return { id: rule.id, label: rule.label };
  }
  return { id: 'other', label: 'Other' };
}

// syslog priority: 0 emerg .. 7 debug. Collapsed to four UI severities.
export function priorityToSeverity(priority) {
  const value = Number(priority);
  if (!Number.isFinite(value)) return 'info';
  if (value <= 2) return 'critical';
  if (value <= 3) return 'error';
  if (value <= 4) return 'warning';
  return 'info';
}

export function classifyEvent({ message, priority }) {
  const { id, label } = classifySubsystem(message);
  return {
    subsystem: id,
    subsystemLabel: label,
    severity: priorityToSeverity(priority)
  };
}

export const SUBSYSTEM_IDS = [...SUBSYSTEM_RULES.map(rule => rule.id), 'other'];
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `node --test tests/kernel-event-classifier.test.js`
Expected: PASS (7 tests)

- [ ] **Step 5: Commit**

```bash
git add branches/shared/monitoring/kernel-event-classifier.js tests/kernel-event-classifier.test.js
git commit -m "feat: add kernel event subsystem classifier"
```

---

## Task 3: Kernel log line parser (pure)

**Files:**
- Create: `branches/shared/monitoring/kernel-log-parser.js`
- Test: `tests/kernel-log-parser.test.js`

**Interfaces:**
- Consumes: `classifyEvent` from Task 2 (`branches/shared/monitoring/kernel-event-classifier.js`).
- Produces: `parseJournalLine(line: string) => Event|null`, `parseDmesgLine(line: string) => Event|null` where `Event = { timestamp: number, message: string, subsystem: string, subsystemLabel: string, severity: string, source: 'journalctl'|'dmesg' }`. Consumed by Task 6's `kernel-events-service.js`.

- [ ] **Step 1: Write the failing tests**

Create `tests/kernel-log-parser.test.js`:

```js
import assert from 'node:assert/strict';
import test from 'node:test';
import { parseJournalLine, parseDmesgLine } from '../branches/shared/monitoring/kernel-log-parser.js';

test('parseJournalLine parses a journalctl JSON line into a classified event', () => {
  const line = JSON.stringify({
    __REALTIME_TIMESTAMP: '1752571925000000',
    MESSAGE: 'i2c_designware_platform: Timeout waiting for bus ready',
    PRIORITY: '3'
  });
  const event = parseJournalLine(line);
  assert.equal(event.timestamp, 1752571925000);
  assert.equal(event.message, 'i2c_designware_platform: Timeout waiting for bus ready');
  assert.equal(event.subsystem, 'i2c');
  assert.equal(event.severity, 'error');
  assert.equal(event.source, 'journalctl');
});

test('parseJournalLine returns null for malformed JSON', () => {
  assert.equal(parseJournalLine('not json'), null);
});

test('parseJournalLine returns null when MESSAGE or the timestamp is missing', () => {
  assert.equal(parseJournalLine(JSON.stringify({ PRIORITY: '3' })), null);
  assert.equal(parseJournalLine(JSON.stringify({ MESSAGE: 'hi' })), null);
});

test('parseJournalLine returns null for a blank line', () => {
  assert.equal(parseJournalLine(''), null);
  assert.equal(parseJournalLine('   '), null);
});

test('parseDmesgLine parses a decoded dmesg -T -x line into a classified event', () => {
  const line = 'kern  :err   : [Wed Jul 15 10:32:05 2026] amdgpu 0000:03:00.0: [drm] DMCUB is not responding';
  const event = parseDmesgLine(line);
  assert.equal(event.message, 'amdgpu 0000:03:00.0: [drm] DMCUB is not responding');
  assert.equal(event.subsystem, 'amdgpu-dmcub');
  assert.equal(event.severity, 'error');
  assert.equal(event.source, 'dmesg');
  assert.ok(Number.isFinite(event.timestamp));
});

test('parseDmesgLine returns null for a raw (non -x decoded) dmesg line', () => {
  assert.equal(parseDmesgLine('[   12.345678] amdgpu: ring test failed'), null);
});

test('parseDmesgLine returns null for garbage or blank input', () => {
  assert.equal(parseDmesgLine('garbage line with no structure'), null);
  assert.equal(parseDmesgLine(''), null);
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `node --test tests/kernel-log-parser.test.js`
Expected: FAIL — module not found

- [ ] **Step 3: Write the implementation**

Create `branches/shared/monitoring/kernel-log-parser.js`:

```js
// Parses raw journalctl JSON lines and decoded `dmesg -T -x` lines into one
// shared Event shape. Kept free of execFile/child_process so tests can feed
// canned strings without spawning a real journalctl/dmesg — neither is
// guaranteed present in a CI sandbox.
import { classifyEvent } from './kernel-event-classifier.js';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// dmesg -T prints local time as "Www Mmm D HH:MM:SS YYYY" (ctime-style). A
// hand-rolled parser avoids relying on Date.parse's implementation-defined
// handling of non-ISO strings, which can vary across Node/V8 versions.
const DMESG_DATE_PATTERN = /^\w{3}\s+(\w{3})\s+(\d{1,2})\s+(\d{2}):(\d{2}):(\d{2})\s+(\d{4})$/;
// Requires dmesg's `-x`/`--decode` facility:level prefix, e.g. "kern  :err   :".
const DMESG_LINE_PATTERN = /^\w+\s*:(\w+)\s*:\s*\[([^\]]+)\]\s*(.*)$/;
const DMESG_LEVEL_TO_PRIORITY = {
  emerg: 0, alert: 1, crit: 2, err: 3, warn: 4, notice: 5, info: 6, debug: 7
};

export function parseJournalLine(line) {
  const trimmed = String(line ?? '').trim();
  if (!trimmed) return null;
  let raw;
  try {
    raw = JSON.parse(trimmed);
  } catch {
    return null;
  }
  if (!raw || typeof raw !== 'object') return null;

  const microseconds = Number(raw.__REALTIME_TIMESTAMP);
  const timestamp = Number.isFinite(microseconds) ? Math.round(microseconds / 1000) : NaN;
  const message = typeof raw.MESSAGE === 'string' ? raw.MESSAGE : '';
  if (!Number.isFinite(timestamp) || !message) return null;

  const priority = Number(raw.PRIORITY);
  const { subsystem, subsystemLabel, severity } = classifyEvent({ message, priority });
  return { timestamp, message, subsystem, subsystemLabel, severity, source: 'journalctl' };
}

function parseDmesgTimestamp(dateText) {
  const match = DMESG_DATE_PATTERN.exec(String(dateText ?? '').trim());
  if (!match) return NaN;
  const [, monthName, day, hour, minute, second, year] = match;
  const month = MONTHS.indexOf(monthName);
  if (month === -1) return NaN;
  return new Date(Number(year), month, Number(day), Number(hour), Number(minute), Number(second)).getTime();
}

export function parseDmesgLine(line) {
  const trimmed = String(line ?? '').trim();
  if (!trimmed) return null;
  const match = DMESG_LINE_PATTERN.exec(trimmed);
  if (!match) return null;

  const [, levelName, dateText, message] = match;
  const timestamp = parseDmesgTimestamp(dateText);
  if (!Number.isFinite(timestamp) || !message) return null;

  const priority = DMESG_LEVEL_TO_PRIORITY[levelName.toLowerCase()] ?? 6;
  const { subsystem, subsystemLabel, severity } = classifyEvent({ message, priority });
  return { timestamp, message, subsystem, subsystemLabel, severity, source: 'dmesg' };
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `node --test tests/kernel-log-parser.test.js`
Expected: PASS (7 tests)

- [ ] **Step 5: Commit**

```bash
git add branches/shared/monitoring/kernel-log-parser.js tests/kernel-log-parser.test.js
git commit -m "feat: add journalctl/dmesg line parser"
```

---

## Task 4: Metric history ring buffer (pure)

**Files:**
- Create: `branches/shared/monitoring/metric-history.js`
- Test: `tests/metric-history.test.js`

**Interfaces:**
- Consumes: `THERMAL_WARNING_C` from Task 1 (`branches/shared/diagnosis/rules/thermal.js`).
- Produces: `class MetricHistoryBuffer` with `constructor({ windowMs, resolutionMs })`, `recordSample(stats)`, `setWindow({ windowMs, resolutionMs })`, `getSeries(metricKey) => Array<{timestamp, value}>`, `detectSpikes(metricKey) => Array<{metric, timestamp, value, delta}>`. Consumed by Task 8 (GUI) and Task 11 (TUI).
- Zero Node built-ins — must stay importable by the sandboxed GUI renderer.

- [ ] **Step 1: Write the failing tests**

Create `tests/metric-history.test.js`:

```js
import assert from 'node:assert/strict';
import test from 'node:test';
import { MetricHistoryBuffer } from '../branches/shared/monitoring/metric-history.js';
import { THERMAL_WARNING_C } from '../branches/shared/diagnosis/rules/thermal.js';

function buffer(overrides = {}) {
  return new MetricHistoryBuffer({ windowMs: 10_000, resolutionMs: 1000, ...overrides });
}

test('recordSample stores one point per known metric key', () => {
  const history = buffer();
  history.recordSample({ cpu: 10, ram: 20, gpu: 30, temp: 40, power: 5, timestamp: 1000 });
  assert.deepEqual(history.getSeries('cpu'), [{ timestamp: 1000, value: 10 }]);
  assert.deepEqual(history.getSeries('ram'), [{ timestamp: 1000, value: 20 }]);
});

test('recordSample drops samples arriving faster than resolutionMs', () => {
  const history = buffer({ resolutionMs: 1000 });
  history.recordSample({ cpu: 10, timestamp: 1000 });
  history.recordSample({ cpu: 20, timestamp: 1500 }); // too soon, dropped
  history.recordSample({ cpu: 30, timestamp: 2200 }); // far enough, kept
  assert.deepEqual(history.getSeries('cpu'), [
    { timestamp: 1000, value: 10 },
    { timestamp: 2200, value: 30 }
  ]);
});

test('trim keeps only samples within windowMs of the latest recorded sample', () => {
  const history = buffer({ windowMs: 3000, resolutionMs: 1000 });
  history.recordSample({ cpu: 10, timestamp: 1000 });
  history.recordSample({ cpu: 20, timestamp: 2000 });
  history.recordSample({ cpu: 30, timestamp: 5000 }); // cutoff becomes 5000-3000=2000
  assert.deepEqual(history.getSeries('cpu'), [
    { timestamp: 2000, value: 20 },
    { timestamp: 5000, value: 30 }
  ]);
});

test('setWindow resizes in place without a new instance', () => {
  const history = buffer({ windowMs: 10_000, resolutionMs: 1000 });
  history.recordSample({ cpu: 10, timestamp: 1000 });
  history.recordSample({ cpu: 20, timestamp: 9000 });
  history.setWindow({ windowMs: 5000, resolutionMs: 1000 });
  assert.deepEqual(history.getSeries('cpu'), [{ timestamp: 9000, value: 20 }]);
});

test('detectSpikes flags a CPU jump of 30 percentage points or more', () => {
  const history = buffer();
  history.recordSample({ cpu: 20, timestamp: 1000 });
  history.recordSample({ cpu: 55, timestamp: 2000 });
  const spikes = history.detectSpikes('cpu');
  assert.equal(spikes.length, 1);
  assert.equal(spikes[0].timestamp, 2000);
  assert.equal(spikes[0].value, 55);
  assert.equal(spikes[0].delta, 35);
});

test('detectSpikes flags crossing the absolute 90% threshold even with a small delta', () => {
  const history = buffer();
  history.recordSample({ gpu: 88, timestamp: 1000 });
  history.recordSample({ gpu: 92, timestamp: 2000 });
  assert.equal(history.detectSpikes('gpu').length, 1);
});

test('detectSpikes does not flag a gradual rise below both thresholds', () => {
  const history = buffer();
  history.recordSample({ cpu: 20, timestamp: 1000 });
  history.recordSample({ cpu: 35, timestamp: 2000 });
  assert.equal(history.detectSpikes('cpu').length, 0);
});

test('detectSpikes flags temp crossing the shared thermal warning threshold', () => {
  const history = buffer();
  history.recordSample({ temp: THERMAL_WARNING_C - 5, timestamp: 1000 });
  history.recordSample({ temp: THERMAL_WARNING_C + 5, timestamp: 2000 });
  assert.equal(history.detectSpikes('temp').length, 1);
});

test('detectSpikes never flags power (no threshold rule defined)', () => {
  const history = buffer();
  history.recordSample({ power: 5, timestamp: 1000 });
  history.recordSample({ power: 95, timestamp: 2000 });
  assert.equal(history.detectSpikes('power').length, 0);
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `node --test tests/metric-history.test.js`
Expected: FAIL — module not found

- [ ] **Step 3: Write the implementation**

Create `branches/shared/monitoring/metric-history.js`:

```js
// Pure, in-memory ring buffer of metric samples plus per-metric spike
// detection. Zero Node built-ins so it can be imported directly by the
// sandboxed GUI renderer and the TUI process alike (see
// tests/gui-import-graph.test.js), the same way format.js/monitor-config.js
// already are.
import { THERMAL_WARNING_C } from '../diagnosis/rules/thermal.js';

const METRIC_KEYS = ['cpu', 'ram', 'gpu', 'temp', 'power'];
const PERCENT_DELTA_THRESHOLD = 30;
const PERCENT_ABSOLUTE_THRESHOLD = 90;

function isPercentSpike(previous, current) {
  if (!Number.isFinite(previous) || !Number.isFinite(current)) return false;
  if (current - previous >= PERCENT_DELTA_THRESHOLD) return true;
  return current >= PERCENT_ABSOLUTE_THRESHOLD && previous < PERCENT_ABSOLUTE_THRESHOLD;
}

// One rule per metric, same one-concern-per-entry shape as the Diagnosis
// rules in branches/shared/diagnosis/rules/. `power` has no natural
// threshold, so it is deliberately never flagged.
const SPIKE_RULES = {
  cpu: isPercentSpike,
  gpu: isPercentSpike,
  ram: isPercentSpike,
  temp: (previous, current) =>
    Number.isFinite(previous) && Number.isFinite(current)
      && current >= THERMAL_WARNING_C && previous < THERMAL_WARNING_C,
  power: () => false
};

export class MetricHistoryBuffer {
  constructor({ windowMs, resolutionMs }) {
    this.windowMs = windowMs;
    this.resolutionMs = resolutionMs;
    this.series = Object.fromEntries(METRIC_KEYS.map(key => [key, []]));
    this.lastRecordedAt = 0;
  }

  setWindow({ windowMs, resolutionMs }) {
    this.windowMs = windowMs;
    this.resolutionMs = resolutionMs;
    this.trim();
  }

  recordSample(stats) {
    if (!stats || typeof stats !== 'object') return;
    const timestamp = Number.isFinite(stats.timestamp) ? stats.timestamp : Date.now();
    if (timestamp - this.lastRecordedAt < this.resolutionMs) return;
    this.lastRecordedAt = timestamp;
    for (const key of METRIC_KEYS) {
      const value = stats[key];
      if (!Number.isFinite(value)) continue;
      this.series[key].push({ timestamp, value });
    }
    this.trim();
  }

  // Trims relative to the latest *recorded* sample rather than Date.now(),
  // so the buffer is deterministic in tests that use synthetic timestamps
  // and behaves the same for live data (where the two are equivalent).
  trim() {
    const cutoff = this.lastRecordedAt - this.windowMs;
    const maxSamples = Math.max(1, Math.ceil(this.windowMs / this.resolutionMs));
    for (const key of METRIC_KEYS) {
      let points = this.series[key].filter(point => point.timestamp >= cutoff);
      if (points.length > maxSamples) points = points.slice(points.length - maxSamples);
      this.series[key] = points;
    }
  }

  getSeries(metricKey) {
    return this.series[metricKey] ? [...this.series[metricKey]] : [];
  }

  detectSpikes(metricKey) {
    const rule = SPIKE_RULES[metricKey];
    const points = this.series[metricKey] ?? [];
    if (!rule || points.length < 2) return [];
    const spikes = [];
    for (let i = 1; i < points.length; i++) {
      if (rule(points[i - 1].value, points[i].value)) {
        spikes.push({
          metric: metricKey,
          timestamp: points[i].timestamp,
          value: points[i].value,
          delta: points[i].value - points[i - 1].value
        });
      }
    }
    return spikes;
  }
}

export const METRIC_HISTORY_KEYS = METRIC_KEYS;
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `node --test tests/metric-history.test.js`
Expected: PASS (9 tests)

- [ ] **Step 5: Commit**

```bash
git add branches/shared/monitoring/metric-history.js tests/metric-history.test.js
git commit -m "feat: add MetricHistoryBuffer with per-metric spike detection"
```

---

## Task 5: Timeline correlation (pure)

**Files:**
- Create: `branches/shared/monitoring/timeline-correlation.js`
- Test: `tests/timeline-correlation.test.js`

**Interfaces:**
- Produces: `correlateSpikes(spikes, events, { windowMs = 5000 }) => Array<{...spike, relatedEvents: Event[]}>`. Consumed by Task 8 (GUI) and Task 11/12 (TUI).

- [ ] **Step 1: Write the failing tests**

Create `tests/timeline-correlation.test.js`:

```js
import assert from 'node:assert/strict';
import test from 'node:test';
import { correlateSpikes, DEFAULT_CORRELATION_WINDOW_MS } from '../branches/shared/monitoring/timeline-correlation.js';

test('correlateSpikes attaches events within the default 5s window', () => {
  const spikes = [{ metric: 'cpu', timestamp: 10_000, value: 95, delta: 40 }];
  const events = [{ timestamp: 12_000, message: 'amdgpu DMCUB timeout', severity: 'error' }];
  const result = correlateSpikes(spikes, events);
  assert.equal(result.length, 1);
  assert.equal(result[0].relatedEvents.length, 1);
  assert.equal(result[0].relatedEvents[0].message, 'amdgpu DMCUB timeout');
});

test('correlateSpikes excludes events outside the window', () => {
  const spikes = [{ metric: 'cpu', timestamp: 10_000, value: 95, delta: 40 }];
  const events = [{ timestamp: 20_000, message: 'unrelated', severity: 'info' }];
  const result = correlateSpikes(spikes, events);
  assert.equal(result[0].relatedEvents.length, 0);
});

test('correlateSpikes includes an event exactly at the window boundary', () => {
  const spikes = [{ metric: 'cpu', timestamp: 10_000, value: 95, delta: 40 }];
  const events = [{ timestamp: 10_000 + DEFAULT_CORRELATION_WINDOW_MS, message: 'boundary', severity: 'warning' }];
  const result = correlateSpikes(spikes, events);
  assert.equal(result[0].relatedEvents.length, 1);
});

test('correlateSpikes attaches multiple related events to one spike', () => {
  const spikes = [{ metric: 'temp', timestamp: 10_000, value: 65, delta: 10 }];
  const events = [
    { timestamp: 9_000, message: 'first', severity: 'warning' },
    { timestamp: 11_000, message: 'second', severity: 'error' }
  ];
  const result = correlateSpikes(spikes, events);
  assert.equal(result[0].relatedEvents.length, 2);
});

test('correlateSpikes accepts a custom window', () => {
  const spikes = [{ metric: 'cpu', timestamp: 10_000, value: 95, delta: 40 }];
  const events = [{ timestamp: 10_800, message: 'close event', severity: 'info' }];
  assert.equal(correlateSpikes(spikes, events, { windowMs: 500 })[0].relatedEvents.length, 0);
  assert.equal(correlateSpikes(spikes, events, { windowMs: 1000 })[0].relatedEvents.length, 1);
});

test('correlateSpikes handles no spikes and no events safely', () => {
  assert.deepEqual(correlateSpikes([], []), []);
  assert.deepEqual(correlateSpikes(null, undefined), []);
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `node --test tests/timeline-correlation.test.js`
Expected: FAIL — module not found

- [ ] **Step 3: Write the implementation**

Create `branches/shared/monitoring/timeline-correlation.js`:

```js
// Pairs detected metric spikes with kernel/system log events that fall
// within a small time window of the spike — the single algorithm both the
// GUI canvas overlay and the TUI sparkline markers render, so there is one
// definition of "correlated," not a GUI copy and a TUI copy.
export const DEFAULT_CORRELATION_WINDOW_MS = 5000;

export function correlateSpikes(spikes, events, { windowMs = DEFAULT_CORRELATION_WINDOW_MS } = {}) {
  if (!Array.isArray(spikes)) return [];
  const safeEvents = Array.isArray(events) ? events : [];
  return spikes.map(spike => ({
    ...spike,
    relatedEvents: safeEvents.filter(event =>
      Number.isFinite(event?.timestamp) && Math.abs(event.timestamp - spike.timestamp) <= windowMs
    )
  }));
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `node --test tests/timeline-correlation.test.js`
Expected: PASS (6 tests)

- [ ] **Step 5: Commit**

```bash
git add branches/shared/monitoring/timeline-correlation.js tests/timeline-correlation.test.js
git commit -m "feat: add spike/event correlation"
```

---

## Task 6: Kernel events service (Node — journalctl primary, dmesg fallback)

**Files:**
- Create: `branches/shared/monitoring/kernel-events-service.js`
- Test: `tests/kernel-events-service.test.js`

**Interfaces:**
- Consumes: `parseJournalLine`, `parseDmesgLine` from Task 3.
- Produces: `class KernelEventsService` with `refresh()`, `getAvailability() => {available, source, reason}`, `getRecentEvents({windowMs}) => Event[]`, `pushEvents(events)`; singleton export `kernelEvents`. Consumed by Task 7 (GUI IPC) and Task 12 (TUI, direct import).
- `fetchFromJournalctl()`/`fetchFromDmesg()` are public instance methods, deliberately overridable in tests (same pattern as `MonitorService.sampleProcesses` in `tests/monitor-service.test.js`) so tests never spawn a real `journalctl`/`dmesg`.

- [ ] **Step 1: Write the failing tests**

Create `tests/kernel-events-service.test.js`:

```js
import assert from 'node:assert/strict';
import test from 'node:test';
import { KernelEventsService } from '../branches/shared/monitoring/kernel-events-service.js';

test('refresh uses journalctl results and reports availability', async () => {
  const service = new KernelEventsService();
  service.fetchFromJournalctl = async () => ({
    ok: true,
    events: [{ timestamp: 1000, message: 'i2c timeout', subsystem: 'i2c', subsystemLabel: 'I2C', severity: 'error', source: 'journalctl' }]
  });
  service.fetchFromDmesg = async () => { throw new Error('should not be called'); };

  await service.refresh();

  assert.deepEqual(service.getAvailability(), { available: true, source: 'journalctl', reason: null });
  assert.equal(service.getRecentEvents({}).length, 1);
});

test('refresh falls back to dmesg when journalctl is unavailable', async () => {
  const service = new KernelEventsService();
  service.fetchFromJournalctl = async () => ({ ok: false, reason: 'no-systemd' });
  service.fetchFromDmesg = async () => ({
    ok: true,
    events: [{ timestamp: 2000, message: 'amdgpu DMCUB error', subsystem: 'amdgpu-dmcub', subsystemLabel: 'AMD GPU (DMCUB)', severity: 'error', source: 'dmesg' }]
  });

  await service.refresh();

  assert.deepEqual(service.getAvailability(), { available: true, source: 'dmesg', reason: null });
  assert.equal(service.getRecentEvents({}).length, 1);
});

test('refresh does not retry journalctl once it has been marked unavailable', async () => {
  const service = new KernelEventsService();
  let journalctlCalls = 0;
  service.fetchFromJournalctl = async () => { journalctlCalls += 1; return { ok: false, reason: 'no-systemd' }; };
  service.fetchFromDmesg = async () => ({ ok: true, events: [] });

  await service.refresh();
  await service.refresh();

  assert.equal(journalctlCalls, 1);
});

test('refresh reports unavailable when both journalctl and dmesg fail', async () => {
  const service = new KernelEventsService();
  service.fetchFromJournalctl = async () => ({ ok: false, reason: 'no-systemd' });
  service.fetchFromDmesg = async () => ({ ok: false, reason: 'permission-denied' });

  await service.refresh();

  assert.deepEqual(service.getAvailability(), { available: false, source: null, reason: 'permission-denied' });
  assert.equal(service.getRecentEvents({}).length, 0);
});

test('getRecentEvents filters by windowMs relative to now', async () => {
  const service = new KernelEventsService();
  const now = Date.now();
  service.pushEvents([
    { timestamp: now - 60_000, message: 'old', subsystem: 'other', subsystemLabel: 'Other', severity: 'info', source: 'dmesg' },
    { timestamp: now - 1000, message: 'recent', subsystem: 'other', subsystemLabel: 'Other', severity: 'info', source: 'dmesg' }
  ]);

  const recent = service.getRecentEvents({ windowMs: 5000 });
  assert.equal(recent.length, 1);
  assert.equal(recent[0].message, 'recent');
});

test('pushEvents caps the buffer at 2000 events, keeping the newest', () => {
  const service = new KernelEventsService();
  const bulk = Array.from({ length: 2100 }, (_, i) => ({
    timestamp: i, message: `event ${i}`, subsystem: 'other', subsystemLabel: 'Other', severity: 'info', source: 'dmesg'
  }));
  service.pushEvents(bulk);
  const all = service.getRecentEvents({});
  assert.equal(all.length, 2000);
  assert.equal(all[0].timestamp, 100);
  assert.equal(all[all.length - 1].timestamp, 2099);
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `node --test tests/kernel-events-service.test.js`
Expected: FAIL — module not found

- [ ] **Step 3: Write the implementation**

Create `branches/shared/monitoring/kernel-events-service.js`:

```js
// Kernel/system log ingestion: journalctl -k primary, dmesg -T -x fallback.
// Node-only (spawns processes) — the GUI reaches this through IPC
// (main.js), never a direct renderer import; the TUI imports it directly
// since it shares a process with the backend.
import { execFile } from 'child_process';
import { promisify } from 'util';
import { parseJournalLine, parseDmesgLine } from './kernel-log-parser.js';

const execFileAsync = promisify(execFile);
const MAX_BUFFERED_EVENTS = 2000;
const EXEC_MAX_BUFFER = 2 * 1024 * 1024;
const INITIAL_BACKFILL_MS = 60_000;

function classifyExecError(error) {
  if (error?.code === 'ENOENT') return 'no-systemd';
  if (error?.code === 'EACCES' || /permission denied|not permitted|access denied/i.test(error?.message ?? '')) {
    return 'permission-denied';
  }
  return 'unknown';
}

export class KernelEventsService {
  constructor() {
    this.events = [];
    this.lastSeenTimestamp = 0;
    this.availability = { available: true, source: null, reason: null };
    // Optimistic until refresh() proves journalctl unavailable, then this
    // stays false so every later refresh() goes straight to dmesg instead
    // of re-probing a binary/permission that already failed.
    this.hasProbedJournalctl = true;
  }

  getAvailability() {
    return { ...this.availability };
  }

  getRecentEvents({ windowMs } = {}) {
    if (!Number.isFinite(windowMs)) return [...this.events];
    const cutoff = Date.now() - windowMs;
    return this.events.filter(event => event.timestamp >= cutoff);
  }

  pushEvents(newEvents) {
    if (!Array.isArray(newEvents) || newEvents.length === 0) return;
    this.events = [...this.events, ...newEvents].sort((a, b) => a.timestamp - b.timestamp);
    if (this.events.length > MAX_BUFFERED_EVENTS) {
      this.events = this.events.slice(this.events.length - MAX_BUFFERED_EVENTS);
    }
    this.lastSeenTimestamp = this.events[this.events.length - 1].timestamp;
  }

  async refresh() {
    if (this.hasProbedJournalctl) {
      const journalResult = await this.fetchFromJournalctl();
      if (journalResult.ok) {
        this.availability = { available: true, source: 'journalctl', reason: null };
        this.pushEvents(journalResult.events);
        return;
      }
      this.hasProbedJournalctl = false;
    }

    const dmesgResult = await this.fetchFromDmesg();
    if (dmesgResult.ok) {
      this.availability = { available: true, source: 'dmesg', reason: null };
      this.pushEvents(dmesgResult.events);
      return;
    }

    this.availability = { available: false, source: null, reason: dmesgResult.reason ?? 'unknown' };
  }

  async fetchFromJournalctl() {
    try {
      const sinceMs = this.lastSeenTimestamp || (Date.now() - INITIAL_BACKFILL_MS);
      const since = new Date(sinceMs).toISOString();
      const { stdout } = await execFileAsync('journalctl', [
        '-k', '-o', 'json', '--since', since, '--no-pager'
      ], { maxBuffer: EXEC_MAX_BUFFER });
      const events = stdout.split('\n')
        .map(line => parseJournalLine(line))
        .filter(event => event && event.timestamp > this.lastSeenTimestamp);
      return { ok: true, events };
    } catch (error) {
      return { ok: false, reason: classifyExecError(error) };
    }
  }

  async fetchFromDmesg() {
    try {
      const { stdout } = await execFileAsync('dmesg', ['-T', '-x', '--nopager'], {
        maxBuffer: EXEC_MAX_BUFFER
      });
      const events = stdout.split('\n')
        .map(line => parseDmesgLine(line))
        .filter(event => event && event.timestamp > this.lastSeenTimestamp);
      return { ok: true, events };
    } catch (error) {
      return { ok: false, reason: classifyExecError(error) };
    }
  }
}

export const kernelEvents = new KernelEventsService();
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `node --test tests/kernel-events-service.test.js`
Expected: PASS (6 tests)

- [ ] **Step 5: Commit**

```bash
git add branches/shared/monitoring/kernel-events-service.js tests/kernel-events-service.test.js
git commit -m "feat: add KernelEventsService with journalctl/dmesg fallback"
```

---

## Task 7: IPC wiring for the GUI (`getKernelEvents`)

**Files:**
- Modify: `branches/shared/ipc-validate.js`
- Modify: `branches/gui/main.js`
- Modify: `branches/gui/preload.cjs`
- Test: `tests/ipc-validate.test.js` (append)

**Interfaces:**
- Consumes: `kernelEvents` singleton from Task 6.
- Produces: `window.api.getKernelEvents(windowMs) => Promise<{ availability, events }>`, consumed by Task 9 (GUI renderer wiring).

- [ ] **Step 1: Write the failing test for the new validator**

Append to `tests/ipc-validate.test.js` (add this `test(...)` block after the existing ones, and add `asWindowMs` to the existing import list at the top):

```js
import {
  asServiceName,
  asPid,
  asProfileKey,
  asFindingId,
  asCustomProfile,
  asWindowMs,
  ipcError
} from '../branches/shared/ipc-validate.js';
```

```js
test('asWindowMs only accepts the three allow-listed Timeline windows', () => {
  assert.equal(asWindowMs(5 * 60 * 1000), 5 * 60 * 1000);
  assert.equal(asWindowMs(10 * 60 * 1000), 10 * 60 * 1000);
  assert.equal(asWindowMs(30 * 60 * 1000), 30 * 60 * 1000);
  // Anything else falls back to the widest window rather than erroring —
  // this is a read-only getter, not a mutation, so a bad value degrades
  // gracefully instead of rejecting the call.
  assert.equal(asWindowMs(999), 30 * 60 * 1000);
  assert.equal(asWindowMs('not-a-number'), 30 * 60 * 1000);
  assert.equal(asWindowMs(undefined), 30 * 60 * 1000);
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `node --test tests/ipc-validate.test.js`
Expected: FAIL — `asWindowMs is not a function` (or import error)

- [ ] **Step 3: Add `asWindowMs` to `ipc-validate.js`**

In `branches/shared/ipc-validate.js`, add near the top (after the existing `const SAFE_SERVICE_NAMES` / `PROFILE_KEYS` constants):

```js
const ALLOWED_TIMELINE_WINDOW_MS = new Set([5 * 60 * 1000, 10 * 60 * 1000, 30 * 60 * 1000]);
```

Add this function next to `asProfileKey` (anywhere in the exported-function group is fine):

```js
export function asWindowMs(value) {
  const ms = Number(value);
  if (!ALLOWED_TIMELINE_WINDOW_MS.has(ms)) return 30 * 60 * 1000;
  return ms;
}
```

Nothing else in the file changes.

- [ ] **Step 4: Run the test to verify it passes**

Run: `node --test tests/ipc-validate.test.js`
Expected: PASS (all tests including the new one)

- [ ] **Step 5: Add the IPC handler in `main.js`**

In `branches/gui/main.js`, add to the existing import from `../shared/ipc-validate.js`:

```js
import {
  asServiceName, asPid, asProfileKey, asFindingId, asCustomProfile, asWindowMs, safeIpc, ipcError
} from '../shared/ipc-validate.js';
```

Add a new import near the other backend-layer imports (`monitor`, `tuning`, `diagnosis`):

```js
import { kernelEvents } from '../shared/monitoring/kernel-events-service.js';
```

Add this handler right after the existing `ipcMain.handle('getDiagnosticFindings', ...)` block:

```js
// Read-only, like getDiagnosticFindings: a failed refresh degrades to a
// stable "unavailable" shape instead of throwing into the renderer.
ipcMain.handle('getKernelEvents', async (event, windowMs) => {
  try {
    await kernelEvents.refresh();
    return {
      availability: kernelEvents.getAvailability(),
      events: kernelEvents.getRecentEvents({ windowMs: asWindowMs(windowMs) })
    };
  } catch (error) {
    console.warn('IPC getKernelEvents failed:', sanitizeErrorMessage(error));
    return { availability: { available: false, source: null, reason: 'unknown' }, events: [] };
  }
});
```

- [ ] **Step 6: Expose the channel in `preload.cjs`**

In `branches/gui/preload.cjs`, add `'getKernelEvents'` to `ALLOWED_CHANNELS`:

```js
const ALLOWED_CHANNELS = new Set([
  'getServices', 'getProcesses', 'getSystemStats', 'getExtendedStats',
  'stopService', 'startService', 'killProcess', 'applyProfile',
  'getCurrentProfileKey', 'getDiagnosticFindings', 'applyDiagnosisFix',
  'getTranslations', 'getKernelEvents'
]);
```

Add to the exposed `api` object (after `getTranslations`):

```js
  getTranslations: () => invoke('getTranslations'),
  getKernelEvents: (windowMs) => invoke('getKernelEvents', windowMs),
```

- [ ] **Step 7: Run the full test suite and lint**

Run: `npm test && npm run lint`
Expected: all PASS, no lint errors (there is no existing test file for `main.js`/`preload.cjs`; this step just guards against a typo breaking something else).

- [ ] **Step 8: Commit**

```bash
git add branches/shared/ipc-validate.js branches/gui/main.js branches/gui/preload.cjs tests/ipc-validate.test.js
git commit -m "feat: wire getKernelEvents IPC channel (main + preload)"
```

---

## Task 8: GUI Timeline view (canvas overlay + accessible list)

**Files:**
- Create: `branches/gui/gui-timeline.js`
- Create: `branches/gui/gui-timeline.css`
- Modify: `branches/gui/enhanced-index.html`
- Modify: `branches/gui/locales/en.json`
- Modify: `branches/gui/locales/ar.json`

**Interfaces:**
- Consumes: `MetricHistoryBuffer` (Task 4), `correlateSpikes` (Task 5), `storageParse`/`storageSetJson` (`./storage.js`), `escapeHtml` (`./gui-dom.js`), `t` (`./i18n.js`).
- Produces: `class TimelineView` with `constructor({ getKernelEvents })`, `mount()`, `destroy()`, `recordStats(stats)`, `async refreshEvents()`, `render()`. Consumed by Task 9.

- [ ] **Step 1: Add the new locale keys**

In `branches/gui/locales/en.json`, add these keys (anywhere in the flat object, alphabetical-ish placement near `themes`/`systemMonitor` is fine — match the file's existing style, no trailing comma on the last key):

```json
"timeline": "Timeline",
"timelineHint": "Correlates CPU/RAM/GPU/temperature history with kernel and system log events, so a spike's cause is visible at a glance.",
"timelineChartLabel": "CPU, RAM, GPU, and temperature history with kernel event markers",
"timelineWindow": "Window",
"timelineResolution": "Resolution",
"timelineSpikeTo": "spike to",
"timelineNoCorrelatedEvents": "No spikes correlated with kernel events in this window.",
"timelineLogUnavailable": "Kernel log access unavailable.",
"timelineLogPermissionDenied": "Kernel log access unavailable: insufficient permissions for journalctl/dmesg.",
"timelineLogNoSystemd": "Kernel log access unavailable: journalctl not found and dmesg failed."
```

In `branches/gui/locales/ar.json`, add the matching Arabic keys:

```json
"timeline": "الجدول الزمني",
"timelineHint": "يربط سجل استخدام المعالج والذاكرة والمعالج الرسومي والحرارة بأحداث سجلات النواة والنظام لإظهار سبب أي ارتفاع مفاجئ بمجرد النظر.",
"timelineChartLabel": "سجل المعالج والذاكرة والمعالج الرسومي والحرارة مع علامات أحداث النواة",
"timelineWindow": "المدة",
"timelineResolution": "الدقة",
"timelineSpikeTo": "ارتفاع إلى",
"timelineNoCorrelatedEvents": "لا توجد ارتفاعات مرتبطة بأحداث النواة خلال هذه المدة.",
"timelineLogUnavailable": "الوصول إلى سجل النواة غير متاح.",
"timelineLogPermissionDenied": "الوصول إلى سجل النواة غير متاح: صلاحيات غير كافية لـ journalctl/dmesg.",
"timelineLogNoSystemd": "الوصول إلى سجل النواة غير متاح: journalctl غير موجود وفشل dmesg."
```

- [ ] **Step 2: Add the Timeline tab markup to `enhanced-index.html`**

In `branches/gui/enhanced-index.html`, add a new tab button after the Monitor tab button and before the Modes & Custom button (in the `.tabs` block):

```html
<button type="button" class="tab-btn" id="tab-timeline" data-tab="timeline" role="tab" aria-controls="timeline" aria-selected="false" tabindex="-1" data-i18n="timeline">Timeline</button>
```

Add the `<link>` for the new stylesheet, right after `gui-monitor.css`:

```html
<link rel="stylesheet" href="gui-monitor.css">
<link rel="stylesheet" href="gui-timeline.css">
```

Add the new tab-content panel right after the closing `</div>` of the `#monitor` tab-content and before the `<!-- Modes & Custom Tab -->` comment:

```html
<!-- Timeline Tab -->
<div id="timeline" class="tab-content" role="tabpanel" aria-labelledby="tab-timeline" hidden>
  <h2 data-i18n="timeline">Timeline</h2>
  <p class="monitor-hint" data-i18n="timelineHint">Correlates CPU/RAM/GPU/temperature history with kernel and system log events, so a spike's cause is visible at a glance.</p>
  <div id="timeline-content"></div>
</div>
```

- [ ] **Step 3: Create `gui-timeline.css`**

Create `branches/gui/gui-timeline.css`:

```css
/* Correlated Event Timeline: canvas overlay + always-rendered accessible
   list. The no-color theme hides the canvas via this same data-theme
   attribute (not JS), the way #monitor's data-monitor-style already keys
   its own accessible fallback off data-theme. */

:root {
  --timeline-cpu: #4f9dff;
  --timeline-ram: #ff9f4f;
  --timeline-gpu: #7fd858;
  --timeline-temp: #ff5f7f;
}

.timeline-controls {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-md);
  align-items: flex-end;
  padding: var(--space-md);
  margin-bottom: var(--space-md);
  background: var(--bg-tertiary);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
}

.timeline-legend {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-md);
  margin-bottom: var(--space-sm);
  font-size: 0.9em;
  color: var(--text-secondary);
}

.timeline-legend-item {
  display: inline-flex;
  align-items: center;
  gap: var(--space-xs);
}

.timeline-legend-swatch {
  display: inline-block;
  width: 10px;
  height: 10px;
  border-radius: 2px;
}

.timeline-canvas {
  display: block;
  width: 100%;
  max-width: 760px;
  height: 220px;
  background: var(--bg-secondary);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  margin-bottom: var(--space-md);
}

body[data-theme="no-color"] .timeline-canvas,
body[data-theme="no-color"] .timeline-legend {
  display: none;
}

.timeline-notice {
  padding: var(--space-sm) var(--space-md);
  margin-bottom: var(--space-md);
  background: var(--bg-tertiary);
  border: 1px solid var(--warning);
  border-radius: var(--radius-md);
  color: var(--warning);
}

.timeline-events {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: var(--space-sm);
}

.timeline-spike {
  padding: var(--space-sm) var(--space-md);
  background: var(--bg-tertiary);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
}

.timeline-spike-header {
  font-weight: 600;
  margin-bottom: var(--space-xs);
}

.timeline-related-events {
  list-style: none;
  margin: var(--space-xs) 0 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.timeline-related-event {
  font-size: 0.9em;
  padding-left: var(--space-sm);
  border-left: 3px solid var(--border);
}

.timeline-severity-critical,
.timeline-severity-error {
  border-left-color: var(--danger);
}

.timeline-severity-warning {
  border-left-color: var(--warning);
}

.timeline-severity-info {
  border-left-color: var(--text-secondary);
}

.timeline-event-empty {
  color: var(--text-secondary);
  font-style: italic;
}
```

- [ ] **Step 4: Create `gui-timeline.js`**

Create `branches/gui/gui-timeline.js`:

```js
// The GUI's Correlated Event Timeline: a canvas overlay of CPU/RAM/GPU/temp
// history with kernel/system log events marked at their timestamp, plus an
// always-rendered text list of detected spikes and their nearby events so
// screen-reader/no-color users get the same information non-visually.
import { escapeHtml } from './gui-dom.js';
import { t } from './i18n.js';
import { storageParse, storageSetJson } from './storage.js';
import { MetricHistoryBuffer } from '../shared/monitoring/metric-history.js';
import { correlateSpikes } from '../shared/monitoring/timeline-correlation.js';

const STORAGE_KEY = 'timelineSettings';
// GUI's stats poll is a fixed 2000ms constant (gui-renderer.js's
// STATS_POLL_INTERVAL_MS) with no per-tab speed-up, so 1s resolution isn't
// achievable without a second poll loop — see the design doc for why that
// tradeoff was made deliberately rather than added here.
const WINDOW_OPTIONS_MS = [5 * 60 * 1000, 10 * 60 * 1000, 30 * 60 * 1000];
const RESOLUTION_OPTIONS_MS = [2000, 5000, 10000];
const DEFAULT_WINDOW_MS = WINDOW_OPTIONS_MS[0];
const DEFAULT_RESOLUTION_MS = RESOLUTION_OPTIONS_MS[0];
const TEMP_DOMAIN_MAX = 120;
const CHART_METRICS = ['cpu', 'ram', 'gpu', 'temp'];

function loadSettings() {
  const saved = storageParse(STORAGE_KEY, null);
  return {
    windowMs: WINDOW_OPTIONS_MS.includes(saved?.windowMs) ? saved.windowMs : DEFAULT_WINDOW_MS,
    resolutionMs: RESOLUTION_OPTIONS_MS.includes(saved?.resolutionMs) ? saved.resolutionMs : DEFAULT_RESOLUTION_MS
  };
}

function readColor(varName, fallback) {
  const value = getComputedStyle(document.body).getPropertyValue(varName).trim();
  return value || fallback;
}

export class TimelineView {
  constructor({ getKernelEvents }) {
    this.getKernelEvents = getKernelEvents;
    const { windowMs, resolutionMs } = loadSettings();
    this.windowMs = windowMs;
    this.resolutionMs = resolutionMs;
    this.history = new MetricHistoryBuffer({ windowMs, resolutionMs });
    this.events = [];
    this.availability = { available: true, source: null, reason: null };
    this.root = null;
    this.canvas = null;
    this.listeners = null;
    this.lastEventListHtml = '';
  }

  mount() {
    this.root = document.getElementById('timeline-content');
    if (!this.root) return;
    this.root.innerHTML = this.controlsHtml() + `
      <canvas id="timeline-canvas" class="timeline-canvas" width="760" height="220"
        role="img" aria-label="${escapeHtml(t('timelineChartLabel'))}"></canvas>
      <div id="timeline-notice" class="timeline-notice" role="status" aria-live="polite" hidden></div>
      <ul id="timeline-events" class="timeline-events" aria-live="polite"></ul>`;
    this.canvas = this.root.querySelector('#timeline-canvas');
    this.listeners = new AbortController();
    this.root.querySelector('#timeline-window').addEventListener('change', (e) => {
      this.applyWindowChange(Number(e.target.value));
    }, { signal: this.listeners.signal });
    this.root.querySelector('#timeline-resolution').addEventListener('change', (e) => {
      this.applyResolutionChange(Number(e.target.value));
    }, { signal: this.listeners.signal });
  }

  destroy() {
    this.listeners?.abort();
    this.listeners = null;
    this.root = null;
    this.canvas = null;
  }

  controlsHtml() {
    const windowOption = ms =>
      `<option value="${ms}" ${ms === this.windowMs ? 'selected' : ''}>${Math.round(ms / 60000)} min</option>`;
    const resolutionOption = ms =>
      `<option value="${ms}" ${ms === this.resolutionMs ? 'selected' : ''}>${Math.round(ms / 1000)}s</option>`;
    // Text labels, not just colored swatches, so the legend itself doesn't
    // become a color-only signal — same rule the rest of this feature follows.
    const legendItem = (varName, labelKey) =>
      `<span class="timeline-legend-item">
         <span class="timeline-legend-swatch" style="background: var(${varName})"></span>
         ${escapeHtml(t(labelKey))}
       </span>`;
    return `
      <div class="timeline-controls">
        <label class="monitor-control">${escapeHtml(t('timelineWindow'))}
          <select id="timeline-window" class="monitor-select">${WINDOW_OPTIONS_MS.map(windowOption).join('')}</select>
        </label>
        <label class="monitor-control">${escapeHtml(t('timelineResolution'))}
          <select id="timeline-resolution" class="monitor-select">${RESOLUTION_OPTIONS_MS.map(resolutionOption).join('')}</select>
        </label>
      </div>
      <div class="timeline-legend">
        ${legendItem('--timeline-cpu', 'cpu')}
        ${legendItem('--timeline-ram', 'ram')}
        ${legendItem('--timeline-gpu', 'gpu')}
        ${legendItem('--timeline-temp', 'temperature')}
      </div>`;
  }

  applyWindowChange(windowMs) {
    if (!WINDOW_OPTIONS_MS.includes(windowMs)) return;
    this.windowMs = windowMs;
    this.history.setWindow({ windowMs: this.windowMs, resolutionMs: this.resolutionMs });
    storageSetJson(STORAGE_KEY, { windowMs: this.windowMs, resolutionMs: this.resolutionMs });
    this.render();
  }

  applyResolutionChange(resolutionMs) {
    if (!RESOLUTION_OPTIONS_MS.includes(resolutionMs)) return;
    this.resolutionMs = resolutionMs;
    this.history.setWindow({ windowMs: this.windowMs, resolutionMs: this.resolutionMs });
    storageSetJson(STORAGE_KEY, { windowMs: this.windowMs, resolutionMs: this.resolutionMs });
    this.render();
  }

  // Called by gui-renderer.js's existing stats-poll loop with the same
  // `stats` object it already fetched for the top-level quick-glance bar —
  // no second poll timer is introduced for this feature.
  recordStats(stats) {
    this.history.recordSample(stats);
  }

  async refreshEvents() {
    try {
      const result = await this.getKernelEvents(this.windowMs);
      this.availability = result?.availability ?? { available: false, source: null, reason: 'unknown' };
      this.events = Array.isArray(result?.events) ? result.events : [];
    } catch (error) {
      console.warn('Timeline kernel events fetch failed:', error);
      this.availability = { available: false, source: null, reason: 'unknown' };
      this.events = [];
    }
  }

  correlatedSpikes() {
    const spikes = CHART_METRICS.flatMap(metric => this.history.detectSpikes(metric));
    return correlateSpikes(spikes, this.events);
  }

  render() {
    if (!this.root) return;
    this.renderNotice();
    this.renderCanvas();
    this.renderEventList();
  }

  renderNotice() {
    const notice = this.root.querySelector('#timeline-notice');
    if (!notice) return;
    if (this.availability.available) {
      notice.hidden = true;
      notice.textContent = '';
      return;
    }
    notice.hidden = false;
    const reasonKey = this.availability.reason === 'permission-denied'
      ? 'timelineLogPermissionDenied'
      : this.availability.reason === 'no-systemd'
        ? 'timelineLogNoSystemd'
        : 'timelineLogUnavailable';
    notice.textContent = t(reasonKey);
  }

  renderCanvas() {
    if (!this.canvas || typeof this.canvas.getContext !== 'function') return;
    const ctx = this.canvas.getContext('2d');
    const { width, height } = this.canvas;
    ctx.clearRect(0, 0, width, height);

    const now = Date.now();
    const startTime = now - this.windowMs;
    const scaleX = timestamp => ((timestamp - startTime) / this.windowMs) * width;
    const scalePercentY = value => height - (Math.min(100, Math.max(0, value)) / 100) * height;
    const scaleTempY = value => height - (Math.min(TEMP_DOMAIN_MAX, Math.max(0, value)) / TEMP_DOMAIN_MAX) * height;

    const metricColors = {
      cpu: readColor('--timeline-cpu', '#4f9dff'),
      ram: readColor('--timeline-ram', '#ff9f4f'),
      gpu: readColor('--timeline-gpu', '#7fd858'),
      temp: readColor('--timeline-temp', '#ff5f7f')
    };
    const severityColors = {
      critical: readColor('--danger', '#e53935'),
      error: readColor('--danger', '#e53935'),
      warning: readColor('--warning', '#f57c00'),
      info: readColor('--text-secondary', '#8a8f98')
    };

    for (const metric of ['cpu', 'ram', 'gpu']) {
      this.drawSeries(ctx, this.history.getSeries(metric), scaleX, scalePercentY, metricColors[metric]);
    }
    this.drawSeries(ctx, this.history.getSeries('temp'), scaleX, scaleTempY, metricColors.temp);

    const correlated = this.correlatedSpikes().filter(spike => spike.relatedEvents.length > 0);
    for (const spike of correlated) {
      const x = scaleX(spike.timestamp);
      ctx.fillStyle = readColor('--danger-tint', 'rgba(229, 57, 53, 0.15)');
      ctx.fillRect(x - 4, 0, 8, height);
    }

    for (const event of this.events) {
      const x = scaleX(event.timestamp);
      if (x < 0 || x > width) continue;
      ctx.strokeStyle = severityColors[event.severity] ?? severityColors.info;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
    }
  }

  drawSeries(ctx, points, scaleX, scaleY, color) {
    if (points.length < 2) return;
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    points.forEach((point, index) => {
      const x = scaleX(point.timestamp);
      const y = scaleY(point.value);
      if (index === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
  }

  renderEventList() {
    const list = this.root.querySelector('#timeline-events');
    if (!list) return;
    const correlated = this.correlatedSpikes().filter(spike => spike.relatedEvents.length > 0);
    const html = correlated.length === 0
      ? `<li class="timeline-event-empty">${escapeHtml(t('timelineNoCorrelatedEvents'))}</li>`
      : correlated.map(spike => {
        const time = new Date(spike.timestamp).toLocaleTimeString();
        const related = spike.relatedEvents.map(event =>
          `<li class="timeline-related-event timeline-severity-${escapeHtml(event.severity)}">
             ${escapeHtml(event.subsystemLabel)}: ${escapeHtml(event.message)}
           </li>`).join('');
        return `<li class="timeline-spike">
          <div class="timeline-spike-header">${escapeHtml(time)} — ${escapeHtml(spike.metric.toUpperCase())} ${escapeHtml(t('timelineSpikeTo'))} ${spike.value.toFixed(0)}</div>
          <ul class="timeline-related-events">${related}</ul>
        </li>`;
      }).join('');
    // Skip the DOM write (and the aria-live announcement it would trigger)
    // when nothing actually changed since the last poll tick.
    if (html === this.lastEventListHtml) return;
    this.lastEventListHtml = html;
    list.innerHTML = html;
  }
}
```

- [ ] **Step 5: Verify the sandboxed import graph still holds**

Run: `node --test tests/gui-import-graph.test.js`
Expected: PASS — `gui-timeline.js` is not yet imported by `gui-renderer.js` (that's Task 9), so this only proves the new file itself has no bare/Node imports once it's wired in next. If you want to check it now, temporarily grep it:

Run: `grep -n "^import" branches/gui/gui-timeline.js`
Expected: every specifier starts with `.` or `..` (all relative) — `./gui-dom.js`, `./i18n.js`, `./storage.js`, `../shared/monitoring/metric-history.js`, `../shared/monitoring/timeline-correlation.js`.

- [ ] **Step 6: Run lint**

Run: `npm run lint`
Expected: no errors on the new files.

- [ ] **Step 7: Commit**

```bash
git add branches/gui/gui-timeline.js branches/gui/gui-timeline.css branches/gui/enhanced-index.html \
  branches/gui/locales/en.json branches/gui/locales/ar.json
git commit -m "feat: add GUI Timeline tab (canvas overlay + accessible event list)"
```

---

## Task 9: Wire the Timeline tab into `gui-renderer.js`

**Files:**
- Modify: `branches/gui/gui-renderer.js`

**Interfaces:**
- Consumes: `TimelineView` from Task 8, `window.api.getKernelEvents` from Task 7.

- [ ] **Step 1: Import `TimelineView`**

In `branches/gui/gui-renderer.js`, add the import after the existing `DiagnosticsView` import:

```js
import { DiagnosticsView } from './gui-diagnostics.js';
import { TimelineView } from './gui-timeline.js';
```

- [ ] **Step 2: Instantiate and mount it alongside Diagnostics**

Find this block in the `GUIRenderer` constructor:

```js
    this.diagnostics = new DiagnosticsView({
      getFindings: () => recovery.run('diagnostics', () => window.api.getDiagnosticFindings(), { retries: 1 }),
      onApplyFix: (findingId) => this.applyDiagnosisFix(findingId)
    });
```

Add right after it:

```js
    this.timeline = new TimelineView({
      getKernelEvents: (windowMs) => recovery.run('kernel-events', () => window.api.getKernelEvents(windowMs), { retries: 1 })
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
    this.timeline.mount();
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
    this.timeline?.destroy?.();
```

- [ ] **Step 4: Add a `refreshTimeline()` method**

Find the existing `refreshDiagnostics()` method:

```js
  refreshDiagnostics() {
    return this.diagnostics.refresh();
  }
```

Add right after it:

```js
  refreshTimeline() {
    return this.timeline.refreshEvents().then(() => this.timeline.render());
  }
```

- [ ] **Step 5: Lazy-refresh on tab switch**

Find in `switchTab`:

```js
    if (tab === 'diagnostics') {
      this.refreshDiagnostics()?.catch?.(err => console.warn('Diagnostics lazy refresh failed:', err));
    }
```

Add right after it:

```js
    if (tab === 'timeline') {
      this.refreshTimeline()?.catch?.(err => console.warn('Timeline lazy refresh failed:', err));
    }
```

- [ ] **Step 6: Feed live stats into the Timeline's history buffer**

Find the module-level `pollStats` function's inner try block:

```js
    try {
      try {
        updateStatsDisplay(await recovery.run('system-stats', () => window.api.getSystemStats(), { retries: 1, timeoutMs: 4000 }));
      } catch (e) {
        console.error('Failed to refresh system stats:', e);
      }
      if (!tornDown && document.getElementById('monitor')?.classList.contains('active')) {
        try {
          await window.guiRenderer?.refreshMonitor();
        } catch (e) {
          console.error('Failed to refresh monitor panel:', e);
        }
      }
    } catch (e) {
      console.error('Stats poll failed:', e);
    } finally {
```

Replace with:

```js
    try {
      try {
        const stats = await recovery.run('system-stats', () => window.api.getSystemStats(), { retries: 1, timeoutMs: 4000 });
        updateStatsDisplay(stats);
        window.guiRenderer?.timeline?.recordStats(stats);
      } catch (e) {
        console.error('Failed to refresh system stats:', e);
      }
      if (!tornDown && document.getElementById('monitor')?.classList.contains('active')) {
        try {
          await window.guiRenderer?.refreshMonitor();
        } catch (e) {
          console.error('Failed to refresh monitor panel:', e);
        }
      }
      if (!tornDown && document.getElementById('timeline')?.classList.contains('active')) {
        try {
          await window.guiRenderer?.refreshTimeline();
        } catch (e) {
          console.error('Failed to refresh timeline panel:', e);
        }
      }
    } catch (e) {
      console.error('Stats poll failed:', e);
    } finally {
```

- [ ] **Step 7: Verify the sandboxed import graph**

Run: `node --test tests/gui-import-graph.test.js`
Expected: PASS — `gui-timeline.js` is now transitively imported from `gui-renderer.js`; the test asserts no specifier in the whole graph is a bare/Node import. If this fails, the error message names the offending file and specifier.

- [ ] **Step 8: Run the full test suite and lint**

Run: `npm test && npm run lint`
Expected: all PASS.

- [ ] **Step 9: Manual smoke test**

Run: `npm run start:gui`
Expected: app launches, a "Timeline" tab appears between "System Monitor" and "Modes & Custom", clicking it shows the window/resolution selects, an empty-but-live canvas, and "No spikes correlated with kernel events in this window." in the list. Leave it open ~30s and confirm the canvas lines start drawing as CPU/RAM/GPU samples accumulate. Switch to the `no-color` theme (Themes tab) and confirm the canvas disappears and only the controls + text list remain.

- [ ] **Step 10: Commit**

```bash
git add branches/gui/gui-renderer.js
git commit -m "feat: wire TimelineView into gui-renderer.js (tab switch + live stats feed)"
```

---

## Task 10: TUI Timeline rendering module (pure render functions)

**Files:**
- Create: `branches/tui/monitor-timeline.js`
- Test: `tests/monitor-timeline.test.js`

**Interfaces:**
- Produces: `renderSparkline(points, {max, width}) => string`, `renderMetricRow(metricKey, points, {theme, width}) => string`, `renderCorrelatedList(correlatedSpikes, {theme}) => string[]`, `renderAvailabilityNotice(availability) => string|null`. Consumed by Task 11.

- [ ] **Step 1: Write the failing tests**

Create `tests/monitor-timeline.test.js`:

```js
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  renderSparkline, renderMetricRow, renderCorrelatedList, renderAvailabilityNotice
} from '../branches/tui/monitor-timeline.js';

const NO_COLOR_THEME = { dim: '', reset: '', accent: '', warning: '', danger: '' };

test('renderSparkline returns one glyph per point, most recent last', () => {
  const points = [{ timestamp: 1, value: 0 }, { timestamp: 2, value: 100 }];
  const line = renderSparkline(points, { max: 100, width: 10 });
  assert.equal(line.length, 10);
  assert.ok(line.endsWith('█'), 'the 100% point should render as the tallest glyph');
});

test('renderSparkline pads short series with a placeholder glyph', () => {
  const line = renderSparkline([{ timestamp: 1, value: 50 }], { max: 100, width: 5 });
  assert.equal(line.length, 5);
});

test('renderSparkline handles an empty series without throwing', () => {
  assert.equal(renderSparkline([], { max: 100, width: 4 }).length, 4);
});

test('renderMetricRow includes the metric label and latest formatted value', () => {
  const points = [{ timestamp: 1, value: 42 }];
  const row = renderMetricRow('cpu', points, { theme: NO_COLOR_THEME, width: 10 });
  assert.match(row, /CPU/);
  assert.match(row, /42%/);
});

test('renderMetricRow formats temp in degrees rather than percent', () => {
  const points = [{ timestamp: 1, value: 65 }];
  const row = renderMetricRow('temp', points, { theme: NO_COLOR_THEME, width: 10 });
  assert.match(row, /65°C/);
});

test('renderCorrelatedList reports when nothing correlated', () => {
  const lines = renderCorrelatedList([], { theme: NO_COLOR_THEME });
  assert.equal(lines.length, 1);
  assert.match(lines[0], /No spikes correlated/);
});

test('renderCorrelatedList lists each spike and its related events', () => {
  const correlated = [{
    metric: 'cpu', timestamp: 1_700_000_000_000, value: 95, delta: 40,
    relatedEvents: [{ severity: 'error', subsystemLabel: 'AMD GPU (DMCUB)', message: 'DMCUB is not responding' }]
  }];
  const lines = renderCorrelatedList(correlated, { theme: NO_COLOR_THEME });
  assert.ok(lines.some(line => line.includes('CPU')));
  assert.ok(lines.some(line => line.includes('AMD GPU (DMCUB)') && line.includes('DMCUB is not responding')));
});

test('renderAvailabilityNotice returns null when logs are available', () => {
  assert.equal(renderAvailabilityNotice({ available: true }), null);
});

test('renderAvailabilityNotice explains a permission-denied failure', () => {
  const notice = renderAvailabilityNotice({ available: false, reason: 'permission-denied' });
  assert.match(notice, /insufficient permissions/);
});

test('renderAvailabilityNotice explains a no-systemd failure', () => {
  const notice = renderAvailabilityNotice({ available: false, reason: 'no-systemd' });
  assert.match(notice, /journalctl not found/);
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `node --test tests/monitor-timeline.test.js`
Expected: FAIL — module not found

- [ ] **Step 3: Write the implementation**

Create `branches/tui/monitor-timeline.js`:

```js
// Pure rendering for the TUI Correlated Event Timeline screen: block-glyph
// sparklines per metric plus a plain-text "Spikes & nearby events" section
// that renders identically in every theme, so screen-reader mode loses only
// the sparkline glyphs, never the correlation information itself.
import { formatPercent } from '../shared/format.js';

const SPARK_GLYPHS = ['▁', '▂', '▃', '▄', '▅', '▆', '▇', '█'];
const METRIC_LABELS = { cpu: 'CPU', ram: 'RAM', gpu: 'GPU', temp: 'Temp' };
const SEVERITY_LABELS = { critical: 'CRIT', error: 'ERR', warning: 'WARN', info: 'INFO' };

function sparkGlyph(value, max) {
  if (!Number.isFinite(value) || !Number.isFinite(max) || max <= 0) return SPARK_GLYPHS[0];
  const ratio = Math.min(1, Math.max(0, value / max));
  const index = Math.min(SPARK_GLYPHS.length - 1, Math.floor(ratio * SPARK_GLYPHS.length));
  return SPARK_GLYPHS[index];
}

export function renderSparkline(points, { max = 100, width = 40 } = {}) {
  if (!Array.isArray(points) || points.length === 0) return '·'.repeat(width);
  const slice = points.slice(-width);
  const glyphs = slice.map(point => sparkGlyph(point.value, max)).join('');
  return glyphs.length < width ? '·'.repeat(width - glyphs.length) + glyphs : glyphs;
}

export function renderMetricRow(metricKey, points, { theme = {}, width = 40 } = {}) {
  const label = METRIC_LABELS[metricKey] ?? metricKey.toUpperCase();
  const latest = points.length ? points[points.length - 1].value : 0;
  const max = metricKey === 'temp' ? 120 : 100;
  const line = renderSparkline(points, { max, width });
  const { dim = '', reset = '', accent = '' } = theme;
  const value = metricKey === 'temp' ? `${latest.toFixed(0)}°C` : formatPercent(latest, 0);
  return `${dim}${label.padEnd(5)}${reset} ${accent}${line}${reset} ${value.padStart(6)}`;
}

export function renderCorrelatedList(correlatedSpikes, { theme = {} } = {}) {
  const { dim = '', reset = '', warning = '', danger = '' } = theme;
  const withEvents = (correlatedSpikes ?? []).filter(spike => spike.relatedEvents?.length > 0);
  if (withEvents.length === 0) {
    return [`${dim}No spikes correlated with kernel events in this window.${reset}`];
  }
  const lines = [];
  for (const spike of withEvents) {
    const time = new Date(spike.timestamp).toLocaleTimeString();
    const hasSevere = spike.relatedEvents.some(e => e.severity === 'critical' || e.severity === 'error');
    const color = hasSevere ? danger : warning;
    lines.push(`${color}${time} — ${spike.metric.toUpperCase()} → ${spike.value.toFixed(0)}${reset}`);
    for (const event of spike.relatedEvents) {
      const severityLabel = SEVERITY_LABELS[event.severity] ?? 'INFO';
      lines.push(`    ${dim}[${severityLabel}] ${event.subsystemLabel}: ${event.message}${reset}`);
    }
  }
  return lines;
}

export function renderAvailabilityNotice(availability) {
  if (availability?.available) return null;
  if (availability?.reason === 'permission-denied') {
    return 'Kernel log access unavailable: insufficient permissions for journalctl/dmesg.';
  }
  if (availability?.reason === 'no-systemd') {
    return 'Kernel log access unavailable: journalctl not found and dmesg failed.';
  }
  return 'Kernel log access unavailable.';
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `node --test tests/monitor-timeline.test.js`
Expected: PASS (10 tests)

- [ ] **Step 5: Run lint**

Run: `npm run lint`
Expected: no errors.

- [ ] **Step 6: Commit**

```bash
git add branches/tui/monitor-timeline.js tests/monitor-timeline.test.js
git commit -m "feat: add TUI Timeline rendering (sparklines + correlated event list)"
```

---

## Task 11: Wire the Timeline screen into `tui-app.js`

**Files:**
- Modify: `branches/tui/tui-app.js`

**Interfaces:**
- Consumes: `MetricHistoryBuffer` (Task 4), `correlateSpikes` (Task 5), `kernelEvents` (Task 6), `renderMetricRow`/`renderCorrelatedList`/`renderAvailabilityNotice` (Task 10).

This task follows the exact raw-mode input pattern `showSystemMonitor()` already uses (own `createTerminalInput()`, a `redrawTimer`, a `while (keepRunning...)` poll loop, and the same stdin/raw-mode cleanup in a `finally` block) — simplified by dropping mouse support and field toggles, since Timeline has neither.

- [ ] **Step 1: Add imports**

In `branches/tui/tui-app.js`, add near the other shared-monitoring/backend imports (after `import { recovery } from '../shared/error-recovery.js';`):

```js
import { kernelEvents } from '../shared/monitoring/kernel-events-service.js';
import { MetricHistoryBuffer } from '../shared/monitoring/metric-history.js';
import { correlateSpikes } from '../shared/monitoring/timeline-correlation.js';
```

Add to the existing `import { enableMouse, disableMouse, createTerminalInput, hitTest } from './monitor-input.js';` line's neighbor imports, a new import:

```js
import {
  renderMetricRow, renderCorrelatedList, renderAvailabilityNotice
} from './monitor-timeline.js';
```

- [ ] **Step 2: Add the two new constants**

Find:

```js
const BAR_WIDTH = { detailed: 25, compact: 16 };
const REFRESH_RATES_MS = [500, 1000, 2000, 5000];
```

Add right after:

```js
const TIMELINE_WINDOW_OPTIONS_MS = [5 * 60 * 1000, 10 * 60 * 1000, 30 * 60 * 1000];
const TIMELINE_RESOLUTION_OPTIONS_MS = [1000, 2000, 5000, 10000];
const TIMELINE_METRICS = ['cpu', 'ram', 'gpu', 'temp'];
```

- [ ] **Step 3: Add constructor state**

Find:

```js
    this.monitorLayout = DEFAULT_LAYOUT;
```

(from the System Monitor settings block) and add nearby, in the constructor:

```js
    this.timelineWindowMs = TIMELINE_WINDOW_OPTIONS_MS[0];
    this.timelineResolutionMs = TIMELINE_RESOLUTION_OPTIONS_MS[0];
```

- [ ] **Step 4: Persist the two new settings in `loadConfig()`/`saveConfig()`**

In `loadConfig()`, add after the `MONITOR_LAYOUT_IDS.includes(...)` block:

```js
      if (TIMELINE_WINDOW_OPTIONS_MS.includes(config.timelineWindowMs)) {
        this.timelineWindowMs = config.timelineWindowMs;
      }
      if (TIMELINE_RESOLUTION_OPTIONS_MS.includes(config.timelineResolutionMs)) {
        this.timelineResolutionMs = config.timelineResolutionMs;
      }
```

In `saveConfig()`, add two fields to the `payload` object, right after `monitorLegend: this.monitorLegend,`:

```js
        monitorLegend: this.monitorLegend,
        timelineWindowMs: this.timelineWindowMs,
        timelineResolutionMs: this.timelineResolutionMs,
```

- [ ] **Step 5: Add the `'t'` main-menu shortcut**

Find:

```js
      case 'm': await this.showSystemMonitor(); break;
      case 'g': await this.showDiagnostics(); break;
```

Change to:

```js
      case 'm': await this.showSystemMonitor(); break;
      case 'g': await this.showDiagnostics(); break;
      case 't': await this.showTimeline(); break;
```

- [ ] **Step 6: Update the compact-menu, detailed-menu, and help-screen strings**

Find (compact menu):

```js
        `${dim}6 Custom · 7 Services · 8 Processes · 9 Themes · m Monitor · g Diagnostics · ` +
```

Change to:

```js
        `${dim}6 Custom · 7 Services · 8 Processes · 9 Themes · m Monitor · g Diagnostics · t Timeline · ` +
```

Find (detailed menu):

```js
    console.log(`│  g. 🩺 ${bold}Diagnostics${reset} ${dim}— conflicts, drift, thermal warnings...${reset}`);
```

Add right after:

```js
    console.log(`│  t. 📈 ${bold}Timeline${reset} ${dim}— correlate CPU/RAM/GPU/temp spikes with kernel log events${reset}`);
```

Find (help screen):

```js
    console.log(`│   ${dim}g${reset}               ${dim}—${reset} Diagnostics`);
```

Add right after:

```js
    console.log(`│   ${dim}t${reset}               ${dim}—${reset} Correlated Event Timeline`);
```

- [ ] **Step 7: Add the `showTimeline()` method**

Add this new method right after `showDiagnostics()`:

```js
  async showTimeline() {
    const history = new MetricHistoryBuffer({
      windowMs: this.timelineWindowMs,
      resolutionMs: this.timelineResolutionMs
    });
    let events = [];
    let availability = { available: true, source: null, reason: null };

    const fetchAll = async () => {
      try {
        history.recordSample(await monitor.getSystemStats());
      } catch {
        // Keep the last good sample rather than tearing the screen down.
      }
      try {
        await kernelEvents.refresh();
        availability = kernelEvents.getAvailability();
        events = kernelEvents.getRecentEvents({ windowMs: this.timelineWindowMs });
      } catch {
        availability = { available: false, source: null, reason: 'unknown' };
      }
    };

    const draw = () => {
      this.clear();
      this.printHeader();
      const { bold, dim, reset } = this.theme;

      console.log(`${bold}📈 Correlated Event Timeline${reset}`);
      console.log(
        `${dim}Window: ${this.timelineWindowMs / 60000}min · Resolution: ${this.timelineResolutionMs / 1000}s${reset}\n`
      );

      const notice = renderAvailabilityNotice(availability);
      if (notice) console.log(`${dim}${notice}${reset}\n`);

      if (!this.screenReaderMode) {
        for (const metric of TIMELINE_METRICS) {
          console.log(renderMetricRow(metric, history.getSeries(metric), { theme: this.theme }));
        }
        console.log('');
      }

      const spikes = TIMELINE_METRICS.flatMap(metric => history.detectSpikes(metric));
      const correlated = correlateSpikes(spikes, events);
      console.log(`${bold}Spikes & nearby events${reset}`);
      renderCorrelatedList(correlated, { theme: this.theme }).forEach(line => console.log(line));

      console.log(`\n${dim}Commands: w window · u resolution · r refresh · q/Esc back${reset}`);
    };

    await fetchAll();
    draw();

    let redrawTimer = setInterval(async () => {
      await fetchAll();
      draw();
    }, this.timelineResolutionMs);
    redrawTimer.unref?.();

    const terminalInput = createTerminalInput();
    let keepRunning = true;

    const handleInput = async ({ keys }) => {
      for (const key of keys) {
        const str = key.str ?? '';
        const name = key.name;
        // createTerminalInput() deliberately discards Enter/carriage-return
        // (see monitor-input.js's takePrintable()), so — same as
        // showSystemMonitor() — exit is q / Escape / Ctrl-C only, never Enter.
        if (str === 'q' || name === 'escape' || (key.ctrl && name === 'ctrl-c')) {
          keepRunning = false;
          return;
        }
        if (str === 'r') {
          await fetchAll();
        } else if (str === 'w') {
          this.timelineWindowMs = nextIn(TIMELINE_WINDOW_OPTIONS_MS, this.timelineWindowMs);
          history.setWindow({ windowMs: this.timelineWindowMs, resolutionMs: this.timelineResolutionMs });
          await this.saveConfig();
        } else if (str === 'u') {
          this.timelineResolutionMs = nextIn(TIMELINE_RESOLUTION_OPTIONS_MS, this.timelineResolutionMs);
          history.setWindow({ windowMs: this.timelineWindowMs, resolutionMs: this.timelineResolutionMs });
          clearInterval(redrawTimer);
          redrawTimer = setInterval(async () => { await fetchAll(); draw(); }, this.timelineResolutionMs);
          redrawTimer.unref?.();
          await this.saveConfig();
        } else {
          continue;
        }
        draw();
      }
    };

    const onData = async (chunk) => {
      if (!keepRunning || this.hasShutDown) return;
      try {
        await handleInput(terminalInput.feed(chunk));
      } catch (error) {
        console.warn('Timeline input handling failed:', error?.message || error);
      }
    };

    this.rl.close();
    const wasRaw = process.stdin.isRaw;
    const wasPaused = process.stdin.isPaused();
    process.stdin.setRawMode(true);
    process.stdin.resume();
    process.stdin.on('data', onData);

    try {
      while (keepRunning && !this.hasShutDown) {
        await this.delay(60);
      }
    } finally {
      keepRunning = false;
      clearInterval(redrawTimer);
      terminalInput.reset();
      process.stdin.removeListener('data', onData);
      try {
        if (process.stdin.isTTY) process.stdin.setRawMode(wasRaw);
      } catch {
        // stdin may already be closed
      }
      if (wasPaused) process.stdin.pause();
    }

    this.rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  }
```

- [ ] **Step 8: Run the full test suite and lint**

Run: `npm test && npm run lint`
Expected: all PASS.

- [ ] **Step 9: Manual smoke test**

Run: `npm run start:tui`
Expected: press `t` from the main menu; the Timeline screen appears with per-metric sparkline rows, a "Spikes & nearby events" section, and the `w`/`u`/`r`/`q`/Esc command hints. Press `u` a few times and confirm the "Resolution" line in the header cycles through 1s/2s/5s/10s. Press `a` from the main menu first to enable screen-reader mode, re-enter with `t`, and confirm the sparkline rows are gone but the "Spikes & nearby events" section still renders. Press `q` or Escape to exit back to the main menu and confirm the terminal is left in a sane (non-raw, cursor-visible) state.

- [ ] **Step 10: Commit**

```bash
git add branches/tui/tui-app.js
git commit -m "feat: add TUI Timeline screen (t key), window/resolution controls, persisted settings"
```

---

## Task 12: Final integration pass

**Files:**
- Modify: `AGENTS.md`

**Interfaces:** none (documentation + verification only).

- [ ] **Step 1: Run the full suite one more time**

Run: `npm test`
Expected: all tests PASS, including the 45 new unit tests added across Tasks 2–6 and 10
(7 + 7 + 9 + 6 + 6 + 10), plus the appended `asWindowMs` test in Task 7 (46 new tests total).

Run: `npm run lint`
Expected: no errors.

- [ ] **Step 2: Update `AGENTS.md` §3 ("Already implemented — do not re-implement")**

Add a new bullet to the list in `AGENTS.md`, matching the existing bullet style:

```markdown
- ✅ Correlated Event Timeline: `branches/shared/monitoring/{kernel-event-classifier,kernel-log-parser,kernel-events-service,metric-history,timeline-correlation}.js`
  (journalctl→dmesg fallback log ingestion + in-memory metric ring buffer + spike/event
  correlation), GUI Timeline tab (`branches/gui/gui-timeline.js`), TUI Timeline screen
  (`branches/tui/monitor-timeline.js`, `t` key in `tui-app.js`). GUI resolution options
  are 2/5/10s (fixed 2s poll floor); TUI is 1/2/5/10s (its own faster per-screen poll).
```

Also update the `Last updated:` line near the top of `AGENTS.md` to today's date and this commit, following the file's existing convention.

- [ ] **Step 3: Commit**

```bash
git add AGENTS.md
git commit -m "docs: record Correlated Event Timeline in AGENTS.md"
```
