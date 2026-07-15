# AGENTS.md — read this before touching this repo

This project is actively developed by multiple AI coding tools (Claude Code, Mistral
"vibe", Antigravity, Grok, Codex, and possibly others) across different sessions, often
without shared memory of each other's work. **This file is the single source of truth for
"what's already done" — check it and the actual source before re-implementing anything.**
If you finish notable work, update this file so the next agent doesn't redo it.

Last updated: 2026-07-15, at working-repo commit `644ec5e` (release snapshot `0.10.5`).

## 1. What's live vs. dead code

- **`package.json`'s real entry points:** `branches/gui/main.js` (GUI, `npm start` /
  `npm run start:gui`) and `branches/tui/tui-app.js` (TUI, `npm run start:tui`).
- **`src/` is legacy v1 and is not part of the shipped app.** Nothing in `package.json`
  references it. It still contains an older, weaker IPC implementation
  (`src/ipc-handler.js` builds shell commands via string interpolation instead of
  `execFile`/allowlists). A security review on 2026-07-15 confirmed it's unreachable and
  therefore not a live vulnerability, but **do not "fix" security issues in `src/`** —
  that work is superseded by `branches/shared/`. The only valid fix for `src/` is
  deleting it outright, which is an open, deliberately-deferred decision (ask the user
  before doing it).
- **Top-level docs `README.md`, `QUICKSTART.md`, `USAGE_GUIDE.md`, `PROJECT_SUMMARY.md`,
  `INDEX.md`** describe that legacy v1 `src/` app, not the current one. They carry
  deprecation banners pointing here. Don't treat their architecture claims as current.

## 2. Current architecture

```
branches/
├── shared/                          # Backend, used by both GUI and TUI
│   ├── monitoring/monitor-service.js   # Read-only system stats (CPU/RAM/GPU/power/...)
│   ├── tuning/
│   │   ├── tuning-service.js            # Mutating actions: kill process, apply profile,
│   │   │                                # sysctl-style tuning. Privileged-command allowlist,
│   │   │                                # rate limiting, same-uid enforcement on killProcess.
│   │   ├── core-profiles.js             # Profile/service metadata (Balanced/Performance/...)
│   │   ├── tunable-settings.js          # TUNABLE_SETTINGS registry + per-setting validate()
│   │   └── process-policy.js            # Protected/killable process allow-deny lists
│   ├── diagnosis/
│   │   ├── diagnosis-service.js         # getFindings() ONLY — strictly read-only, no applyFix
│   │   ├── finding.js                   # Finding shape (suggestedFix is plain data, not a closure)
│   │   └── rules/*.js                   # One rule file per check (thermal, swap-pressure, ...)
│   ├── apply-fix.js                  # The ONE place that turns a Finding.suggestedFix
│   │                                  # descriptor into a real tuning call. Diagnosis must
│   │                                  # never import Tuning directly — this is the boundary.
│   ├── safe-path.js                  # Path traversal/symlink guards for proc/sys reads+writes
│   ├── safe-json.js / safe-iter.js   # Safe JSON parsing / iteration helpers
│   ├── ipc-validate.js               # IPC-boundary input validation (allowlists, arity, shape)
│   ├── error-recovery.js             # Retry/backoff/timeout wrapper for transient failures
│   ├── perf/                         # LRU cache, memoize, topK, binary search, debounce/
│   │                                  # throttle, string interning, cache registry
│   ├── process-views.js, format.js, monitor-config.js, monitor-styles.js
│
├── gui/                              # Electron frontend
│   ├── main.js, preload.cjs             # Main process + contextBridge (contextIsolation,
│   │                                    # sandbox, nodeIntegration:false, IPC channel allowlist)
│   ├── gui-renderer.js, gui-dom.js, gui-monitor.js, gui-processes.js, gui-diagnostics.js,
│   │   appearance.js, enhanced-index.html, gui-themes.css (25 themes), gui-monitor.css
│   ├── a11y.js                          # Accessibility helpers (WCAG AA contrast, focus states)
│   ├── i18n.js + locales/{en,ar}.json   # i18n with RTL fallback
│   ├── notifications.js                 # Grouped/queued/DND-aware notification center
│   ├── app-state.js                     # Batched, selector-subscribed state with allow-listed
│   │                                    # persistence
│   └── storage.js                       # Persistence layer backing app-state.js
│
└── tui/                              # Terminal frontend
    ├── tui-app.js, themes.js, monitor-fields.js, monitor-input.js, monitor-layouts.js,
    │   monitor-render.js, monitor-mouse.js
```

`bin/performance-mode-manager` is a thin launcher script (`npm --prefix <repo> start`).
`.eslintrc.cjs` configures ESLint (`npm run lint`); `tests/` holds the `node --test` suite
(`npm test`, 60 tests as of this writing).

## 3. Already implemented — do not re-implement

These were added in a single batch (working-repo commit `644ec5e`, reviewed by a
security-reviewer agent with no CRITICAL/HIGH findings before commit). If you're about to
add one of these from scratch, **stop and read the existing file first**:

