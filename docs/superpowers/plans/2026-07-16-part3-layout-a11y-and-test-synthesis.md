# Part 3 — Layout, Charts, Accessibility + Test Synthesis: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship the ten Part 3 features from `docs/superpowers/specs/2026-07-16-command-discoverability-design.md` — responsive TUI reflow, responsive GUI grid, progress indicators, correlation tooltips, before/after split view, live-preview sliders, system tray, screen-reader support, a reduced-motion audit — and synthesise **~50 new tests** across all three parts.

**Prerequisite:** Parts 1 and 2 are merged.

**Architecture:** Mostly frontend. The one genuinely new shared concern is the before/after snapshot comparison, which wraps the existing `config-snapshot-service.js`. Layout work is CSS + a small amount of measurement logic; the measurement logic is extracted into pure, testable functions rather than being embedded in render calls, because breakpoint arithmetic is exactly the kind of thing that silently regresses.

**Tech Stack:** Vanilla JS (ES modules), `node:test`, CSS Grid + custom properties, Electron main/renderer, no bundler.

## Global Constraints

- **No new runtime dependencies.** In particular, do not add a charting library — `branches/gui/gui-monitor.js` already renders its own charts.
- **Renderer stays sandboxed.** Tray work is main-process only (`electron.Tray`).
- **The spec's "Plasma System Monitor data source" is explicitly out of scope** (see the spec's "Explicitly out of scope"): it is not reasonably reachable from Electron. Do not attempt it without the owner reopening the decision.
- **Animation must respect `data-effects="reduced"`.** The universal selector in `branches/gui/gui-themes.css` kills transitions already — rely on it rather than duplicating overrides. Chart *value* animation is JS-driven and therefore NOT covered by that CSS rule: it must check the effects state explicitly. This is the one real reduced-motion gap and Task 9 exists for it.
- **The TUI must not animate.** Per the spec, only progress bars and spinners — anything else flickers over SSH. Skip all of it in `screenReaderMode`.

---

### Task 1: TUI responsive reflow

**Files:**
- Create: `branches/tui/responsive.js`
- Create: `tests/responsive.test.js`
- Modify: `branches/tui/tui-app.js`, `branches/tui/monitor-layouts.js`

- [ ] **Step 1: Tests first — this is pure arithmetic and deserves real coverage.** Cover the spec's breakpoints exactly: width ≥120 → 3-column; 80–119 → 2-column; <80 → single-column. Height ≥40 → all panels; 24–39 → collapse secondary; <24 → minimal + "terminal too small". Test the **boundaries** (79/80, 119/120, 23/24, 39/40) — off-by-one here is the whole bug class. Also: `columns`/`rows` undefined (piped stdout reports neither), and absurd values (0, negative, 10000).
- [ ] **Step 2: Implement `pickLayout({ columns, rows })` as a pure function** returning a layout descriptor. Default to the 80×24 classic when the size is unknown rather than assuming a wide terminal.
- [ ] **Step 3: Wire `process.stdout.on('resize')`,** debounced. Redraw on change.
- [ ] **Step 4: Verify.** Resize a real terminal through every breakpoint; confirm no wrapped borders and no crash below 80 columns.

---

### Task 2: GUI responsive dashboard grid

**Files:**
- Modify: `branches/gui/gui-themes.css`, `branches/gui/enhanced-index.html`
- Modify: `tests/ui-audit-regressions.test.js`

- [ ] **Step 1: Test the token discipline.** Extend the Part 1 "no literal colors" guard to the new grid block.
- [ ] **Step 2: Implement with CSS Grid + container queries.** Wide → 4-column metric cards, charts, detail panel; narrow → single column. Use the existing `--space-*`/`--radius-*` density tokens so the grid respects the density axis for free.
- [ ] **Step 3: Verify.** Resize the window from 1600px to 600px; confirm reflow with no clipping and no horizontal scrollbar.

---

### Task 3: Progress indicators for long operations

