# Part 2 — Theming Completion + QOL State: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship the ten Part 2 features from `docs/superpowers/specs/2026-07-16-command-discoverability-design.md`: KDE colour-scheme sync, terminal background detection, user theme files, a hardcoded-colour lint guard, distro accent auto-select, a persisted undo/redo stack, global search, config import/export, desktop notifications, and a consistent risk-labelled modal.

**Prerequisite:** Part 1 is merged (`branches/shared/ui/` exists: `action-registry.js`, `fuzzy.js`, `keybindings.js`, `clipboard.js`). Task 7 (global search) depends directly on `fuzzy.js` and the registry.

**Architecture:** New shared modules under `branches/shared/ui/` and `branches/shared/tuning/`, consumed by both frontends. Theme *sources* (KDE, user files, distro) all normalise to the semantic token shape the app already uses — `SEMANTIC_KEYS` in `branches/tui/themes.js` and the `--primary`/`--bg-primary`/… custom properties in `branches/gui/gui-themes.css`. Nothing in this plan invents a new token vocabulary.

**Tech Stack:** Vanilla JS (ES modules), `node:test`, CSS custom properties, Electron main/renderer split, no bundler.

## Global Constraints

- **Do not add runtime dependencies.** The repo ships exactly one (`ps-tree`). Config import/export uses JSON, not YAML, for this reason (recorded in the spec).
- **The renderer is sandboxed** (`contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`). It has no `fs`, no `Buffer`, no `process`. Anything touching the filesystem or D-Bus runs in the main process and crosses via IPC. `tests/gui-import-graph.test.js` enforces this — it will fail on a Node built-in reaching the renderer's import graph.
- **All IPC additions must go through `branches/shared/ipc-validate.js`** and gain a validator in `branches/shared/ipc-validators/`, matching the existing channel allowlist pattern.
- Every visual change must hold across all 32 `THEME_META` entries (`branches/gui/appearance.js`) and all three `data-effects` states.
- Preserve `screenReaderMode` behaviour in the TUI: it disables live redraw and forces detailed density. Any new animated or redrawing surface must be skipped in that mode.
- The suite must stay green (403 tests as of Part 1). Tests first.

---

### Task 1: Parse KDE `kdeglobals` into semantic tokens

**Files:**
- Create: `branches/shared/ui/kde-colors.js`
- Create: `tests/kde-colors.test.js`

**Interfaces:**
- Produces: `parseKdeGlobals(text) -> { dark: boolean, tokens: {…} } | null`, consumed by Tasks 2 and 5.

- [ ] **Step 1: Write the tests first.** Cover: a real Breeze Dark `kdeglobals` body; a Breeze Light one; a custom accent (`AccentColor` under `[General]`); a file missing `[Colors:View]` entirely; a file with comments and blank lines; CRLF line endings; a garbage/binary body; an empty string. Assert `null` (not a throw) for unparseable input — a broken desktop config must never stop the app.
- [ ] **Step 2: Implement the INI parser.** Map `ForegroundNormal` → `text`, `BackgroundNormal` → `bg-primary`, `BackgroundAlternate` → `bg-secondary`, `DecorationFocus`/`AccentColor` → `primary`. KDE stores colours as `r,g,b` decimal triples, not hex — convert. Derive `dark` by luminance of `BackgroundNormal` rather than trusting a scheme name, because a user-customised scheme keeps the stock name.
- [ ] **Step 3: Verify.** `node --test tests/kde-colors.test.js`, then `npx eslint branches/shared/ui/kde-colors.js`.

---

### Task 2: Follow the KDE colour scheme live

**Files:**
- Modify: `branches/gui/main.js` (read `~/.config/kdeglobals`, watch it, push over IPC)
- Create: `branches/gui/ipc/theme.js`
- Create: `branches/shared/ipc-validators/theme.js`
- Modify: `branches/gui/preload.cjs` (allowlist the new channel)
- Modify: `branches/gui/appearance.js` (apply a `kde-sync` theme)
- Modify: `tests/ipc-wiring.test.js`

**Interfaces:**
- Consumes: `parseKdeGlobals` (Task 1).
- Produces: a `kde-sync` theme key, consumed by Task 3's picker preview.

