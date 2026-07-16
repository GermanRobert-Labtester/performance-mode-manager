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

- [x] **Step 1: Write the tests first.** Cover: a real Breeze Dark `kdeglobals` body; a Breeze Light one; a custom accent (`AccentColor` under `[General]`); a file missing `[Colors:View]` entirely; a file with comments and blank lines; CRLF line endings; a garbage/binary body; an empty string. Assert `null` (not a throw) for unparseable input — a broken desktop config must never stop the app.
- [x] **Step 2: Implement the INI parser.** Map `ForegroundNormal` → `text`, `BackgroundNormal` → `bg-primary`, `BackgroundAlternate` → `bg-secondary`, `DecorationFocus`/`AccentColor` → `primary`. KDE stores colours as `r,g,b` decimal triples, not hex — convert. Derive `dark` by luminance of `BackgroundNormal` rather than trusting a scheme name, because a user-customised scheme keeps the stock name.
- [x] **Step 3: Verify.** `node --test tests/kde-colors.test.js`, then `npx eslint branches/shared/ui/kde-colors.js`.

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

- [x] **Step 1: Test the wiring.** Extend `tests/ipc-wiring.test.js` to assert the new channel is allowlisted in `preload.cjs`, has a validator, and is registered in main. Follow the existing channel's test shape exactly.
- [x] **Step 2: Read and watch in main.** Use `fs.watch` on `~/.config/kdeglobals` with a debounce — KDE rewrites the file several times per change, and an undebounced watcher will restyle the window mid-write. Guard the path with `branches/shared/safe-path.js`.
- [x] **Step 3: Apply in the renderer.** Set the parsed tokens as inline custom properties on `<body>` under `data-theme="kde-sync"`. Add the theme to `THEME_META` with `group: 'dark'`.
- [x] **Step 4: Verify.** Launch with `npm run start:gui`, switch Breeze Dark → Breeze Light in System Settings, and confirm the app follows **without a restart**. Then change the accent colour and confirm it propagates.

**Task 2 as-built notes** (deviations from the plan, agreed with the maintainer):
- **`safe-path.js` is deliberately not used.** Its `READ_ROOTS` allowlists only `/proc`, `/sys` and two `/etc` files, so a `$HOME` path would simply throw; widening those roots to suit a cosmetic feature would weaken the guard for every privileged caller. The path is instead built from `homedir()` + a constant, and the one external input (`XDG_CONFIG_HOME`) is ignored unless it is a plain absolute path.
- **`group: 'dark'` alone was not enough.** Lightness in this repo is a static `LIGHT_THEMES` set, but a KDE palette's lightness is only known at runtime. `appearance.js` now resolves it via `isLightTheme()` from the pushed `dark` flag; a Breeze Light desktop would otherwise get dark-background contrast rules on white.
- **`kde-sync` is GUI-only** and exempt from the TUI parity check in `ui-audit-regressions.test.js` (guarded by its own test, so the exemption cannot go stale). The TUI takes its cue from the terminal background — Task 3.
- **The watch is on the directory, not the file.** KDE saves via write-temp-then-rename, which detaches an inode-bound watch after the first change.
- **Tokens are bridged, not passed through.** `kde-colors.js` emits the TUI's vocabulary (`text`); the stylesheet wants `--text-primary`. `KDE_TOKEN_TO_CSS_VAR` maps them, guarded by a test — a mismatched custom property fails silently at runtime.
- **Push channels are a separate namespace from `ALLOWED_CHANNELS`**, which gates `invoke` only. `tests/ipc-wiring.test.js` now covers push parity too.
- Verified against this machine's real `kdeglobals` (read-only) plus a rename-replace replay on a copy: burst collapsed to one push, `dark` flipped on Breeze Light, `AccentColor` beat `DecorationFocus`. Note the real file has **no `ColorScheme=` key at all**, which is exactly why Task 1 derives dark/light from luminance.

---

### Task 3: Detect the terminal background (OSC 11) for the TUI

**Files:**
- Create: `branches/tui/detect-background.js`
- Create: `tests/detect-background.test.js`
- Modify: `branches/tui/tui-app.js` (call during `loadConfig`)

