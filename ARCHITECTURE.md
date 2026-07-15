# Performance Mode Manager - Architecture & Technical Details

> **Rewritten 2026-07-15.** This file previously described the legacy `src/`
> single-GUI prototype (v1.0), which is now dead code — nothing in `package.json`
> references it. This version documents the actual current app under `branches/`.
> See [AGENTS.md](AGENTS.md) for the full "what's already implemented" checklist
> aimed at AI coding agents working on this repo.

## Project Structure

```
branched-performance-mode-manager/
├── branches/
│   ├── shared/            # Backend, consumed by both GUI and TUI
│   │   ├── monitoring/monitor-service.js
│   │   ├── tuning/{tuning-service,core-profiles,tunable-settings,process-policy}.js
│   │   ├── diagnosis/{diagnosis-service,finding}.js + rules/*.js
│   │   ├── apply-fix.js
│   │   ├── safe-path.js, safe-json.js, safe-iter.js, ipc-validate.js
│   │   ├── error-recovery.js
│   │   ├── perf/            # LRU cache, memoize, topK, binary search, debounce/throttle, ...
│   │   └── process-views.js, format.js, monitor-config.js, monitor-styles.js
│   ├── gui/                # Electron frontend
│   │   ├── main.js, preload.cjs
│   │   ├── gui-renderer.js, gui-dom.js, gui-monitor.js, gui-processes.js, gui-diagnostics.js
│   │   ├── a11y.js, i18n.js, locales/{en,ar}.json, notifications.js, app-state.js, storage.js
│   │   └── enhanced-index.html, gui-themes.css, gui-monitor.css, appearance.js
│   └── tui/                # Terminal frontend
│       ├── tui-app.js, themes.js
│       └── monitor-{fields,input,layouts,render,mouse}.js
├── src/                    # LEGACY v1 prototype — dead code, not part of the shipped app
├── tests/                  # node --test suite (npm test)
├── bin/performance-mode-manager   # thin launcher: npm --prefix <repo> start
├── .eslintrc.cjs           # npm run lint
└── package.json            # main: branches/gui/main.js
```

`package.json` scripts point at `branches/gui/main.js` (`npm start` / `start:gui`) and
`branches/tui/tui-app.js` (`start:tui`). `src/` is not referenced by any script — it
predates the branched GUI/TUI split and is kept around only pending a deletion decision
(see AGENTS.md §1/§4).

## Technology Stack

| Component | Technology | Purpose |
|-----------|-----------|---------|
| **Framework** | Electron | GUI desktop shell |
| **GUI Frontend** | Vanilla JS + CSS (25 themes) | UI and interactions |
| **TUI Frontend** | Node.js + ANSI escapes | Terminal UI, shares the same backend |
| **Backend** | Node.js, `branches/shared/` | System monitoring, tuning, diagnosis |
| **IPC** | Electron IPC, `contextBridge` | Frontend-backend communication (GUI only; TUI calls the backend directly, no IPC) |
| **System** | systemctl, ps, sysfs/procfs, pkexec | Service/process management, privileged writes |
| **Security** | Context isolation, sandboxed renderer, IPC channel allowlist, path/JSON/process input validation | See "Security Model" below |
| **Tests** | Node's built-in `node --test` | `tests/*.test.js`, 60 tests |

## Backend: three-layer split

The backend used to be a single `system-controller.js` god-class (deleted 2026-07-14).
It's now split by responsibility, and each layer is a `default export` singleton:

### 1. Monitoring (`branches/shared/monitoring/monitor-service.js`)
Read-only system stats: CPU/RAM/GPU/power/temperature/disk/process sampling. Never
mutates system state.

### 2. Tuning (`branches/shared/tuning/`)
- `tuning-service.js` — the only layer that mutates the system: start/stop services,
  kill processes, apply profiles, set CPU governor/swappiness/etc. Privileged shell
  commands go through `execFile` with array args (never string-interpolated
  `exec`/`sh -c`), gated by a fixed command allowlist, rate limiting, and
  same-uid enforcement on `killProcess`.
- `core-profiles.js` — profile/service metadata (Balanced, Power Saver, Performance,
  Extreme Power Saver, Extreme Performance, Custom).
- `tunable-settings.js` — `TUNABLE_SETTINGS` registry; each setting has a `validate()`
  enforced inside `TuningService.applyProfile` before anything is written (e.g.
  `setSwappiness(999)` is rejected before it reaches `sysctl`).
- `process-policy.js` — protected-process / killable-process allow-deny lists, with
  shell-metacharacter rejection on process names before they're used anywhere.

### 3. Diagnosis (`branches/shared/diagnosis/`)
`diagnosis-service.js` exposes `getFindings()` only — **strictly read-only**, no
`applyFix` method exists here. One rule file per check lives under `rules/` (thermal,
swap pressure, profile drift, conflicting daemons, battery mismatch). A `Finding`'s
`suggestedFix` is plain data (`{label, type, params}`), never a closure — closures can't
survive Electron's structured-clone IPC serialization (see "Electron IPC gotcha" below),
and this also keeps Diagnosis from importing Tuning directly.

