# Three-Layer Architecture (Monitoring / Tuning / Diagnosis) — Design

## Context

Performance Mode Manager v2.0 ships parallel GUI (`branches/gui/`) and TUI
(`branches/tui/`) frontends over a shared backend (`branches/shared/`).

The shared backend is currently one god-class: `branches/shared/system-controller.js`
(1145 lines) mixes read-only stat sampling (CPU/RAM/GPU/power/temp/disk/network/battery,
process and service listing) with system-mutating actions (service start/stop, process
kill, CPU governor/turbo/swappiness/frequency, cache clearing, I/O scheduler, VM dirty
ratios). `applyProfile()` in particular is a 15-branch `if (profile.settings?.x) { ... }`
chain — every new tunable setting means another isolated branch, with no shared shape
between them and no way to introspect "what is the current value of setting X" without
re-deriving it ad hoc.

There is no diagnosis capability today. `core-profiles.js` even defines a
`PROFILE_RECOMMENDATIONS` table (workload → suggested profile) that nothing reads.

**Scope:** `branches/shared/`, `branches/gui/`, and `branches/tui/` only.
`git/commit-ready-performance-optimisation-app` (the separately committed release
snapshot) is out of scope — this work does not touch it or sync into it.

## Goals

1. Split the shared backend into three layers with real module boundaries — Monitoring
   (read-only), Tuning (mutates system state), Diagnosis (derives findings from the
   other two) — so each stays small and single-purpose instead of one growing class.
2. Replace `applyProfile`'s if-chain with a declarative settings registry, so adding a
   tunable setting is one registry entry, not a new branch, and so Diagnosis can read
   "current value of setting X" through the same registry instead of re-deriving it.
3. Add a real Diagnosis layer: a small rule engine producing `Finding[]` from a
   Monitoring snapshot + current Tuning state, covering conflicting power daemons,
   profile drift, thermal warnings, swap pressure, and battery/profile mismatch.
4. Give both TUI and GUI a third top-level surface (Diagnostics) alongside their
   existing profile/tuning UI and System Monitor, so the layering is visible to the
   user, not just internal.
5. Preserve all existing behavior — profiles, keybindings, themes, IPC surface shape.
   This is a structural refactor plus one additive feature, not a behavior change to
   existing flows.

## Non-goals

- Workload-based profile suggestions (activating `PROFILE_RECOMMENDATIONS` by detecting
  running apps) — the rule engine is designed so this can be added as another rule
  source later, but it does not ship in this pass.
- Any change to `git/commit-ready-performance-optimisation-app`.
- Rewriting `tui-app.js` or `gui-renderer.js` wholesale. Both keep their existing
  per-screen/per-tab coordinator shape; only their calls into the backend change from
  one god-object to the specific layer they need.

## Architecture

### Monitoring layer — `branches/shared/monitoring/monitor-service.js`

Pure read-only observation, extracted verbatim (same logic, same caching behavior) from
the current `SystemController`:

- `getSystemStats()`, `getExtendedStats()`, `getServices()`, `getProcesses()`,
  `sampleProcesses()`
- Every `read*` method: CPU/per-core CPU, RAM, GPU, power (supply/RAPL/hwmon), temp,
  disk, all-disks, network throughput, uptime, load average, CPU details, mem details,
  battery, top processes, sys info
- Internal sampling state stays here: `lastCpuSample`, `lastPerCoreSample`,
  `tempZonePath`, `raplPath`, `lastRaplSample`, `lastRaplPower`, `gpuSource`,
  `netInterface`, `lastNetSample`

`getServices()` reads service *metadata* (name/description/active/safe) from
`SAFE_SERVICES`, which is owned by the Tuning layer's `core-profiles.js` (it's tuning
configuration data — what's safe to stop and why). Monitoring imports it read-only;
this is the one intentional cross-layer data dependency and is documented at the
import site.

Exported as a singleton: `export default new MonitorService()`.

### Tuning layer — `branches/shared/tuning/`

- `tuning-service.js`: service start/stop, process kill (`killProcess`,
  `killProcessesByPattern`, `killHighResourceBackgroundProcesses`), cache clearing
  (`clearSystemCaches`, `clearUserCaches`), and the privilege/auth-cache logic
  (`isRoot`, `authCache`, `checkAuthCache`, `addToAuthCache`, `clearAuthCache`,
  `runPrivilegedShell`) — moved verbatim from `SystemController`.
