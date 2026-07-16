# Command & Discoverability Layer — design

Date: 2026-07-16
Status: Part 1 approved for implementation. Parts 2 and 3 planned, not started.

## Origin and translation

This design derives from a large UI/UX/QOL specification supplied by the project owner.
That specification was written against a **different stack** than this repository: it
assumes a Rust TUI built on `ratatui` (and recommends adopting the `ratatui-themes`
crate), a Qt6 GUI (`QApplication::styleHints()`, `QPalette`, `KColorScheme`,
`Kirigami.Theme.*`, `QPropertyAnimation`, `QGridLayout`, `QWidget::setAccessibleName()`)
or a Tauri GUI, and a config namespace of `~/.config/sysctl-optimizer/`.

This project is Electron plus a hand-rolled Node TUI, all JavaScript. Per the owner's
decision on 2026-07-16: **port the intent, ignore the prescribed APIs.** Every feature
below is re-expressed in terms of the stack that actually exists. The config namespace
here is `~/.config/performance-mode-manager/`.

The specification also asks for a great deal that already exists. An audit found:

| Spec request | Status in this repo |
|---|---|
| Semantic token system, no raw hex in code | Already implemented — `gui-themes.css` custom properties; `tui/themes.js` hex→ANSI with truecolor/256/none downsampling |
| Dracula, Nord, Catppuccin, Gruvbox, Tokyo Night, High Contrast | Already present, plus 17 more (23 TUI, 32 GUI entries in `THEME_META`) |
| Reduced motion | Already implemented — `appearance.js` `effects` axis (`auto`/`full`/`reduced`) |
| Color intensity, font scale | Already implemented — `appearance.js` |
| Fedora / Plasma accent themes | Already present as `fedora`, `plasma` theme keys |

Consequently the theming chapter is mostly an **audit and extension** task (Part 2), not
a build task, and the genuinely missing work is concentrated in the command,
discoverability, state, and layout chapters.

## Scope decomposition

The source specification contains roughly 30 features across six subsystems. That is far
too large for one spec, one plan, or one review. It is split into three parts of ten.
Part 1 is built now; Parts 2 and 3 are planned now and built later.

**Part 1 — Command & discoverability layer** (this document, Design section below).
**Part 2 — Theming completion + QOL state** (see `docs/superpowers/plans/`).
**Part 3 — Layout, charts, accessibility + test synthesis** (see `docs/superpowers/plans/`).

Part 1 is deliberately one coherent subsystem rather than ten unrelated bullets, because
its central insight is that five of the requested features are the same data viewed five
ways.

## The central insight

The specification asks separately for a command palette, a global search, a per-view help
overlay, contextual hotkey hints, and keybinding customization. These are not five
features. They are **five projections of one registry of actions**:

- A **command palette** is the registry, fuzzy-filtered, all scopes.
- A **help overlay** is the registry, filtered to the current view, grouped by category.
- **Hotkey hints** are the registry, filtered to the current view, ranked by priority, top N.
- **Keybinding customization** is a user-supplied override map applied to the registry.
- **Global search** (Part 2) is the registry unioned with live system data.

Building the registry first means the other four are thin views, and it forbids the
failure mode where the palette, the help text, and the actual key handler drift apart.

## Part 1 architecture

New shared module directory `branches/shared/ui/`, consumed by both frontends. This
follows the existing `branches/shared/` convention: pure logic, no DOM, no terminal
escapes at the boundary, unit-testable under `node:test`.

```
branches/shared/ui/
├── fuzzy.js           # Pure subsequence matcher + scorer. No dependencies.
├── action-registry.js # Action data + registry queries. Depends on nothing.
├── keybindings.js     # Key parsing, user override load, conflict detection.
└── clipboard.js       # OSC 52 sequence construction. Pure string building.
```

Each module has one purpose, a small surface, and no knowledge of its consumers.

### `fuzzy.js`

`fuzzyMatch(needle, haystack)` → `{ score, positions } | null`.