- [ ] **Step 1: Test the wiring.** Extend `tests/ipc-wiring.test.js` to assert the new channel is allowlisted in `preload.cjs`, has a validator, and is registered in main. Follow the existing channel's test shape exactly.
- [ ] **Step 2: Read and watch in main.** Use `fs.watch` on `~/.config/kdeglobals` with a debounce — KDE rewrites the file several times per change, and an undebounced watcher will restyle the window mid-write. Guard the path with `branches/shared/safe-path.js`.
- [ ] **Step 3: Apply in the renderer.** Set the parsed tokens as inline custom properties on `<body>` under `data-theme="kde-sync"`. Add the theme to `THEME_META` with `group: 'dark'`.
- [ ] **Step 4: Verify.** Launch with `npm run start:gui`, switch Breeze Dark → Breeze Light in System Settings, and confirm the app follows **without a restart**. Then change the accent colour and confirm it propagates.

---

### Task 3: Detect the terminal background (OSC 11) for the TUI

**Files:**
- Create: `branches/tui/detect-background.js`
- Create: `tests/detect-background.test.js`
- Modify: `branches/tui/tui-app.js` (call during `loadConfig`)

- [ ] **Step 1: Test the response parser first.** OSC 11 replies as `\x1b]11;rgb:RRRR/GGGG/BBBB\x1b\\` — note **16-bit** channels, so `rgb:0000/0000/0000` is black and naive 8-bit parsing is wrong by a factor of 257. Cover: 16-bit form, 8-bit `rgb:00/00/00`, a `#rrggbb` form, BEL terminator instead of ST, and garbage.
- [ ] **Step 2: Implement the query with a timeout.** Write the query, wait for a reply with a **short timeout (~100ms)**, and default to dark on timeout with a logged notice — this is required by the spec. Many terminals never answer, and SSH sessions answer slowly; blocking startup on it is unacceptable. Skip entirely when `!process.stdin.isTTY`.
- [ ] **Step 3: Verify.** Run `npm run start:tui` in a dark terminal and a light one, and confirm the default theme follows. Pipe stdin (`echo q | npm run start:tui`) and confirm it does not hang.

---

### Task 4: User theme files

**Files:**
- Create: `branches/shared/ui/theme-loader.js`
- Create: `tests/theme-loader.test.js`
- Modify: `branches/tui/tui-app.js`, `branches/gui/main.js`

- [ ] **Step 1: Tests first.** A valid theme file; one missing required keys; one with a malformed hex; one with a prototype-pollution attempt (`__proto__`, `constructor`); a non-object; a 10MB file. Every failure warns and is skipped — one bad theme file must not hide the other themes or stop startup.
- [ ] **Step 2: Implement.** Load `~/.config/performance-mode-manager/themes/*.json`, validate against `SEMANTIC_KEYS`, and merge into the roster. Reject any key not in `SEMANTIC_KEYS` rather than passing it through. Cap file size and count.
- [ ] **Step 3: Verify.** Drop a custom theme file in, launch both frontends, and select it.

---

### Task 5: Distro accent auto-select

**Files:**
- Modify: `branches/shared/ui/theme-loader.js`
- Modify: `tests/theme-loader.test.js`

- [ ] **Step 1: Test first.** `ID=fedora` → `#51A2DA`; `ID=debian` → `#A81D33`; `ID_LIKE=debian` → Debian accent; an unknown ID → no accent override; a missing `/etc/os-release` → no override, no throw. Note `branches/shared/monitoring/monitor-service.js` already reads `/etc/os-release` — reuse that parse rather than writing a second one.
- [ ] **Step 2: Implement.** Apply only on first run; never override a theme the user has explicitly chosen. A branded default the user cannot escape is worse than no branding.
- [ ] **Step 3: Verify.** Launch on this Fedora box, confirm the Fedora accent, then switch theme and confirm the choice sticks across a restart.

---

### Task 6: Persisted undo/redo stack

**Files:**
- Create: `branches/shared/tuning/undo-service.js`
- Create: `tests/undo-service.test.js`
- Modify: `branches/shared/tuning/tuning-service.js`

**Interfaces:**
- Consumes: the existing `branches/shared/tuning/config-snapshot-service.js`, which **already does timestamped snapshots + rollback**. Do not build a second snapshot mechanism — wrap this one.

- [ ] **Step 1: Tests first.** Push/undo/redo ordering; redo cleared by a new action after undo; stack depth cap; an undo whose target file changed underneath (must refuse, not clobber); persistence across restart; a corrupt store (warn, start empty).
- [ ] **Step 2: Implement.** Record each change as a descriptor (`{ actionId, before, after, timestamp }`) — plain data, mirroring the `finding.js`/`apply-fix.js` boundary. Undo must run through the existing privileged-write path (`branches/shared/tuning/privileged-file-write.js`), not a new one.
- [ ] **Step 3: Wire keys.** Add `edit.undo`/`edit.redo` to the action registry (`u` in the TUI, `Ctrl+Z`/`Ctrl+Shift+Z` in the GUI). Part 1's "every registered action has a handler" test will fail until both frontends implement them — that is the guard working.
- [ ] **Step 4: Verify.** Apply a sysctl change, undo it, and confirm the live value reverted (`sysctl <key>`), not just the UI.