**Files:**
- Create: `branches/shared/ui/progress.js`
- Create: `tests/progress.test.js`
- Modify: `branches/gui/gui-firmware.js`, `branches/tui/screens/firmware.js`

- [ ] **Step 1: Tests first.** ETA from elapsed + fraction; a zero-progress ETA (must not divide by zero or report `Infinity`); step counting; the indeterminate case (spinner + elapsed, no ETA); an on-track/slow/error state mapping to `--success`/`--warning`/`--danger`.
- [ ] **Step 2: Implement** the shared state machine; each frontend renders it. The spec's fields: step description, "Step 3 of 7", ETA, spinner.
- [ ] **Step 3: Verify.** Run a real `fwupdmgr` refresh and a benchmark; confirm the bar advances and the ETA is not absurd.

---

### Task 4: Hover correlation tooltips

**Files:**
- Create: `branches/shared/monitoring/correlate.js`
- Create: `tests/correlate.test.js`
- Modify: `branches/gui/gui-monitor.js`

**Note:** the spec calls this "the app's signature feature". There is an existing design at `docs/superpowers/specs/2026-07-15-correlated-event-timeline-design.md` — **read it before starting** and extend that work rather than duplicating it.

- [ ] **Step 1: Tests first.** Given a metric timestamp, return events within a window; no events; several events ranked by relevance; a clock jump (an event "before" the series start); an empty series.
- [ ] **Step 2: Implement.** The spec's acceptance example: hovering a 95°C spike at 14:23 yields "stress-ng PID 2847 started, CPU frequency dropped 4.2→3.1 GHz, Memory PSI 0.1→0.8%".
- [ ] **Step 3: Verify.** Run `stress-ng`, hover the resulting spike, confirm the correlation names the real process.

---

### Task 5: Before/after comparison split view

**Files:**
- Create: `branches/shared/reporting/comparison-service.js`
- Create: `tests/comparison-service.test.js`
- Modify: `branches/gui/gui-renderer.js`

**Interfaces:**
- Consumes: `branches/shared/tuning/config-snapshot-service.js` (existing) and `branches/shared/reporting/benchmark-service.js` (existing).

- [ ] **Step 1: Tests first.** Percentage deltas; a regression detected; an improvement; no change; a missing "before"; a divide-by-zero baseline. The spec's verdict format — "Boot time: 24.1s → 21.8s (−9.5%) ✓" — is the acceptance shape. **A regression must be reported honestly**, not rounded away: this feature's entire value is telling the user their optimisation did not work.
- [ ] **Step 2: Implement** the split view with a change-point divider.
- [ ] **Step 3: Verify.** Apply a profile, confirm the comparison appears with real numbers.

---

### Task 6: Live-preview sliders with Apply/Revert

**Files:**
- Modify: `branches/gui/gui-amd.js`, `branches/gui/gui-power.js`, `branches/gui/gui-themes.css`
- Create: `tests/slider-ranges.test.js`

**Interfaces:**
- Consumes: `branches/shared/tuning/tunable-settings.js`, which **already has a per-setting `validate()`** and is the source of truth for ranges. Do not hardcode a second set of bounds in the UI.

- [ ] **Step 1: Tests first.** Every `TUNABLE_SETTINGS` entry exposes min/max/default/safe-range; the safe range sits inside the absolute range; a dangerous value is flagged; the slider's bounds match `validate()` exactly — a UI that permits a value the validator rejects is a bug.
- [ ] **Step 2: Implement.** Show current value, default as a tick, safe range green, dangerous red. Apply commits; Revert restores. Temporary "test" state must be visually distinct from committed state, or users will not know what is live.
- [ ] **Step 3: Verify.** Drag the GPU power limit, confirm the live preview, revert, confirm the hardware value returned (`rocm-smi`/sysfs).

---

### Task 7: System tray

**Files:**
- Modify: `branches/gui/main.js`
- Create: `branches/gui/tray.js`
- Create: `tests/tray.test.js`