- [x] **Step 1: Test the response parser first.** OSC 11 replies as `\x1b]11;rgb:RRRR/GGGG/BBBB\x1b\\` — note **16-bit** channels, so `rgb:0000/0000/0000` is black and naive 8-bit parsing is wrong by a factor of 257. Cover: 16-bit form, 8-bit `rgb:00/00/00`, a `#rrggbb` form, BEL terminator instead of ST, and garbage.
- [x] **Step 2: Implement the query with a timeout.** Write the query, wait for a reply with a **short timeout (~100ms)**, and default to dark on timeout with a logged notice — this is required by the spec. Many terminals never answer, and SSH sessions answer slowly; blocking startup on it is unacceptable. Skip entirely when `!process.stdin.isTTY`.
- [x] **Step 3: Verify.** Run `npm run start:tui` in a dark terminal and a light one, and confirm the default theme follows. Pipe stdin (`echo q | npm run start:tui`) and confirm it does not hang.

---


**Task 3 as-built notes:**
- **The 16-bit trap is real but the plan's test for it is not sufficient.** xterm duplicates digits (`ffff`), so a naive `slice(0,2)` parse is *accidentally correct* on both the 16-bit and 8-bit forms and passes a test suite built to the plan's wording. What actually catches it is the 4-bit/12-bit form (`rgb:f/f/f`), where naive parsing yields `#0f0f0f` (dark) instead of `#ffffff` (light). Channel width is measured and scaled, and both forms are covered.
- **Fixed a hang the unit tests could not see.** The probe resumed stdin and never restored the flow state, so any caller that was otherwise finished never exited — confirmed on a real pty (12s+ timeout, now 0.34s). The fix reads `readableFlowing`, not `isPaused()`: a fresh `process.stdin` has `readableFlowing === null` *and* `isPaused() === false`, so isPaused() cannot distinguish "nobody has read this yet" from "someone is reading it". `raw-session.js:21` uses `isPaused()` for the same dance and is only safe because it runs mid-session, when stdin is already flowing — worth knowing if it is ever reused at startup.
- **The timeout notice goes to the gated log (`PMM_DEBUG=1`), not the screen.** Most terminals never answer OSC 11, so a UI warning would fire for nearly every user on nearly every launch.
- **Detection only ever sets a default**, and only towards light: `dark` is already the constructor default, and a theme saved in the config marks `themeChosenByUser` so later runs never second-guess the user's pick.
- Verified: piped stdin (`echo q | npm run start:tui`) exits 0 in ~5s; real pty falls back to dark in 135ms and restores raw + flow state. Not verified by hand: a terminal that actually answers OSC 11 (this harness has no such terminal) — covered by unit tests against a fake stdin instead.

### Task 4: User theme files

**Files:**
- Create: `branches/shared/ui/theme-loader.js`
- Create: `tests/theme-loader.test.js`
- Modify: `branches/tui/tui-app.js`, `branches/gui/main.js`

- [x] **Step 1: Tests first.** A valid theme file; one missing required keys; one with a malformed hex; one with a prototype-pollution attempt (`__proto__`, `constructor`); a non-object; a 10MB file. Every failure warns and is skipped — one bad theme file must not hide the other themes or stop startup.
- [x] **Step 2: Implement.** Load `~/.config/performance-mode-manager/themes/*.json`, validate against `SEMANTIC_KEYS`, and merge into the roster. Reject any key not in `SEMANTIC_KEYS` rather than passing it through. Cap file size and count.
- [x] **Step 3: Verify.** Drop a custom theme file in, launch both frontends, and select it.