- `tunable-settings.js`: the registry that replaces the `applyProfile` if-chain. One
  entry per setting:

  ```js
  {
    id: 'cpuGovernor',
    apply: (controller, value) => controller.setCPUGovernor(value),
    readCurrent: async (monitor) => (await monitor.readCpuDetails()).governor,
  }
  ```

  Entries: `cpuGovernor`, `turbo`, `swappiness`, `cpuFreqMax`, `vmDirtyRatio` (+
  `vmDirtyBackgroundRatio` as a paired setting), `disableCStates`,
  `disableEnergyState`, `disableNicPowerSave`, `setIoSchedulerPerformance`,
  `clearSystemCaches`, `clearUserCaches`, `killBackgroundProcesses`. Each keeps its
  existing underlying `set*`/`disable*`/`clear*` method as the actual implementation —
  this registry is a dispatch table over them, not a rewrite of the sysfs-poking logic.

  `applyProfile(profile)` becomes: iterate `Object.entries(profile.settings ?? {})`,
  look up each key in the registry, call `.apply(this, value)`, collect warnings — same
  outward behavior, no more hand-written branch per setting.

  `readCurrent` is optional per entry (some settings, like `clearSystemCaches`, aren't
  meaningfully "current" — they're one-shot actions) and is what Diagnosis's
  profile-drift rule calls into.

- `core-profiles.js` moves here unchanged (`PROFILES`, `SAFE_SERVICES`,
  `CRITICAL_SERVICES`, `PROFILES_REQUIRING_CONFIRMATION`, `PROFILE_RECOMMENDATIONS` —
  the last stays unused per Non-goals, just relocated).

Exported as a singleton: `export default new TuningService()`.

### Diagnosis layer — `branches/shared/diagnosis/` (new)

- `diagnosis-service.js`: `DiagnosisService`, constructed with references to the
  `monitor` and `tuning` singletons. `getFindings()` builds a context object
  (`{ stats, extendedStats, services, selectedProfile, tunableCurrentValues }`) and
  runs every rule against it, returning `Finding[]` sorted by severity
  (`critical` > `warning` > `info`).
- `rules/` — one file per rule, each `(context) => Finding[]`:
  - `conflicting-daemons.js` — flags services in `SAFE_SERVICES` marked
    `safe: false` with a "conflicts with this app" `what` text (`tuned`, `tlp`,
    `auto-cpufreq`, `power-profiles-daemon`) that are currently active.
  - `profile-drift.js` — for the currently selected profile, compares each
    declared `settings` value against `tunableCurrentValues` (via each entry's
    `readCurrent`) and reports a finding per mismatch, with a suggested fix that
    re-applies just that setting.
  - `thermal.js` — warns above a threshold (reuse existing warning/critical
    temperature bands already implicit in TUI's `formatTemp`), critical near
    throttle range.
  - `swap-pressure.js` — warns when `memDetails.swapUsed / swapTotal` is high
    while `swappiness` is also high, since that combination is the "why is my
    disk thrashing" case.
  - `battery-mismatch.js` — warns when on battery, capacity is low, and the
    selected profile is `performance` or `extreme-performance`.
- `finding.js` — the `Finding` shape: `{ id, severity, title, detail, suggestedFix?: { label, action: () => Promise } }`. `action` is a thunk closing over the specific
  `tuning` call needed (e.g. re-apply one setting, or stop a conflicting service) so
  the UI layer never needs to know how to fix something, just how to invoke the fix.

Exported as a singleton: `export default new DiagnosisService(monitor, tuning)`.

### Composition

No merged facade object. Each frontend imports exactly the singletons it needs:

```js
import monitor from '../shared/monitoring/monitor-service.js';
import tuning from '../shared/tuning/tuning-service.js';
import diagnosis from '../shared/diagnosis/diagnosis-service.js';
```

This is deliberate: a merged `systemController`-style facade is what let monitoring and
tuning blur together in the first place. Call sites naming the layer they're calling
(`tuning.applyProfile(...)` vs `monitor.getSystemStats()`) makes the boundary visible at
every call site, not just in the file layout.

### TUI integration — `branches/tui/`

`tui-app.js` keeps its single coordinator class (`PerformanceModeTUI`) — it owns
shared chrome (header, theme, menu loop) that all three layers' screens use, and
splitting that further isn't warranted by this change. What changes:

- All `systemController.X` calls become `monitor.X`, `tuning.X`, or `diagnosis.X`
  per call site.
- New menu entry `g` — **Diagnostics** — alongside existing `6`–`9`/`m`. Renders
  `diagnosis.getFindings()` grouped by severity (critical first), each with its
  `suggestedFix.label` and a keypress to invoke `suggestedFix.action()`, then
  refreshes findings.
- Menu legend and help screen (`showHelp`) gain the `g` entry.
- No change to System Monitor (`m`) or profile screens beyond the import-path
  rename — their behavior is unchanged.

### GUI integration — `branches/gui/`

- New tab: **Diagnostics**, added to the tab bar in `enhanced-index.html` next to
  `Services`/`Processes`/`System Monitor`/`Modes & Custom`/`Info`.
- New module `gui-diagnostics.js`, matching the existing per-tab pattern
  (`gui-monitor.js`, `gui-processes.js` are siblings of the same shape): renders the
  findings list, wires the "Apply fix" button per finding to
  `window.api.applyDiagnosisFix(findingId)`.
- `branches/gui/main.js`: `IPC_METHODS` flat dispatch list is replaced with a lookup
  built from the three services (`{ ...monitorMethods, ...tuningMethods,
  ...diagnosisMethods }`), plus two new channels: `getDiagnosticFindings` and
  `applyDiagnosisFix`. Existing channel names (`getServices`, `applyProfile`, etc.)
  are unchanged, so no existing renderer call site needs to change shape.
- `preload.cjs`: add `getDiagnosticFindings` and `applyDiagnosisFix` bridge methods.
  Everything else unchanged.

`applyDiagnosisFix(findingId)` on the main-process side re-runs `getFindings()`,
locates the finding by id, and invokes its `suggestedFix.action()` — findings and their
fix thunks are not serialized across IPC (functions can't cross the bridge), only the
id is, and the action is re-resolved server-side.

## Error handling

Same posture as today: diagnosis rules run against already-defensive Monitoring reads
(each `read*` method already catches and returns a zero/null default) and Tuning actions
already return `{ success, error }`/`{ success, warnings }` shapes. `getFindings()` wraps
the whole rule pass in a try/catch and returns `[]` on unexpected failure rather than
tearing down the Diagnostics screen/tab — consistent with how a failed stats sample
today doesn't tear down the System Monitor.

## Testing

No automated test suite exists in this codebase today (manual testing only, per
`ARCHITECTURE.md`). This change follows the same approach: manual verification per
`ARCHITECTURE.md`'s existing checklist, extended with:

- [ ] Diagnostics screen (TUI) / tab (GUI) lists expected findings for at least one
      manufactured case per rule (e.g. temporarily start `tuned` to trigger
      conflicting-daemons; select Performance then manually set governor to
      `powersave` via `cpupower` to trigger profile-drift)
- [ ] Applying a suggested fix from Diagnostics actually resolves the finding on next
      refresh
- [ ] All existing profile/service/process/monitor flows behave identically to before
      the refactor (regression check on the moved-not-rewritten Monitoring/Tuning code)
- [ ] `npm run start:tui` and `npm run start:gui` both launch without errors after the
      module split

## File layout after this change

```
branches/shared/
├── monitoring/
│   └── monitor-service.js
├── tuning/
│   ├── tuning-service.js
│   ├── tunable-settings.js
│   └── core-profiles.js
├── diagnosis/
│   ├── diagnosis-service.js
│   ├── finding.js
│   └── rules/
│       ├── conflicting-daemons.js
│       ├── profile-drift.js
│       ├── thermal.js
│       ├── swap-pressure.js
│       └── battery-mismatch.js
├── format.js                  (unchanged)
├── monitor-config.js          (unchanged — TUI/GUI monitor field config, not this Monitoring layer)
├── monitor-styles.js          (unchanged)
└── process-views.js           (unchanged)
```

`system-controller.js` is deleted once both frontends are migrated off it.