- [ ] **Step 1: Test the pure part.** Health aggregation → colour: all healthy → green; any warning → yellow; any critical → red; **critical wins over warning** regardless of count; no data → neutral (not green — "unknown" must never look like "fine").
- [ ] **Step 2: Implement** with `electron.Tray`: click → popup with the top 3 alerts and quick actions; right-click → profile switching and quick toggles.
- [ ] **Step 3: Verify.** Confirm the tray icon appears in the Plasma panel and reflects induced warnings.

---

### Task 8: Screen-reader support

**Files:**
- Modify: `branches/gui/a11y.js`, `branches/gui/enhanced-index.html`, `branches/gui/gui-monitor.js`
- Modify: `tests/accessibility.test.js`

- [ ] **Step 1: Extend the existing accessibility test.** It already checks WCAG AA contrast across every theme. Add: every interactive control has an accessible name; every chart has a text alternative; focus order is sensible; focus indicators are visible.
- [ ] **Step 2: Implement.** The spec's chart-alternative shape: "CPU temperature: 67°C, trend: stable, threshold: 90°C". Note the spec asks for Qt's `setAccessibleName()`; the web equivalent is `aria-label`/`aria-describedby`, which is what applies here.
- [ ] **Step 3: Verify with a real screen reader (Orca).** Tab through the app; confirm every control announces meaningfully and charts are not silent. This cannot be verified by static analysis alone — an `aria-label` that reads as gibberish still passes a grep.

---

### Task 9: Reduced-motion audit

**Files:**
- Modify: `branches/gui/gui-monitor.js` (JS-driven chart animation)
- Modify: `tests/ui-audit-regressions.test.js`

- [ ] **Step 1: Test it.** Assert that JS-driven animation checks the effects state. The CSS universal selector does **not** cover `requestAnimationFrame` tweening — this is the real gap, and the reason this task is not merely a re-check of Task 2.
- [ ] **Step 2: Implement.** Chart updates jump instead of tweening when effects are `reduced`; modals appear without fade; progress bars drop spinners.
- [ ] **Step 3: Verify.** Set reduced motion in KDE System Settings; confirm the app stops animating with no restart.

---

### Task 10: Test synthesis (~50 new cases)

**Files:**
- Modify/create: as listed below.

Tasks 1–9 each ship their own tests. This task closes the gaps those tasks do not naturally cover, to reach the ~50 the owner asked for. **Write tests that could actually fail** — a test asserting `2 + 2 === 4` inflates the count and protects nothing.

- [ ] **Step 1: Part 1 gaps (~12).** `branches/tui/command-palette.js` `paletteResults()` (exported for exactly this reason but currently only covered indirectly): scope filtering, empty query, no match, ranking. `renderHints`/`renderHelpOverlay`: empty scope, missing bindings, no-color theme. The `attachPaletteHotkey` sentinel path: Ctrl+K with no pending ask must be a no-op.
- [ ] **Step 2: Part 2 gaps (~12).** Undo across a restart; a theme file that shadows a built-in name; KDE sync with a partially-written file (the `fs.watch` race); an import/export round-trip preserving keybindings.
- [ ] **Step 3: Part 3 gaps (~12).** Reflow boundary arithmetic; tray colour aggregation precedence; comparison regression detection; progress ETA edge cases.
- [ ] **Step 4: Cross-cutting invariants (~14).** Registry ↔ handler parity for **both** frontends (extend the Part 1 guard to cover Part 2/3 actions); no literal colours in any new CSS block; no Node built-ins in the renderer graph; every new IPC channel has a validator; `screenReaderMode` disables every new animated surface.
- [ ] **Step 5: Verify.** `npm test` — confirm the total has risen by ~50 from the Part 2 baseline and all are green. Then **deliberately break one invariant per new guard** and confirm the test actually fails; a guard that cannot fail is not a guard.

---

## Completion

- [ ] Full suite green, lint clean.
- [ ] Both apps launched; every feature driven by hand, including with Orca and with reduced motion enabled.
- [ ] `AGENTS.md` updated per the repo's stated convention.