Subsequence matching, case-insensitive. Scoring rewards, in order: consecutive runs,
matches at word boundaries (start of string, after space/dash/underscore), and earlier
matches. Returns `null` on no match so callers can filter with a truthiness test.
`positions` is returned so consumers can highlight matched characters.

`fuzzyFilter(needle, items, keyFn)` → sorted array of `{ item, score, positions }`.
An empty needle returns all items at score 0, preserving input order — this is what makes
an empty palette show the full action list.

Pure. No I/O. The most heavily tested module in Part 1.

### `action-registry.js`

An action is plain data:

```js
{
  id: 'monitor.open',        // stable, namespaced, used as the keybinding config key
  title: 'Open System Monitor',
  description: 'Live CPU/RAM/GPU/power dashboard',
  category: 'Navigation',
  defaultKey: 'm',
  scope: 'menu',             // 'menu' | 'monitor' | 'global' | ...
  priority: 10,              // hint ordering; higher shows first in the status bar
  surfaces: ['tui', 'gui']   // where the action exists
}
```

Handlers are **not** stored in the registry. The registry is data, mirroring the existing
`diagnosis/finding.js` convention where `suggestedFix` is a plain descriptor rather than a
closure, and `apply-fix.js` is the single place that turns a descriptor into a call. Here,
each frontend owns its own `id → handler` map. This keeps the registry serializable,
importable from tests without pulling in Electron or a TTY, and safe to send across IPC.

Queries: `allActions()`, `actionsForScope(scope, surface)`, `actionById(id)`,
`hintsForScope(scope, surface, limit)`.

### `keybindings.js`

- `parseKeySpec('Ctrl+K')` → normalized `{ ctrl: true, key: 'k' }`; rejects malformed input.
- `loadKeybindings(userConfig, actions)` → `{ bindings, warnings }`.

Validation is deliberately non-fatal, per the specification: unknown action ids, malformed
key specs, and conflicts (two actions bound to the same key in the same scope) each
produce a warning and fall back to the default binding. A bad config file must never
prevent the app from starting. Conflicts are detected **per scope** — `q` meaning
"quit" in the menu and "back" in the monitor is not a conflict.

Config file: `~/.config/performance-mode-manager/keybindings.json`. JSON rather than the
spec's YAML because this repo ships exactly one runtime dependency (`ps-tree`) and a YAML
parser is not worth a second one. Shape: `{ "monitor.open": "m", "palette.open": "Ctrl+K" }`.

### `clipboard.js`

`osc52(text)` → `\x1b]52;c;<base64>\x1b\\`, the escape that makes yank work **over SSH**
by asking the local terminal emulator to set the local clipboard.