- ✅ Accessibility: `branches/gui/a11y.js`, `:focus-visible` states, WCAG AA contrast
  coverage for every GUI/TUI theme (`tests/accessibility.test.js`).
- ✅ i18n: `branches/gui/i18n.js` + `locales/en.json` + `locales/ar.json`, RTL fallback.
- ✅ Notifications: `branches/gui/notifications.js` — grouping, bounded queue, DND, capped
  history (not the old plain "toast" system described in `BRANCHED_FEATURES.md`).
- ✅ Persistent GUI state: `branches/gui/app-state.js` (batched updates, selector
  subscriptions) + `branches/gui/storage.js`.
- ✅ Error recovery: `branches/shared/error-recovery.js` — retry, exponential backoff with
  bound, timeout, per-key serialization, metrics.
- ✅ Input-safety hardening:
  - `branches/shared/safe-path.js` — proc/sys path allowlists, traversal/symlink/null-byte
    guards, separate (narrower) write-root allowlist.
  - `branches/shared/safe-json.js`, `branches/shared/safe-iter.js`
  - `branches/shared/ipc-validate.js` — IPC-boundary shape/allowlist validation
  - `branches/shared/tuning/process-policy.js` — process allow/deny lists, shell-metachar
    rejection
- ✅ Perf utilities: `branches/shared/perf/` (LRU cache, memoize, topK, binary search,
  debounce/throttle, string interning, cache registry).
- ✅ Full test suite: `tests/*.test.js` (60 tests, `npm test`), `.eslintrc.cjs` (`npm run
  lint`).
- ✅ Three-layer backend split (monitoring/tuning/diagnosis) and `apply-fix.js` bridge —
  completed 2026-07-14, predates the above but still commonly rediscovered as "missing"
  by agents reading the legacy docs. `system-controller.js` (the old god-class) **no
  longer exists** — if a doc still references it, that doc is stale (see §5).

## 4. Known, tracked, deliberately-not-fixed issues

Don't re-flag these as new discoveries — they're known, low-severity, and left alone on
purpose:

- `TuningService.isProtectedProcess()` lowercases process names before matching
  `PROTECTED_PROCESS_PATTERNS`, so the mixed-case patterns `NetworkManager`, `Xorg`,
  `Xwayland` never actually match. Harmless today because `KILLABLE_PROCESS_PATTERNS`
  (the actual allowlist gate) doesn't include those names either.
- `PerformanceModeTUI.ask()` throws `ERR_USE_AFTER_CLOSE` under piped multi-line stdin
  that closes before all lines are consumed. Doesn't affect real interactive terminals.
- Legacy `src/` (see §1) — MEDIUM-severity per the 2026-07-15 security review, deletion
  deferred pending user decision, not an oversight.
- CSP mismatch: `enhanced-index.html`'s `<meta>` CSP allows Google Fonts domains that
  `main.js`'s response-header CSP blocks — the stricter header wins, so fonts are
  effectively blocked. Likely an unintended functional bug, not a vulnerability; low
  priority.
- `npm audit` flags advisories in `node-tar` via the `electron-builder` devDependency —
  build-time only, not shipped in the runtime app.

## 5. Doc map — what's current vs. deprecated

| Doc | Status |
|---|---|
| `AGENTS.md` (this file) | **Current** — check first |
| `ARCHITECTURE.md` | **Current** — rewritten 2026-07-15 to match `branches/` |
| `BRANCHED_FEATURES.md` | Current-ish, has a "Recently Added" addendum at the bottom for anything not yet folded into the main tables |
| `BRANCHED_VERSION_README.md`, `SUPERUSER_MODE.md` | Mostly current; still describe the pre-2026-07-14 single `system-controller.js` class in places — the file-location pointers were corrected, but treat AGENTS.md/ARCHITECTURE.md as authoritative over these for architecture |
| `START_HERE.md`, `BRANCHED_QUICKSTART.md` | Current — generic run/troubleshoot instructions, no stale architecture claims |
| `README.md`, `QUICKSTART.md`, `USAGE_GUIDE.md`, `PROJECT_SUMMARY.md`, `INDEX.md` | **Deprecated** — describe the legacy v1 `src/` prototype, carry a banner pointing here |
| `docs/superpowers/specs/*.md`, `docs/superpowers/plans/*.md` | Historical design specs/plans, dated — useful for "why," not "current state" |

## 6. Versioning

Development happens here, in `branched-performance-mode-manager/`. Separately,
`git/Product:Performance.manager.app:X.Y.Z/` (one level up) holds frozen,
independent-git-repo release snapshots taken via `git archive HEAD` — those are not
where you develop, and this file does not need to be duplicated into them.

## 7. Before you start work

1. Run `git log --oneline -20` in this directory to see what's changed recently.
2. Re-read §3 and §4 above so you don't redo finished work or re-report known issues.
3. Run `npm test` and `npm run lint` — both should be clean; if they aren't, that's a
   real regression, not stale docs.
4. When you finish something non-trivial, add it to §3 (or remove it from §4 if you
   actually fixed a tracked issue) so the next agent sees it.
