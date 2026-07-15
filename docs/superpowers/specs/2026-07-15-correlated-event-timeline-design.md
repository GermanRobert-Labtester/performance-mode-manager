# Correlated Event Timeline — Design

## Context

Today, `branches/gui/gui-monitor.js` (GUI System Monitor tab) and the TUI's
`branches/tui/monitor-render.js` + `monitor-fields.js` show only **current-value**
snapshots — bars, pills, and stat lists refreshed on each poll. Neither frontend keeps
any history, so there is no way to see "what CPU/GPU/temp looked like over the last few
minutes," let alone line that history up against kernel log activity.

When a lag spike happens, diagnosing it today means manually opening a terminal,
running `journalctl -k` or `dmesg`, and eyeballing timestamps against whatever the user
remembers seeing in the Monitor tab a moment earlier. This feature closes that gap: a
timeline view that keeps a rolling history of metric samples, ingests kernel/system log
events in the background, and visually + textually correlates the two — so "was that
lag spike an i2c timeout, an amdgpu DMCUB error, or a Bluetooth hiccup" is answerable at
a glance instead of by cross-referencing logs after the fact.

**Scope:** `branches/shared/`, `branches/gui/`, `branches/tui/`, and `tests/` only.
Both frontends get the feature in this pass (confirmed with the user — this roughly
doubles UI surface area vs. a GUI-only slice, but keeps the two frontends in parity the
way Diagnostics did).

## Goals

1. A shared, in-memory rolling history of metric samples (CPU/RAM/GPU/temp/power),
   configurable window (5/10/30 min) and resolution, fed from each frontend's
   *existing* poll loop — no new polling infrastructure. Resolution options are
   bounded by what each frontend's existing poll cadence can actually deliver: TUI
   already exposes a configurable refresh rate (`REFRESH_RATES_MS`: 500/1000/2000/
   5000ms), so its Timeline resolution control reuses that selector directly, giving
   1/2/5/10s (10s rounds down to the nearest supported rate plus buffer-side
   downsampling). GUI's poll loop is a fixed 2000ms constant with no existing
   user control, and this feature isn't adding a second, independently-clocked poll
   loop just to chase 1s resolution — so GUI's Timeline resolution options are
   2/5/10s only (achieved by downsampling in `MetricHistoryBuffer`, not by polling
   faster). This is an intentional, minor asymmetry, not an oversight.
2. A shared kernel/system event log service: `journalctl -k` primary, `dmesg -T`
   fallback, classified by subsystem (i2c, amdgpu/DMCUB, Bluetooth, USB, thermal, OOM,
   ACPI, disk/NVMe, network, other) and severity (critical/error/warning/info).
3. Lightweight automatic spike detection per metric, each spike paired with any
   classified events within a small time window — surfaced as both a visual overlay
   (GUI canvas, TUI sparkline markers) *and* a plain-text list, so screen-reader/
   no-color users (already a first-class mode in this app) get equal value.
4. New GUI "Timeline" tab and new TUI `t` screen, following each frontend's existing
   tab/screen conventions (lazy-loaded like Diagnostics; keybinding help text updated).
5. Graceful degradation: if journalctl and dmesg are both unavailable (non-systemd,
   permission denied), metric graphs still render; an inline notice explains why
   correlation is unavailable.

## Non-goals

- No persistence of raw metric samples or log lines to disk — everything is in-memory
  and resets on restart, matching the read-only monitoring ethos already established.
- No automatic remediation — this is Monitoring-layer, read-only, same boundary rule as
  `diagnosis-service.js` (`getFindings()` only, no `applyFix`). Diagnosis's existing
  rules are untouched; the timeline does not feed or read `Finding[]`.
- No privilege escalation to read logs. If `dmesg` needs `CAP_SYSLOG`/journal-group
  membership the user doesn't have, that's surfaced as an inline error, not worked
  around with `sudo`.