Guards: payload size capped (many terminals silently drop very long OSC 52 sequences, and
an unbounded one is a denial-of-service against the user's own terminal); the cap is
enforced on the base64 length, and oversized input is rejected rather than truncated,
because a silently truncated clipboard is worse than a refused one.

Pure string construction — the module returns the sequence and does not write to stdout,
so it is testable without a TTY.

## Part 1 frontend integration

### TUI

The TUI is **prompt-driven**: `menuLoop()` calls `await this.ask('Select option: ')` and
switches on the returned line (`tui-app.js`). Raw keypress handling currently exists only
inside the System Monitor and via the shared `runKeySession()` helper in `raw-session.js`,
which already owns the readline-teardown / raw-mode / restore dance.

This shapes the integration:

- **`:` command mode** needs no raw mode at all. It is a line typed at the existing
  prompt, so it drops into `handleMenuChoice` as one more case.
- **Ctrl+K palette** needs raw mode, and gets it via the existing `runKeySession()` rather
  than a new input path. This is the decisive de-risking factor: the risky part (input
  ownership) is already written, tested in the theme gallery, and used in production.
- **Fallback is mandatory.** Per the owner's decision, the typed prompt keeps working
  unchanged. Raw mode is skipped when `stdin` is not a TTY (piped input, CI) and when
  screen-reader mode is on (the existing `screenReaderMode` flag already disables live
  redraw and forces detailed density for the same reason).

Also in Part 1: `?` per-view help overlay, contextual hotkey hints rendered into the
status bar from `hintsForScope`, vim navigation vocabulary normalized across raw screens,
and `y` to yank via OSC 52.

### GUI

- `gui-command-palette.js` — a modal, fuzzy-filtered, showing each action's binding beside
  it so users learn keys by using the palette. Styled entirely with existing theme tokens;
  **no new hex values**, which is the same rule the theme cards already follow.
- `?` help overlay, same registry, filtered to the active view.
- Yank via `navigator.clipboard`.

The palette must respect the existing `data-effects` axis: no fade when effects are
`reduced`. Reusing the token system rather than adding to it is what keeps all 32 themes
working with the new surfaces for free.

## Error handling

- Bad keybindings config → warn, use defaults, start normally.
- Unknown action id in config → warn, ignore that entry.
- OSC 52 payload too large → refuse, tell the user, do not truncate.
- Palette handler throws → caught and surfaced like any screen error; `menuLoop` already
  wraps `handleMenuChoice` in a try/catch precisely so one screen cannot kill the app.
- Non-TTY stdin → palette silently unavailable, `:` command mode still works.

## Testing

Part 1 ships unit tests alongside the code (TDD, tests first), targeting the shared
modules where the logic actually lives:

- `fuzzy.test.js` — matching, scoring order, boundary bonuses, empty needle, no-match,
  unicode, position reporting.
- `action-registry.test.js` — scope/surface filtering, id uniqueness, hint ordering and
  limits, every action has required fields.
- `keybindings.test.js` — key spec parsing, normalization, user overrides, unknown ids,
  malformed specs, per-scope conflict detection, fallback warnings.
- `clipboard.test.js` — sequence shape, base64 correctness, size cap, empty input.

The existing suite is 308 `node:test` cases across 56 files and must stay green.
Frontend wiring is covered by the existing `gui-import-graph.test.js` and
`ui-audit-regressions.test.js` patterns. The bulk of new test synthesis (~50 cases) is
Part 3, per the owner's instruction.

## Explicitly out of scope

- **Plasma System Monitor data source** — the specification asks the app to register as a
  data source for KDE's System Monitor. This is not reasonably reachable from Electron and
  is dropped unless the owner overrides.
- **YAML config** — JSON instead, to avoid a second runtime dependency.
- **Theme picker live preview** — deferred to Part 2, where it sits with the rest of the
  theming work.
- **Qt6/ratatui migration** — not happening; see "Origin and translation".

## Part 2 — Theming completion + QOL state (planned)

1. `kdeglobals` INI parser → semantic tokens (`ForegroundNormal`, `BackgroundNormal`, accent).
2. Live KDE color-scheme following; OSC 11 terminal background detection for the TUI, defaulting to dark on failure with a logged notice.
3. User theme files in `~/.config/performance-mode-manager/themes/*.json` + loader/validator.
4. Hardcoded-color audit + lint rule forbidding raw hex outside theme definition files.
5. Distro accent auto-select from `/etc/os-release` (Fedora `#51A2DA`, Debian `#A81D33`).
6. Persisted undo/redo stack for configuration changes.
7. Global search across processes, services, kernel params, journal.
8. Config import/export with hardware-profile compatibility warnings.
9. Desktop notifications via `org.freedesktop.Notifications`, journald fallback for SSH.
10. Consistent risk-labelled modal pattern (`[LOW/MEDIUM/HIGH RISK]`) across both frontends.

## Part 3 — Layout, charts, accessibility + test synthesis (planned)

1. TUI responsive reflow (width ≥120 / 80–119 / <80; height ≥40 / 24–39 / <24).
2. GUI responsive dashboard grid.
3. Progress indicators for operations over ~1s.
4. Hover correlation tooltips on time-series charts.
5. Before/after comparison split view.
6. Live-preview sliders with Apply/Revert.
7. Electron system tray with health-colored icon.
8. Screen-reader accessible names/descriptions + chart text alternatives.
9. Reduced-motion audit across all new surfaces.
10. ~50 new tests across all three parts.