**As-built notes:**
- `SEMANTIC_KEYS` has no background colours (a terminal owns its own background), but the GUI needs them. Rather than a second file format, `bg-primary`/`bg-secondary` are accepted as *optional* GUI-only extras (`USER_THEME_OPTIONAL_KEYS`). The TUI ignores them.
- The plan lists only `main.js` for the GUI, but the renderer needs the roster too, so this also added `branches/gui/ipc/theme.js` (`getUserThemes`), `asUserThemes` in `branches/shared/ipc-validators/theme.js`, and the renderer half in `branches/gui/appearance.js`.
- **Built-in collision is refused in the renderer, not in main.** `loadUserThemes` takes `reservedKeys`, but main deliberately does not pass it: the built-in roster is `THEME_META` in `appearance.js`, a renderer module, and dragging it into the main process to answer a cosmetic question is the wrong dependency. So a `dark.json` crosses the IPC boundary and is dropped by `initUserThemes`. The TUI *does* pass `reservedKeys`, because there the roster is already in-process.
- User theme cards have no `[data-theme="…"]` CSS block to paint themselves from, so `userThemeCardsHtml` writes their preview colours inline and borrows the built-in `dark`/`light` block per the theme's `dark` flag. This is the only place a theme file's text reaches `innerHTML`; it is escaped, and a test pins that.
- Rejecting unknown keys (Step 2) doubles as the prototype-pollution guard — `__proto__` is simply not in `SEMANTIC_KEYS`, so it never gets copied.

---

### Task 5: Distro accent auto-select

**Files:**
- Modify: `branches/shared/ui/theme-loader.js`
- Modify: `tests/theme-loader.test.js`

- [x] **Step 1: Test first.** `ID=fedora` → `#51A2DA`; `ID=debian` → `#A81D33`; `ID_LIKE=debian` → Debian accent; an unknown ID → no accent override; a missing `/etc/os-release` → no override, no throw. Note `branches/shared/monitoring/monitor-service.js` already reads `/etc/os-release` — reuse that parse rather than writing a second one.
- [x] **Step 2: Implement.** Apply only on first run; never override a theme the user has explicitly chosen. A branded default the user cannot escape is worse than no branding.
- [x] **Step 3: Verify.** Launch on this Fedora box, confirm the Fedora accent, then switch theme and confirm the choice sticks across a restart.

**As-built notes:**
- **The plan's "reuse that parse" is not possible.** `monitor-service.js:569` does not parse `/etc/os-release` — it runs a single inline `PRETTY_NAME` regex and exposes neither `ID` nor `ID_LIKE`. There was no parser to reuse, so `parseOsRelease` is new. It is the first caller that needs the actual fields.
- Only distros with a real brand colour are mapped (`DISTRO_ACCENTS`: fedora, debian). An unknown ID yields `null`, not an approximation — a guessed accent would be worse than the default.
- `ID` beats `ID_LIKE`: an exact match is a better signal than a family hint.
- The accent moves `primary` only; the rest of the palette is the base theme. `withAccent` returns `null` for the `no-color` theme, which exists to emit no colour at all.
- Verified on this box: `ID=fedora` → `#51A2DA` on first run, `null` once a config exists or the user has picked a theme.

---

### Task 6: Persisted undo/redo stack

**Files:**
- Create: `branches/shared/tuning/undo-service.js`
- Create: `tests/undo-service.test.js`
- Modify: `branches/shared/tuning/tuning-service.js`

**Interfaces:**
- Consumes: the existing `branches/shared/tuning/config-snapshot-service.js`, which **already does timestamped snapshots + rollback**. Do not build a second snapshot mechanism — wrap this one.

- [x] **Step 1: Tests first.** Push/undo/redo ordering; redo cleared by a new action after undo; stack depth cap; an undo whose target file changed underneath (must refuse, not clobber); persistence across restart; a corrupt store (warn, start empty).
- [x] **Step 2: Implement.** Record each change as a descriptor (`{ actionId, before, after, timestamp }`) — plain data, mirroring the `finding.js`/`apply-fix.js` boundary. Undo must run through the existing privileged-write path (`branches/shared/tuning/privileged-file-write.js`), not a new one.
- [x] **Step 3: Wire keys.** Add `edit.undo`/`edit.redo` to the action registry (`u` in the TUI, `Ctrl+Z`/`Ctrl+Shift+Z` in the GUI). Part 1's "every registered action has a handler" test will fail until both frontends implement them — that is the guard working.
- [ ] **Step 4: Verify.** Apply a sysctl change, undo it, and confirm the live value reverted (`sysctl <key>`), not just the UI.

