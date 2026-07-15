# Per-Process Power Attribution — Design

## Context

Today, both frontends show per-process CPU% (via `MonitorService.sampleProcesses()`, backed by `ps`) and whole-system power draw (`MonitorService.readPowerDraw()`, a battery-discharge → RAPL → hwmon fallback chain), but nothing connects the two. On a laptop with an AMD APU, "which process is actually costing me battery/thermal headroom" is a materially different — and more actionable — question than raw CPU%, especially since a GPU-hardware-accelerated Chromium tab and a Lutris game session can look similar on CPU% alone while being very different GPU consumers.

This feature adds per-process CPU and GPU wattage **estimates** (proportional-share heuristics over data this app can actually measure) plus a real, measured per-process GPU engine busy% — all confirmed feasible on this exact machine during design (see Architecture). It optionally cross-checks against `powertop`'s own per-process estimates when the app is already running as root.

**Scope:** `branches/shared/monitoring/`, `branches/gui/`, `branches/tui/`, `tests/`. Read-only Monitoring-layer addition only — no new mutation surface, no changes to Tuning or Diagnosis.

## Goals

1. Real per-process GPU engine busy% from `/proc/[pid]/fdinfo/*` (`drm-engine-gfx`/`drm-engine-compute` nanosecond counters, two-sample delta — the same technique `nvtop` and newer `btop` GPU panels use), confirmed present and unprivileged-readable on this machine right now.
2. Per-process **estimated** CPU wattage: existing total system power (`readPowerDraw()`) apportioned by each process's CPU% share.
3. Per-process **estimated** GPU wattage: a new total-GPU-power reading (`/sys/class/drm/card*/device/hwmon/hwmon*/power1_input`, confirmed present at 11–23W on this Barcelo APU) apportioned by each process's GPU engine-busy% share. When no such sensor exists on a given GPU, GPU wattage is `null` ("not measurable on this hardware"), never a fabricated number.
4. Optional `powertop` per-process cross-check, attempted only when the process is already running as root (`start:gui-sudo`/`start:tui-sudo`), refreshed on its own slow (~60s) cadence since `powertop --csv --time=N` blocks for the sample duration. Parsed defensively (header-driven column lookup, not fixed positions) since the exact CSV schema could not be verified live in this environment (running `powertop` here requires a password this session doesn't have) — if the expected columns aren't found, or a process can't be matched, that process simply shows no powertop column rather than a wrong number.
5. New "Power" tab (GUI) / `p` screen (TUI), each their own dedicated surface per the user's choice, not an extension of the existing Processes view.

## Non-goals

- No new privileged writes — this is Monitoring-layer, read-only, same boundary as every other Monitoring addition.
- No attempt to make CPU-share + GPU-share sum to exactly total system power. On an APU the RAPL package rail and the GPU's own `power1_input` rail can overlap (the GPU is part of the same package) — these are two independent "how much of *this specific rail* does this process account for" numbers, not components of one energy budget.
- No automatic `powertop --calibrate` — that's a multi-minute, battery-only, disruptive operation; this feature only ever runs `powertop --csv --time=5` against whatever calibration state (or lack of one) already exists on the system.
- No history/timeline treatment — this is a ranked snapshot list (like the existing Processes view), not a time-series metric; it does not feed `MetricHistoryBuffer`.
- fdinfo scanning is scoped to the top 50 processes by CPU (reusing `MonitorService.getProcesses()`'s existing cache/cap), not every process on the system — see Architecture for why, and the (small, disclosed) coverage gap this implies.

## Architecture

### `MonitorService` additions — `branches/shared/monitoring/monitor-service.js`

New state fields (alongside the existing `gpuSource`/`raplPath` probe-state fields):
- `this.gpuPowerPath` — `undefined` = not probed, `null` = unavailable, string = sysfs path once found.
- `this.lastGpuProcessSample` — `{ engineNs: {[pid]: number}, timestamp } | null`, the previous fdinfo sample for two-sample delta computation (same pattern as `lastCpuSample`).

New methods:
- `findGpuPowerPath()` — mirrors `findGpuSource()`: walks `/sys/class/drm/card*/device/hwmon/hwmon*/`, returns the first `power1_input` file found, or `null`.
- `readGpuPowerWatts()` — mirrors `readGpuUsage()`'s caching/re-probe-on-failure pattern; reads `this.gpuPowerPath` via the existing `readSysFile()` helper (which already runs every read through `assertSafeSystemPath()`), converts µW → W.
- `sampleGpuEngineTimes(pids)` — for each pid: `fs.readdir('/proc/<pid>/fdinfo')` (direct, like `findGpuSource()`'s directory listing — the base path is built from an already-validated integer pid, not user input), then for each fd entry, `readSysFile('/proc/<pid>/fdinfo/<fd>')` (routed through the existing safe-path guard; `/proc/<pid>/fdinfo/N` is a plain pseudo-file, not a symlink, so it isn't caught by `safe-path.js`'s `/proc/*/fd/` escape-hatch guard, which specifically targets the *symlink* `fd` directory, not `fdinfo`). If the file contains a `drm-driver:` line, sums `drm-engine-gfx`/`drm-engine-compute` nanosecond values. Tolerates any per-pid or per-fd failure (process exited, `EACCES` for another user's process) via `Promise.allSettled`, matching `settleReaders`'s philosophy elsewhere in this file.
- `getProcessPower()` — orchestrates: `getProcesses()` (existing, cached, top-50-by-CPU list — this is the deliberate scoping in Non-goals: bounding fdinfo I/O to a capped, already-computed list rather than re-scanning every system process every refresh), `readPowerDraw()`, `readGpuPowerWatts()`, and a new `sampleGpuEngineTimes()` call against those 50 pids; diffs the new sample against `lastGpuProcessSample` via the pure `computeGpuBusyPercents()`; combines everything via the pure `estimateProcessPower()`. Never throws — returns `[]` on failure, matching `getProcesses()`'s own error handling.

### `branches/shared/monitoring/process-power-estimate.js` (new, pure — no I/O)

- `computeGpuBusyPercents(previousEngineNs, currentEngineNs, deltaMs)` — per-pid `(deltaNs / 1e9) / (deltaMs / 1000) * 100`, clamped `[0, 100]`, tolerant of counter resets (pid reuse) and a missing previous sample (returns `{}`).
- `estimateProcessPower({ processes, gpuBusyPercents, totalPowerW, totalGpuPowerW })` — combines each process's CPU% (from `processes`) and GPU% (from `gpuBusyPercents`) into `{ pid, name, cpuPercent, estCpuPowerW, gpuPercent, estGpuPowerW }`, apportioning `totalPowerW`/`totalGpuPowerW` by each process's share of the *system-wide total* of that metric. `estGpuPowerW` is `null` specifically when `totalGpuPowerW <= 0` (no sensor found at all) — distinct from a real `0` (sensor present, this process's measured share is zero). Filters out fully-idle entries and sorts by combined estimated wattage descending.

### `branches/shared/monitoring/powertop-service.js` (new, Node — sudo-mode only)

- `isRunningAsRoot()` — `process.getuid?.() === 0`.
- `class PowertopService`: `refresh()` is a no-op unless `isRunningAsRoot()`; otherwise, rate-limited to once per 60s, runs `execFile('powertop', ['--csv=<app-owned tmp path>', '--time=5'], { timeout: 15000 })` (fixed args array, never a shell string), reads and deletes the temp file, and parses it defensively:
  - Splits into lines, tries `;` then `,` as the delimiter (powertop's CSV format is not fully consistent across versions and could not be verified live in this environment — see Goal 4).
  - Searches for a header row containing both a power/watt-like column and a process-name/description-like column; if none is found, marks the whole refresh `available: false` and stops.
  - Parses subsequent rows against that header's column positions, extracts a wattage value via `/([\d.]+)\s*(m?W)/i` (dividing by 1000 for `mW`), and matches the row's process-name field to our own process list by exact, case-insensitive name match (no fuzzy matching — a wrong match is worse than no match).
- `getProcessEstimates()` — returns `{ available: boolean, byName: {[lowercaseName]: watts} }` from the last successful parse.
- **Known risk, called out explicitly rather than hidden:** this parser's column-name assumptions are unverified against a real `sudo powertop` run (this session has no root password). It fails safe — "unavailable" rather than wrong numbers — but should be checked against real output on first use, and the header-search approach means a differently-worded but structurally similar column name will likely still be found.

### GUI wiring

- `main.js`: new `ipcMain.handle('getProcessPower', ...)` (read-only, no args, stable-empty-array fallback like `getProcesses`) and `ipcMain.handle('getPowertopEstimates', ...)` (same shape, returns `{ available: false, byName: {} }` when not root or unavailable).
- `preload.cjs`: both channels added to `ALLOWED_CHANNELS` and `api`.
- New tab "Power" (`gui-power.js`, new CSS, new tab markup — same structure as the Timeline tab added earlier this session): a sortable ranked list (name, PID, CPU%, Est. CPU Power, GPU%, Est. GPU Power, optional Powertop column when available) with a summary line showing total system power and total GPU power for context. Refreshed the same way Diagnostics already is — once on tab switch, plus a manual "Refresh" button — rather than on every 2s stats-poll tick, since fdinfo scanning is heavier than reading `/proc/stat` and this is a ranked snapshot list (like Processes/Diagnostics), not a continuously-live chart like the metric graphs.

### TUI wiring

- New `p` main-menu shortcut → `showPower()` screen. This is a ranked snapshot, not a continuously-live chart, so it follows `showDiagnostics()`'s simpler `this.ask()`-loop convention (readline-based, Enter works normally to go back, `r` re-samples) rather than the raw-mode `createTerminalInput()` pattern a genuinely-live screen would need — matching the same "which existing pattern fits" judgment call the codebase already makes per-screen.

## Error handling

- Every new sysfs/proc read degrades to a stable empty/zero/`null` value rather than throwing into UI code, matching every existing Monitoring-layer read.
- `powertop` unavailability (not root, binary missing, timeout, unparseable output) always degrades to `{ available: false }` — the per-process CPU/GPU estimate list still renders fully without it.

## Accessibility

- Both frontends already render this kind of ranked list as plain text/DOM (no canvas here, unlike the Timeline), so there's no color-only-signal concern to design around — sortable columns and text values are inherently accessible.

## Testing

- `tests/process-power-estimate.test.js` — pure `computeGpuBusyPercents`/`estimateProcessPower` unit tests (counter deltas, counter-reset tolerance, the `null`-vs-`0` GPU-availability distinction, sorting, idle-entry filtering).
- `tests/monitor-service-gpu-power.test.js` — `sampleGpuEngineTimes()` exercised against this session's real `/proc` (following the existing convention in `tests/monitor-service.test.js` of running real system commands rather than mocking, since the constraints AGENTS.md documents about this environment already having `amdgpu` fdinfo data hold for CI on similar hardware but the test tolerates zero DRM clients being present by asserting shape, not exact values).
- `tests/powertop-service.test.js` — CSV parser tested against a hand-authored representative sample (flagged in a comment as unverified against a live powertop run) plus malformed/empty/no-recognizable-header input, all of which must degrade to `available: false` without throwing.