### The Diagnosis → Tuning bridge (`branches/shared/apply-fix.js`)
The one place that resolves a `suggestedFix` descriptor into an actual `TuningService`
call (`applyDiagnosisFix(findingId)`). It deliberately sits outside both `diagnosis/` and
`tuning/`: it's the only module allowed to import both, because "UI picked a fix, now
call Tuning" is exactly the coordination Diagnosis itself must never do.

## Input-safety layer

Added 2026-07-15, reviewed by a security-reviewer agent (no CRITICAL/HIGH findings in
the shipped code path):

- **`safe-path.js`** — restricts filesystem access to fixed `/proc/`, `/sys/`,
  `/etc/os-release` (read) and a narrower `/proc/sys/`, `/sys/devices/...`, `/sys/block/`,
  `/sys/class/` (write) allowlist. Rejects `..`, null bytes, backslashes, percent-encoding,
  control characters, and `/proc` magic-link escape hatches (`root`, `cwd`, `fd`,
  `map_files`, `ns`, `exe`, `attr`, `mem`).
- **`safe-json.js`, `safe-iter.js`** — safe JSON parsing with fallback, safe iteration
  over untrusted/malformed data.
- **`ipc-validate.js`** — validates renderer-supplied IPC arguments (service names, PIDs,
  profile keys, finding ids, custom profile shapes) before they reach any privileged call.
- **`preload.cjs`** — `contextBridge`-exposed API restricted to an explicit
  `ALLOWED_CHANNELS` allowlist with an arity cap; `contextIsolation`/`sandbox` on,
  `nodeIntegration` off.

## Data Flow (GUI)

```
Renderer (gui-renderer.js, gui-dom.js, ...)
       ↓ window.api.<method>()
preload.cjs (contextBridge, channel allowlist, arity cap)
       ↓ ipcRenderer.invoke
main.js ipcMain.handle(...)
       ↓
branches/shared/{monitoring,tuning,diagnosis,apply-fix}.js
       ↓
System commands (systemctl, ps, sysfs reads/writes via safe-path.js)
```

TUI (`branches/tui/tui-app.js`) calls `branches/shared/` directly — no IPC layer, since
it runs in a single Node process.

## Electron IPC gotcha

`ipcMain.handle` return values are structured-cloned to the renderer, which cannot carry
functions. This is what originally broke the GUI's Diagnostics tab when
`Finding.suggestedFix.action` was still a closure. Fixed at the source: closures never
enter a `Finding` at all now (see "Diagnosis" above). Worth remembering for any future IPC
channel that might return an object containing a callback — Electron won't tell you why
serialization failed in an obvious way.

## GUI-only feature modules

- **`a11y.js`** — accessibility helpers; every GUI/TUI theme is WCAG-AA-contrast-checked
  in `tests/accessibility.test.js`; `:focus-visible` states defined in `gui-themes.css`.
- **`i18n.js` + `locales/{en,ar}.json`** — translation catalogue with RTL fallback.
- **`notifications.js`** — grouped, bounded-queue, DND-aware notification center (not a
  simple toast system).
- **`app-state.js` + `storage.js`** — batched state updates with selector subscriptions,
  allow-listed persistence to disk.
- **`error-recovery.js`** (shared, used by GUI) — retry with bounded exponential backoff,
  timeout, per-key serialization of concurrent retries, metrics.

## Performance utilities (`branches/shared/perf/`)

LRU cache (with TTL and single-flight `getOrSet`), `memoize`, `topK` (partial sort for
large lists), binary search / `lowerBound`, `debounce`/`throttle`, compiled-regex cache,
string interning, and a small cache-registry/invalidation bus.

## Testing

`npm test` runs `node --test tests/*.test.js` — 60 tests as of this writing, covering
accessibility/contrast, i18n, app-state, error-recovery, format helpers, IPC validation,
TUI input/mouse handling, monitoring sampling, notifications, perf utilities, process
views, safe-path, and tuning-service (including profile validation and process-policy
enforcement). `npm run lint` runs ESLint (`.eslintrc.cjs`) over `branches/**` and
`tests/**`.

## Known, deliberately-not-fixed quirks

See [AGENTS.md](AGENTS.md) §4 for the current list (process-name case-sensitivity bug in
`isProtectedProcess`, a TUI `ask()` edge case under piped stdin, the legacy `src/`
deletion decision, and a CSP mismatch around font loading). They're tracked there instead
of here so there's one place to check, not two.

## Roadmap

### Planned
- Save custom profiles to disk permanently (currently session-only)
- Process auto-restart on crash
- Scheduled/temperature-based profile switching
- System tray integration

### Future
- ML-based profile suggestions
- Integration with KDE/GNOME power management
- Cloud profile sync