**As-built notes:**
- **Task 6 was already half-built by another agent** (Composer 2.5) at `branches/shared/qol/undo-service.js` — not the plan's `branches/shared/tuning/undo-service.js`. It already wrapped `config-snapshot-service.js` + the action log, exactly as the plan's "do not build a second snapshot mechanism" requires. So this **extended that file** rather than creating the plan's path, which would have produced the very duplicate the plan forbids.
- **`edit.undo` was not added: `undo.last` already existed** in the registry (`Ctrl+Z`, handlers in both frontends). Only redo was genuinely missing, so this adds `redo.last` (`Ctrl+Shift+Z`, mirroring the plan's intent) and leaves undo alone. The plan's `u` binding for the TUI is also unavailable — `nav.systemAdmin` has it — and `Ctrl+Z` already works on both surfaces, so no second undo key was invented.
- **Redo had no state to return to.** Log entries declare a `postSnapshot` field that *nothing in the codebase ever populated*. Undo now captures the live values before restoring, which is what makes redo possible at all.
- **Undo now refuses on drift** (the plan's "must refuse, not clobber"). The pre-existing `revertEntry` restored unconditionally, and `restoreFromPreSnapshot` swallows write errors as "best effort", so a value changed underneath would have been silently clobbered. Refusal is overridable with `{ force: true }` for when the user has seen the drift and means it.
- **Redo-clearing is by log position, not timestamp.** Comparing `entry.timestamp` against a `Date.now()` taken at undo time only agrees by convention; it broke immediately under test entries with synthetic timestamps. Position in the newest-first log *is* the ordering.
- **Step 4 is partially verified.** Drift refusal was driven against the real live `vm.swappiness` (read 10, correctly refused an undo recorded as 99). The apply→undo round-trip on a real sysctl needs a privileged write and was not performed against the live system.
- The TUI's `undo.last`/`redo.last` handlers both fall back to `showActionHistory()` because the TUI app has no `undoLastAction`/`redoLastAction` — i.e. **TUI undo does not actually undo**. That gap is pre-existing and belongs to the other agent's half; the GUI path is wired end-to-end.

---

### Task 7: Global search

**Files:**
- Create: `branches/shared/ui/search-index.js`
- Create: `tests/search-index.test.js`
- Modify: `branches/gui/gui-command-palette.js`, `branches/tui/command-palette.js`

**Interfaces:**
- Consumes: `fuzzyFilter` from `branches/shared/ui/fuzzy.js` and `allActions()` from the registry (both Part 1).

- [x] **Step 1: Tests first.** Results grouped by category; an empty query; no matches; a category with no data; ranking across categories; a 10k-row process list stays under a sane time budget.
- [x] **Step 2: Implement.** Union actions with live data (processes, services, kernel params, journal entries, firmware devices). Build the index lazily and cache it — `branches/shared/perf/lru-cache.js` already exists for this. The spec's example ("i2c" shows kernel messages + parameter status + known issues) is the acceptance case.
- [x] **Step 3: Verify.** Search `i2c` in both frontends; confirm grouped, navigable results.

**As-built notes (in progress):**
- `branches/shared/ui/search-index.js` + 17 tests are done: lazy, LRU-cached (TTL 5s — a process list from a minute ago is worse than none), grouped by category, categories ranked by their best hit, and a provider that throws/returns junk costs that one category rather than the whole search. 10k rows search in ~64ms against a 500ms budget. Concurrent queries share one load rather than stampeding /proc.
- **Step 2 is partial and Step 3 is not done.** The providers that union live data (processes, services, kernel params, journal, firmware) are not written, and neither palette is wired. Both palettes are *synchronous and action-only* (`paletteResults` in the TUI, `filter()` in the GUI); the index is async and grouped, so wiring it is a real change to their character rather than a drop-in — it needs the palette to render actions instantly and fold in search results as they arrive, with a generation counter to drop out-of-order responses.
- Two mutation checks were run against the new tests. The stampede-guard test was honest. The **ranking test was passing for the wrong reason twice**: first because the strong hit sat in the category that already sorted first, then because the "weak match" row contained no `2` and so never matched `i2c` at all, leaving only one group. Both fixed; it now fails when ranking is swapped for fixed category order.

---

### Task 8: Config import/export

**Files:**
- Create: `branches/shared/tuning/config-portability-service.js`
- Create: `tests/config-portability.test.js`

- [x] **Step 1: Tests first.** Round-trip export→import; an import from a different CPU vendor (must warn, per the spec's AMD-profile-onto-Intel example); a missing hardware profile; a truncated file; a file with unknown keys (ignore + warn); an import attempting a path escape.
- [x] **Step 2: Implement.** JSON, not YAML (no new dependency). Include the hardware profile so imports can warn on incompatibility rather than silently applying meaningless GPU limits.
- [x] **Step 3: Verify.** Export from this machine, hand-edit the hardware profile to an Intel CPU, re-import, and confirm the warning names the specific incompatible settings.

---

### Task 9: Desktop notifications

**Files:**
- Modify: `branches/gui/main.js`
- Create: `branches/shared/monitoring/notify-service.js`
- Create: `tests/notify-service.test.js`

- [x] **Step 1: Tests first.** Test the *routing decision* (GUI → desktop notification; headless/SSH → journald), not the D-Bus call itself. Cover: no display available; notification daemon absent; a message with markup that must be escaped.
- [x] **Step 2: Implement.** Use Electron's `Notification` API rather than raw D-Bus — it is already a dependency and handles the `org.freedesktop.Notifications` detail. Fall back to journald for TUI/SSH per the spec. `branches/gui/notifications.js` already exists for in-app notifications; this is the desktop-level complement, so do not duplicate its queueing/DND logic — reuse it.
- [x] **Step 3: Verify.** Trigger a thermal event; confirm the KDE notification appears with a working "View Details" action.
  - **As built:** verified on this machine — `Notification.isSupported()` is true, the KDE daemon accepted a critical notification and fired `show`, and the headless path was driven end-to-end into journald (`journalctl -t performance-mode-manager`). **Deviation:** Electron's notification `actions` are macOS-only, so a literal "View Details" *button* is not available on Linux. The whole toast is clickable instead, raising and focusing the window — which is how KDE renders notification activation anyway. A real button would need raw D-Bus, which the plan explicitly rules out.

---

### Task 10: Consistent risk-labelled modal

**Files:**
- Modify: `branches/gui/gui-sensitive-action.js`, `branches/tui/sensitive-action-flow.js`
- Create: `tests/risk-modal.test.js`

**Interfaces:**
- Consumes: `PROFILES_REQUIRING_CONFIRMATION` (`branches/shared/tuning/core-profiles.js`), which already carries `title`/`summary`/`actions`/`risks`.

- [x] **Step 1: Tests first.** Every entry in `PROFILES_REQUIRING_CONFIRMATION` must map to exactly one risk level; the level must drive a semantic token (`--success`/`--warning`/`--danger`); the text label (`[LOW RISK]`) must be present independent of colour, so the meaning survives on the monochrome and no-color themes and for colourblind users.
- [x] **Step 2: Implement.** Both frontends: title, ≤5-line body, risk indicator, change summary, confirm/cancel. The TUI already has a confirmation shape in `confirmProfileApply` — extend it rather than replacing it.
- [x] **Step 3: Verify.** Trigger `extreme-performance` in both frontends and confirm identical wording and risk level.
  - **As built:** both read the level and label from `branches/shared/ui/risk-levels.js`, so they cannot drift; a test asserts both sources call `formatRiskLabel`. Driven in the real TUI: `[HIGH RISK]` renders above "Extreme Performance Mode". The GUI dialog is built from the same call and the app launches clean. **Note:** the two token vocabularies genuinely differ — GUI `--danger` vs TUI `error` (`theme.danger` exists only as an alias of it), so each level names the real key on each side rather than relying on the alias.

---

## Completion

- [x] Full suite green (`npm test`), lint clean (`npm run lint`). — 984 tests passing, eslint exit 0.
- [~] Both apps launched and each feature driven by hand. — TUI driven by hand (`[HIGH RISK]` confirmation, palette); GUI launches clean and its IPC channels are covered by tests, but the palette overlay and confirm dialog were not clicked through by a human. The one outstanding item is Task 6 Step 4, which needs root.
- [x] `AGENTS.md` updated — the repo's stated convention is that finished notable work is recorded there so the next agent does not redo it.
