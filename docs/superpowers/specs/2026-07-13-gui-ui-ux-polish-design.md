# GUI UI/UX Polish — Design

## Context

Performance Mode Manager v2.0 ships parallel GUI (Electron, `branches/gui/`) and TUI
(`branches/tui/`) frontends over a shared backend (`branches/shared/`). The TUI is being
polished separately (by a different agent/session). This spec covers a UI/UX polish pass
for the GUI only.

**Scope:** `branches/gui/` exclusively. No changes to `branches/tui/` or `branches/shared/`
— the TUI work is happening concurrently and shared files are relied on by both frontends.

The GUI already has a mature design system: 23 color themes, three density modes, an
effects axis (`auto`/`full`/`reduced`) that respects `prefers-reduced-motion`, and a card
language used by the System Monitor tab. This is a refinement pass, not a redesign —
every change must work across all 23 themes and all three effects/density settings.

## Goals

Six targeted improvements, in priority order:

1. Keyboard focus states (accessibility gap — currently missing)
2. Theme selector redesign (swatch buttons instead of plain text pills)
3. Header live-status treatment
4. Sidebar stats-panel → card language consistency
5. Tab underline motion
6. Notification icons + reduced-motion coverage check

## Design

### 1. Keyboard focus states

No interactive element in `gui-themes.css` or `gui-monitor.css` currently defines
`:focus-visible`. Add one shared rule in `gui-themes.css`:

```css
.profile-btn:focus-visible,
.theme-btn:focus-visible,
.tab-btn:focus-visible,
.action-btn:focus-visible,
.seg-btn:focus-visible,
.sort-btn:focus-visible,
.search-box input:focus-visible {
  outline: 2px solid var(--primary);
  outline-offset: 2px;
}
```

Must remain visible (not suppressed) under `[data-effects="reduced"]` — that axis removes
animation/shadow, not focus indication. Add an explicit carve-out if the existing
`transition: none !important` block would otherwise interfere (it won't, since outline
isn't animated, but verify visually).

### 2. Theme selector redesign

Currently: 23 plain `.theme-btn` text pills in a `flex-wrap` row (`enhanced-index.html`
theme-selector block). Change to a responsive grid of swatch buttons. Each button gets a
small two-tone chip (a circle or square split diagonally between that theme's `--primary`
and `--bg-primary`) rendered next to the label, generated with inline CSS custom
properties set per button (`style="--swatch-primary: ...; --swatch-bg: ..."`) rather than
23 hardcoded CSS blocks — the values already exist as the theme's own tokens, so the
simplest approach is a small lookup table in `gui-renderer.js` (wherever the theme button
list is built/rendered) that emits the two colors per theme alongside the button markup.

Layout: `grid-template-columns: repeat(auto-fill, minmax(110px, 1fr))` in place of
`flex-wrap`, so it scales with sidebar width across density modes without manual
breakpoints.

### 3. Header live-status treatment

Add a small pill next to the header title: a `--success`-colored dot with a subtle
`pulse` (reusing the existing `@keyframes pulse`) and the label "Live". Purely additive
markup in `enhanced-index.html`'s `.header`, styled in `gui-themes.css`. Respects
`[data-effects="reduced"]` (pulse animation suppressed there already, since the reduced
block targets `*`).

### 4. Sidebar stats-panel card consistency

Wrap each `.stat` row's visual treatment to match `.stat-card` / `.monitor-card`: subtle
background (`--bg-tertiary`), `--radius-md`, and a hover state consistent with the
monitor's cards. This is a CSS-only change — no markup restructuring needed beyond adding
a wrapping class, since `.stat` already exists as a per-metric container.

### 5. Tab underline motion

Replace the current `border-bottom-color` snap with a single sliding indicator element
(absolute-positioned within `.tabs`, translated via `transform: translateX()` to sit under
the active `.tab-btn`). Requires a small JS hook (wherever tab-switching logic lives in
`gui-renderer.js`) to measure the active button's offset/width and position the indicator
on tab change and on window resize. Falls back to the existing instant border-color switch
under `[data-effects="reduced"]` (skip the transform transition, or don't render the
indicator at all when reduced).

### 6. Notification polish

Add a small icon (✓ / ✕ / ℹ) per `.notification-success` / `.notification-error` /
`.notification-info` variant, rendered via a `::before` content rule per class (no markup
change needed if notifications are already built from a template that reads the class).
Verify: multiple notifications firing in quick succession stack (offset vertically) rather
than overlapping — check current notification-spawning code for whether this already
happens or needs a small stacking-offset fix.

## Non-Goals

- No changes to TUI or shared backend code.
- No new themes, density modes, or settings.
- No changes to the older `src/` (v1.0) standalone app.

## Testing

No automated test suite covers GUI visuals in this repo. Verification is manual:

- Launch via `npm run start:gui` (or `dev:gui`).
- For each of the six changes, check across a sample of themes (at least `dark`, `light`,
  `no-color`, and one accent-heavy theme like `cyberpunk`) and both `full` and `reduced`
  effects modes.
- Confirm keyboard-only navigation (Tab key) shows visible focus rings on all interactive
  elements listed in section 1.
- Confirm no visual regression in existing hover/active states.