---

### Task 7: Global search

**Files:**
- Create: `branches/shared/ui/search-index.js`
- Create: `tests/search-index.test.js`
- Modify: `branches/gui/gui-command-palette.js`, `branches/tui/command-palette.js`

**Interfaces:**
- Consumes: `fuzzyFilter` from `branches/shared/ui/fuzzy.js` and `allActions()` from the registry (both Part 1).

- [ ] **Step 1: Tests first.** Results grouped by category; an empty query; no matches; a category with no data; ranking across categories; a 10k-row process list stays under a sane time budget.
- [ ] **Step 2: Implement.** Union actions with live data (processes, services, kernel params, journal entries, firmware devices). Build the index lazily and cache it — `branches/shared/perf/lru-cache.js` already exists for this. The spec's example ("i2c" shows kernel messages + parameter status + known issues) is the acceptance case.
- [ ] **Step 3: Verify.** Search `i2c` in both frontends; confirm grouped, navigable results.

---

### Task 8: Config import/export

**Files:**
- Create: `branches/shared/tuning/config-portability-service.js`
- Create: `tests/config-portability.test.js`

- [ ] **Step 1: Tests first.** Round-trip export→import; an import from a different CPU vendor (must warn, per the spec's AMD-profile-onto-Intel example); a missing hardware profile; a truncated file; a file with unknown keys (ignore + warn); an import attempting a path escape.
- [ ] **Step 2: Implement.** JSON, not YAML (no new dependency). Include the hardware profile so imports can warn on incompatibility rather than silently applying meaningless GPU limits.
- [ ] **Step 3: Verify.** Export from this machine, hand-edit the hardware profile to an Intel CPU, re-import, and confirm the warning names the specific incompatible settings.

---

### Task 9: Desktop notifications

**Files:**
- Modify: `branches/gui/main.js`
- Create: `branches/shared/monitoring/notify-service.js`
- Create: `tests/notify-service.test.js`

- [ ] **Step 1: Tests first.** Test the *routing decision* (GUI → desktop notification; headless/SSH → journald), not the D-Bus call itself. Cover: no display available; notification daemon absent; a message with markup that must be escaped.
- [ ] **Step 2: Implement.** Use Electron's `Notification` API rather than raw D-Bus — it is already a dependency and handles the `org.freedesktop.Notifications` detail. Fall back to journald for TUI/SSH per the spec. `branches/gui/notifications.js` already exists for in-app notifications; this is the desktop-level complement, so do not duplicate its queueing/DND logic — reuse it.
- [ ] **Step 3: Verify.** Trigger a thermal event; confirm the KDE notification appears with a working "View Details" action.

---

### Task 10: Consistent risk-labelled modal

**Files:**
- Modify: `branches/gui/gui-sensitive-action.js`, `branches/tui/sensitive-action-flow.js`
- Create: `tests/risk-modal.test.js`

**Interfaces:**
- Consumes: `PROFILES_REQUIRING_CONFIRMATION` (`branches/shared/tuning/core-profiles.js`), which already carries `title`/`summary`/`actions`/`risks`.

- [ ] **Step 1: Tests first.** Every entry in `PROFILES_REQUIRING_CONFIRMATION` must map to exactly one risk level; the level must drive a semantic token (`--success`/`--warning`/`--danger`); the text label (`[LOW RISK]`) must be present independent of colour, so the meaning survives on the monochrome and no-color themes and for colourblind users.
- [ ] **Step 2: Implement.** Both frontends: title, ≤5-line body, risk indicator, change summary, confirm/cancel. The TUI already has a confirmation shape in `confirmProfileApply` — extend it rather than replacing it.
- [ ] **Step 3: Verify.** Trigger `extreme-performance` in both frontends and confirm identical wording and risk level.

---

## Completion

- [ ] Full suite green (`npm test`), lint clean (`npm run lint`).
- [ ] Both apps launched and each feature driven by hand.
- [ ] `AGENTS.md` updated — the repo's stated convention is that finished notable work is recorded there so the next agent does not redo it.