- No new chart/plotting dependency — GUI rendering uses the Canvas 2D API directly
  (matches the app's zero-new-runtime-deps posture in `package.json`); TUI rendering
  uses block-character sparklines, matching the existing bar-glyph system in
  `monitor-render.js`.
- Correlation window (±5s default) and spike thresholds are fixed constants, not
  user-configurable — only window/resolution are exposed as controls, per YAGNI.

## Architecture

### New shared modules — `branches/shared/monitoring/`

**`kernel-events-service.js`** (Node-only — spawns processes, so GUI-side usage goes
through IPC, not a direct renderer import):

- `class KernelEventsService`, singleton export `kernelEvents`, mirroring
  `monitor-service.js`'s `MonitorService`/`monitor` pattern.
- `async refresh()` — incremental fetch: keeps `lastSeenTimestamp`; calls
  `journalctl -k -o json --since <ISO>` via `execFile` (never a shell string, per
  existing convention in `monitor-service.js`); parses NDJSON lines with
  `safe-json.js` helpers. On `ENOENT`/non-zero-exit/EACCES, falls back to
  `dmesg -T --nopager`, parsed with a timestamp-prefix regex. Appends newly-seen
  events into an internal ring buffer capped at 2000 entries (bounds memory
  regardless of log volume).
- `getRecentEvents({ windowMs })` — returns classified events from the ring buffer
  within the requested window; does **not** itself spawn a process (that only happens
  in `refresh()`, called on the same cadence as metric polling).
- `getAvailability()` — `{ available: boolean, source: 'journalctl'|'dmesg'|null, reason?: string }`
  so callers can render the "log access unavailable" notice.
- Classification: exported pure function `classifyEvent(rawMessage, priority)` —
  a small ordered list of `{ id, pattern, label }` (i2c, amdgpu-dmcub, bluetooth, usb,
  thermal, oom, acpi, disk, network, other), same one-concern-per-entry style as
  `branches/shared/diagnosis/rules/*.js`. Priority (syslog 0–7, from journalctl JSON's
  `PRIORITY` field, or inferred from dmesg's bracketed level when present) collapses to
  `critical | error | warning | info`.
- Pure and Node-dependent parts are separated deliberately: `classifyEvent`,
  `parseJournalLine(jsonText)`, and `parseDmesgLine(text)` are exported standalone so
  tests can feed canned strings without spawning real `journalctl`/`dmesg` (neither is
  guaranteed present in a CI sandbox) — same testability pattern as
  `MonitorService.sampleProcesses` being overridable in `tests/monitor-service.test.js`.

**`metric-history.js`** (pure, zero Node built-ins — browser-safe like `format.js`,
`monitor-config.js`, `monitor-styles.js` today, so it can be imported directly by the
sandboxed GUI renderer *and* the TUI process without crossing an IPC boundary on the
hot per-tick path):

- `class MetricHistoryBuffer` — constructed with `{ windowMs, resolutionMs }`;
  internally a fixed-length ring buffer sized `windowMs / resolutionMs` per metric key
  (cpu, ram, gpu, temp, power — whatever `getSystemStats()`/`getExtendedStats()`
  already returns; no new metrics are introduced).
- `recordSample(stats)` — pushes one sample per metric, tagged with `Date.now()`;
  downsamples by resolution (drops samples arriving faster than `resolutionMs` since
  the last recorded one, so callers can keep polling at whatever cadence the frontend
  already uses without double-counting).
- `setWindow({ windowMs, resolutionMs })` — resizes the ring buffers in place
  (dropping oldest samples if shrinking) so the GUI/TUI window/resolution controls
  don't require recreating the whole object.
- `getSeries(metricKey)` → `Array<{ timestamp, value }>`.
- `detectSpikes(metricKey)` → pure per-metric threshold/delta rules (CPU/GPU: delta
  ≥30 percentage points sample-to-sample OR absolute ≥90%; temp: crosses the same
  warning threshold `branches/shared/diagnosis/rules/thermal.js` already uses, imported
  from there rather than re-declared, so the two stay in sync; ram: crosses 90% or a
  swap-usage jump reusing the shape of `swap-pressure.js`'s check where practical).
  Returns `Array<{ timestamp, value, delta }>`.

**`timeline-correlation.js`** (pure, shared):

- `correlateSpikes(spikes, events, { windowMs = 5000 })` → for each spike, attaches
  `events.filter(e => Math.abs(e.timestamp - spike.timestamp) <= windowMs)`. Returns
  `Array<{ metric, timestamp, value, delta, relatedEvents: Event[] }>` — this is the
  single shape both frontends render (as an overlay *and* as the accessible list), so
  there is exactly one correlation algorithm, not a GUI copy and a TUI copy.

### GUI wiring

- `branches/gui/main.js`: import `kernelEvents` from the new service; add
  `ipcMain.handle('getKernelEvents', ...)` (read-only, no args — same
  try/catch-with-stable-fallback shape as `getDiagnosticFindings`, falling back to
  `{ available: false, events: [] }` on error) and a `refreshKernelEvents` tick — reuse
  the existing pattern of exposing state via `ipcMain.handle`, refreshed by the
  renderer's own poll cadence calling it, matching how `getSystemStats` is re-fetched
  on every `pollStats()` rather than main.js running its own timer.
- `branches/gui/preload.cjs`: add `getKernelEvents` to `ALLOWED_CHANNELS` and the
  exposed `api`.
- `branches/gui/gui-timeline.js` (new, ~200–250 lines, sized like `gui-diagnostics.js`):
  `TimelineView` class owning a `MetricHistoryBuffer` instance, a canvas element,
  window/resolution `<select>` controls (persisted via `app-state.js`/`storage.js`
  exactly like the Monitor tab's style/layout prefs), and the accessible event list.
  Canvas draws: one line series per metric (colors from the active theme's existing
  palette, not new colors), vertical marker lines at event timestamps colored by
  severity, and a shaded band under correlated-spike regions. Hover/click hit-testing
  shows a small tooltip with the event's classification + message. When
  `theme.mode === 'none'` (no-color / screen-reader mode) the canvas is skipped
  entirely in favor of the always-rendered text list, matching the existing
  `bar()`/bar-glyph skip behavior in `monitor-render.js`.
- `branches/gui/enhanced-index.html`: new `tab-timeline` button + `#timeline`
  `tab-content` panel, inserted after Monitor, before Modes & Custom — same
  `role="tab"`/`aria-controls` markup as the existing tabs.
- `branches/gui/gui-renderer.js`: add `'timeline'` to the lazy-load-on-first-visit tab
  set (`switchTab`), same as `diagnostics`/`processes`/`services` today.
- i18n: new keys in `locales/en.json`/`locales/ar.json` for tab label, controls, and
  the "kernel log access unavailable" notice, following existing key-naming.

### TUI wiring

- `branches/tui/tui-app.js`: new `case 't': await this.showTimeline(); break;` (key is
  currently unbound); help-screen and status-bar strings updated alongside the
  existing `g`/Diagnostics entries; owns a `MetricHistoryBuffer` instance fed from the
  existing `this.statsTimer` tick (`STATS_INTERVAL_MS`/`REFRESH_RATES_MS` already
  drive the resolution — the Timeline's resolution control reuses the same refresh-
  rate selector rather than introducing a second, conflicting one) and calls
  `kernelEvents.refresh()`/`getRecentEvents()` directly (no IPC — TUI shares a process
  with the backend).
- `branches/tui/monitor-timeline.js` (new): rendering — one row per metric using
  block-glyph sparklines (▁▂▃▄▅▆▇█, consistent with the bar-glyph approach in
  `monitor-render.js`), with an event marker glyph placed at the nearest column, plus
  a plain-text "Spikes & nearby events" section below (timestamp, metric, value,
  matched event text) that renders identically regardless of theme. In screen-reader
  mode (`this.screenReaderMode`), only the plain-text section renders — no sparkline
  glyphs — matching the existing linear-output rule for that mode.
- `branches/tui/monitor-layouts.js`/`monitor-fields.js`: extended only if the existing
  layout system is reused for panel placement; otherwise `monitor-timeline.js` renders
  its own screen the way `showDiagnostics()`'s screen is self-contained today (to be
  confirmed against actual file structure during planning — not a design-level
  decision).

## Data flow

```
journalctl -k --since <ISO>  (fallback: dmesg -T)
        │  execFile, parsed by parseJournalLine/parseDmesgLine, classified
        ▼
KernelEventsService ring buffer (capped 2000 events)
        │
        ├─ GUI: ipcMain.handle('getKernelEvents') ── preload ── gui-timeline.js
        └─ TUI: direct import ── monitor-timeline.js

existing poll tick (GUI: STATS_POLL_INTERVAL_MS; TUI: STATS_INTERVAL_MS/REFRESH_RATES_MS)
        ▼
MetricHistoryBuffer.recordSample(stats)   (per-frontend instance, pure/shared class)
        ▼
MetricHistoryBuffer.detectSpikes(metricKey)
        ▼
correlateSpikes(spikes, kernelEvents)  (pure, shared)
        ▼
   GUI: canvas overlay + accessible list        TUI: sparkline markers + text list
```

## Error handling

- `KernelEventsService.refresh()` failures never throw past the service boundary:
  journalctl failure triggers the dmesg fallback; if both fail, `getAvailability()`
  reports `available: false` with a `reason` (`'no-systemd' | 'permission-denied' |
  'unknown'`), and both frontends render their inline notice instead of blank space.
  This mirrors `error-recovery.js`'s existing philosophy of stable fallbacks over
  thrown errors crossing into UI code.
- Metric history and correlation are pure in-memory operations with no I/O, so they
  have no failure mode beyond defensive `Number.isFinite` guards already used
  elsewhere in this codebase (e.g., `monitor-service.js`'s `sampleProcesses` filter).

## Accessibility

- No information is conveyed by color or canvas position alone: every spike/event
  correlation that appears visually also appears in the always-rendered text list —
  the same rule this app already applies to Diagnostics findings and notification
  severities.
- No-color/no-motion themes and TUI screen-reader mode skip the canvas/sparkline
  glyphs entirely and show only the text list, consistent with existing `theme.mode
  === 'none'` handling in `monitor-render.js`.
- New controls (window/resolution selects, canvas tooltip triggers) get the same
  focus-visible/ARIA treatment as existing Monitor tab controls (`a11y.js`).

## Testing

- `tests/kernel-events-classification.test.js` — `classifyEvent()` against canned
  strings per subsystem (i2c timeout, amdgpu DMCUB error, Bluetooth hiccup, etc.) and
  priority-to-severity mapping.
- `tests/kernel-events-parsing.test.js` — `parseJournalLine()`/`parseDmesgLine()`
  against canned journalctl JSON and dmesg text samples, including malformed/partial
  lines (must not throw).
- `tests/metric-history.test.js` — ring buffer sizing/downsampling/window-resize,
  `detectSpikes()` threshold behavior (including reused thermal threshold).
- `tests/timeline-correlation.test.js` — `correlateSpikes()` windowing edge cases
  (event exactly at boundary, multiple events per spike, no events).
- `tests/gui-import-graph.test.js` — extended (or confirmed already covering) so
  `gui-timeline.js`/`metric-history.js` don't pull Node built-ins into the renderer
  bundle, same guard that exists for the rest of the GUI module graph.
- Existing `npm test`/`npm run lint` must stay clean.

## Open questions resolved during brainstorming

- Target surface: **both GUI and TUI** (not GUI-only).
- Log source: **journalctl primary, dmesg fallback**.
- Window/resolution: **user-configurable** — 5/10/30 min windows; resolution options
  are 1/2/5/10s on TUI and 2/5/10s on GUI (bounded by each frontend's existing poll
  cadence — see Goal 1).
- Correlation behavior: **auto-highlight spikes + nearby events**, not pure visual
  overlay — driven by accessibility (screen-reader/no-color users need a non-visual
  signal) as much as by convenience for sighted users.
