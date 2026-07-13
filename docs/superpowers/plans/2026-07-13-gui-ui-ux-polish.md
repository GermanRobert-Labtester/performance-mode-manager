# GUI UI/UX Polish Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship six targeted UI/UX polish improvements to the Electron GUI (`branches/gui/`) — keyboard focus states, a theme-selector swatch redesign, a header live-status pill, sidebar stat-card consistency, animated tab underline, and notification icons/stacking — without touching the TUI or shared backend.

**Architecture:** All changes are CSS/markup/small-DOM-logic changes inside `branches/gui/`. Three files carry the work: `enhanced-index.html` (markup + its inline `<style>` blocks), `gui-themes.css` (the shared theme/layout stylesheet), and `gui-renderer.js` (tab-switching and notification logic). No new files, no build step changes, no shared/TUI edits.

**Tech Stack:** Vanilla JS (ES modules), CSS custom properties, Electron renderer (no framework, no bundler).

## Global Constraints

- Scope is `branches/gui/` only. Do not modify `branches/tui/` or `branches/shared/` in any task.
- Every visual change must hold up across all 23 themes in `THEME_KEYS` (`branches/gui/appearance.js:13-18`) and all three `data-effects` states (`auto`/`full`/`reduced`).
- This repo has no automated test runner or GUI test harness (no jest/vitest/Playwright wired up, confirmed via `package.json` and repo search). Verification in every task is manual: launch the app with `npm run start:gui`, drive the changed surface, and confirm behavior in DevTools. Do not add new test tooling as part of this plan — that would be out of scope for a polish pass.
- Preserve existing behavior for `[data-effects="reduced"]`: the global rule at `branches/gui/gui-themes.css:584-589` already kills all transitions/animations under that mode. New CSS added in this plan must rely on that existing rule rather than duplicating reduced-motion overrides.
- No `console.log` left in shipped code.

---

### Task 1: Keyboard focus-visible states

**Files:**
- Modify: `branches/gui/gui-themes.css` (append new rule near the end of the file, after the `.seg-value` block at line 1197)

**Interfaces:**
- Consumes: existing `--primary` custom property (defined per-theme, e.g. `branches/gui/gui-themes.css:66`).
- Produces: nothing consumed by later tasks — this is a standalone visual rule.

- [ ] **Step 1: Add the focus-visible rule**

Append to `branches/gui/gui-themes.css`:

```css
/* ========== KEYBOARD FOCUS STATES ==========
 * :focus-visible only fires for keyboard/programmatic focus, not mouse clicks,
 * so this doesn't add a ring around every button a user clicks with a mouse. */
.profile-btn:focus-visible,
.theme-btn:focus-visible,
.tab-btn:focus-visible,
.action-btn:focus-visible,
.seg-btn:focus-visible,
.sort-btn:focus-visible,
.custom-toggle:focus-visible,
.apply-custom-btn:focus-visible,
.confirm-btn:focus-visible,
.search-box input:focus-visible {
  outline: 2px solid var(--primary);
  outline-offset: 2px;
}
```

- [ ] **Step 2: Verify manually**

Run `npm run start:gui`. Once the window opens, click anywhere in the content area to
ensure it has focus, then press `Tab` repeatedly. Confirm:
- A visible 2px outline in the theme's `--primary` color appears around each button/input
  as focus moves (profile buttons, theme buttons, tab buttons, action buttons in the
  services/processes lists, segmented appearance controls, search inputs).
- Clicking a button with the mouse does **not** show the ring (only keyboard focus does).
- Switch to theme `no-color` (sidebar → Themes → No Color) and confirm the ring is still
  visible (it should render white-on-black, matching that theme's `--primary: #ffffff`).

- [ ] **Step 3: Commit**

```bash
git add branches/gui/gui-themes.css
git commit -m "feat: add keyboard focus-visible states to GUI interactive elements"
```

---

### Task 2: Theme selector swatch redesign

**Files:**
- Modify: `branches/gui/enhanced-index.html:757-785` (theme selector markup)
- Modify: `branches/gui/gui-themes.css` (append new rules)

**Interfaces:**
- Consumes: `[data-theme-option]` attribute already read by `AppearanceManager.bindControls()`
  and `AppearanceManager.applyTheme()` (`branches/gui/appearance.js:71-73, 139-141`) — **do
  not rename or remove this attribute**, the JS wiring depends on it unchanged.
- Produces: a new `.theme-swatch` element/class inside each `.theme-btn`, and a
  `--swatch-primary` / `--swatch-bg` pair of custom properties per theme, both scoped to
  this task only.

- [ ] **Step 1: Insert a swatch span into every theme button**

In `branches/gui/enhanced-index.html`, the theme selector currently reads (lines
760-784):

```html
          <div class="theme-selector">
            <button class="theme-btn active" data-theme-option="dark">Dark</button>
            <button class="theme-btn" data-theme-option="light">Light</button>
            <button class="theme-btn" data-theme-option="neon">Neon</button>
            <button class="theme-btn" data-theme-option="nord">Nord</button>
            <button class="theme-btn" data-theme-option="dracula">Dracula</button>
            <button class="theme-btn" data-theme-option="solarized">Solarized</button>
            <button class="theme-btn" data-theme-option="cyberpunk">Cyberpunk</button>
            <button class="theme-btn" data-theme-option="tokyo-night">Tokyo Night</button>
            <button class="theme-btn" data-theme-option="gruvbox">Gruvbox</button>
            <button class="theme-btn" data-theme-option="catppuccin">Catppuccin</button>
            <button class="theme-btn" data-theme-option="monokai">Monokai</button>
            <button class="theme-btn" data-theme-option="one-dark">One Dark</button>
            <button class="theme-btn" data-theme-option="rose-pine">Rosé Pine</button>
            <button class="theme-btn" data-theme-option="everforest">Everforest</button>
            <button class="theme-btn" data-theme-option="ayu-mirage">Ayu Mirage</button>
            <button class="theme-btn" data-theme-option="paper">Paper</button>
            <button class="theme-btn" data-theme-option="synthwave">Synthwave</button>
            <button class="theme-btn" data-theme-option="kanagawa">Kanagawa</button>
            <button class="theme-btn" data-theme-option="matrix">Matrix</button>
            <button class="theme-btn" data-theme-option="amber-crt">Amber CRT</button>
            <button class="theme-btn" data-theme-option="monochrome">Monochrome</button>
            <button class="theme-btn" data-theme-option="high-contrast">High Contrast</button>
            <button class="theme-btn" data-theme-option="no-color">No Color</button>
          </div>
```

Replace that whole block with (adds a `<span class="theme-swatch"></span>` as the first
child of every button, and `theme-grid` in place of `theme-selector` on the wrapper):

```html
          <div class="theme-selector theme-grid">
            <button class="theme-btn active" data-theme-option="dark"><span class="theme-swatch"></span>Dark</button>
            <button class="theme-btn" data-theme-option="light"><span class="theme-swatch"></span>Light</button>
            <button class="theme-btn" data-theme-option="neon"><span class="theme-swatch"></span>Neon</button>
            <button class="theme-btn" data-theme-option="nord"><span class="theme-swatch"></span>Nord</button>
            <button class="theme-btn" data-theme-option="dracula"><span class="theme-swatch"></span>Dracula</button>
            <button class="theme-btn" data-theme-option="solarized"><span class="theme-swatch"></span>Solarized</button>
            <button class="theme-btn" data-theme-option="cyberpunk"><span class="theme-swatch"></span>Cyberpunk</button>
            <button class="theme-btn" data-theme-option="tokyo-night"><span class="theme-swatch"></span>Tokyo Night</button>
            <button class="theme-btn" data-theme-option="gruvbox"><span class="theme-swatch"></span>Gruvbox</button>
            <button class="theme-btn" data-theme-option="catppuccin"><span class="theme-swatch"></span>Catppuccin</button>
            <button class="theme-btn" data-theme-option="monokai"><span class="theme-swatch"></span>Monokai</button>
            <button class="theme-btn" data-theme-option="one-dark"><span class="theme-swatch"></span>One Dark</button>
            <button class="theme-btn" data-theme-option="rose-pine"><span class="theme-swatch"></span>Rosé Pine</button>
            <button class="theme-btn" data-theme-option="everforest"><span class="theme-swatch"></span>Everforest</button>
            <button class="theme-btn" data-theme-option="ayu-mirage"><span class="theme-swatch"></span>Ayu Mirage</button>
            <button class="theme-btn" data-theme-option="paper"><span class="theme-swatch"></span>Paper</button>
            <button class="theme-btn" data-theme-option="synthwave"><span class="theme-swatch"></span>Synthwave</button>
            <button class="theme-btn" data-theme-option="kanagawa"><span class="theme-swatch"></span>Kanagawa</button>
            <button class="theme-btn" data-theme-option="matrix"><span class="theme-swatch"></span>Matrix</button>
            <button class="theme-btn" data-theme-option="amber-crt"><span class="theme-swatch"></span>Amber CRT</button>
            <button class="theme-btn" data-theme-option="monochrome"><span class="theme-swatch"></span>Monochrome</button>
            <button class="theme-btn" data-theme-option="high-contrast"><span class="theme-swatch"></span>High Contrast</button>
            <button class="theme-btn" data-theme-option="no-color"><span class="theme-swatch"></span>No Color</button>
          </div>
```

- [ ] **Step 2: Add swatch layout + per-theme swatch colors to `gui-themes.css`**

Append to `branches/gui/gui-themes.css`:

```css
/* ========== THEME SWATCH GRID ==========
 * Each swatch shows that theme's own primary/background pairing so users can
 * scan for a look before clicking, rather than clicking blind through 23 labels. */
.theme-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(110px, 1fr));
}

.theme-btn {
  display: flex;
  align-items: center;
  gap: 8px;
}

.theme-swatch {
  flex-shrink: 0;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  border: 1px solid rgba(255, 255, 255, 0.25);
  background: linear-gradient(135deg, var(--swatch-primary, currentColor) 50%, var(--swatch-bg, transparent) 50%);
}

[data-theme-option="dark"] .theme-swatch { --swatch-primary: #1e88e5; --swatch-bg: #1a1a1a; }
[data-theme-option="light"] .theme-swatch { --swatch-primary: #1976d2; --swatch-bg: #fafafa; }
[data-theme-option="neon"] .theme-swatch { --swatch-primary: #00d4ff; --swatch-bg: #0a0e27; }
[data-theme-option="nord"] .theme-swatch { --swatch-primary: #88c0d0; --swatch-bg: #2e3440; }
[data-theme-option="dracula"] .theme-swatch { --swatch-primary: #bd93f9; --swatch-bg: #282a36; }
[data-theme-option="solarized"] .theme-swatch { --swatch-primary: #268bd2; --swatch-bg: #fdf6e3; }
[data-theme-option="cyberpunk"] .theme-swatch { --swatch-primary: #ff006e; --swatch-bg: #0d0221; }
[data-theme-option="tokyo-night"] .theme-swatch { --swatch-primary: #7aa2f7; --swatch-bg: #1a1b26; }
[data-theme-option="gruvbox"] .theme-swatch { --swatch-primary: #d79921; --swatch-bg: #282828; }
[data-theme-option="catppuccin"] .theme-swatch { --swatch-primary: #cba6f7; --swatch-bg: #1e1e2e; }
[data-theme-option="monokai"] .theme-swatch { --swatch-primary: #66d9ef; --swatch-bg: #272822; }
[data-theme-option="one-dark"] .theme-swatch { --swatch-primary: #61afef; --swatch-bg: #282c34; }
[data-theme-option="rose-pine"] .theme-swatch { --swatch-primary: #c4a7e7; --swatch-bg: #191724; }
[data-theme-option="everforest"] .theme-swatch { --swatch-primary: #a7c080; --swatch-bg: #2d353b; }
[data-theme-option="ayu-mirage"] .theme-swatch { --swatch-primary: #ffcc66; --swatch-bg: #1f2430; }
[data-theme-option="paper"] .theme-swatch { --swatch-primary: #3a5a9c; --swatch-bg: #f7f3ea; }
[data-theme-option="synthwave"] .theme-swatch { --swatch-primary: #ff7edb; --swatch-bg: #241b2f; }
[data-theme-option="kanagawa"] .theme-swatch { --swatch-primary: #7e9cd8; --swatch-bg: #1f1f28; }
[data-theme-option="matrix"] .theme-swatch { --swatch-primary: #00b32d; --swatch-bg: #050805; }
[data-theme-option="amber-crt"] .theme-swatch { --swatch-primary: #cc8400; --swatch-bg: #0a0700; }
[data-theme-option="monochrome"] .theme-swatch { --swatch-primary: #8a8a8a; --swatch-bg: #111111; }
[data-theme-option="high-contrast"] .theme-swatch { --swatch-primary: #0090ff; --swatch-bg: #000000; }
[data-theme-option="no-color"] .theme-swatch { --swatch-primary: #ffffff; --swatch-bg: #000000; }
```

Note: these `[data-theme-option="X"]` selectors match the theme **button itself** (the
attribute the button always carries, regardless of which theme is currently active on
`<body>`), so each swatch always shows its own theme's colors — it does not change when
the user switches themes.

- [ ] **Step 3: Verify manually**

Run `npm run start:gui`. Confirm:
- The 23 theme buttons now render as a responsive grid (not a single wrapped flex row),
  each with a small two-tone circular swatch to the left of its label.
- Swatch colors are visibly distinct per theme and match that theme's actual palette
  (e.g., the Matrix swatch is green-on-black, the Paper swatch is blue-on-cream).
- Clicking a theme button still switches the whole app's theme correctly (this exercises
  the untouched `AppearanceManager.setTheme` wiring — confirm it still works since the
  `data-theme-option` attribute and click target are unchanged).
- Resize the window narrower and confirm the grid reflows (fewer columns) without
  overflowing the sidebar.

- [ ] **Step 4: Commit**

```bash
git add branches/gui/enhanced-index.html branches/gui/gui-themes.css
git commit -m "feat: redesign GUI theme selector as swatch grid"
```

---

### Task 3: Header live-status pill

**Files:**
- Modify: `branches/gui/enhanced-index.html:750-753` (header markup)
- Modify: `branches/gui/gui-themes.css` (append new rules)

**Interfaces:**
- Consumes: existing `@keyframes pulse` (`branches/gui/gui-themes.css:1049-1052`) and
  `--success` custom property (per-theme).
- Produces: nothing consumed elsewhere — purely additive header markup.

- [ ] **Step 1: Add the pill to the header markup**

In `branches/gui/enhanced-index.html`, replace:

```html
    <header class="header">
      <h1>⚡ Performance Mode Manager v2.0</h1>
      <p>Advanced system optimization with multiple themes</p>
    </header>
```

with:

```html
    <header class="header">
      <div class="header-title-row">
        <h1>⚡ Performance Mode Manager v2.0</h1>
        <span class="live-pill"><span class="live-dot"></span>Live</span>
      </div>
      <p>Advanced system optimization with multiple themes</p>
    </header>
```

- [ ] **Step 2: Style the pill in `gui-themes.css`**

Append:

```css
/* ========== HEADER LIVE STATUS PILL ========== */
.header-title-row {
  display: flex;
  align-items: center;
  gap: 12px;
}

.live-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 3px 10px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.15);
  color: #fff;
  font-size: 0.7em;
  font-weight: 600;
  letter-spacing: 0.05em;
  text-transform: uppercase;
}

.live-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--success);
  animation: pulse var(--duration-slow) infinite;
}
```

- [ ] **Step 3: Verify manually**

Run `npm run start:gui`. Confirm:
- A small pill reading "Live" with a pulsing green dot appears next to the header title.
- Switch appearance → Effects → Reduced. Confirm the dot's pulse animation stops (handled
  by the existing global `[data-effects="reduced"] * { animation: none !important; }`
  rule — no new code needed for this, just confirm it holds).
- Switch through a couple of themes (e.g. `light`, `cyberpunk`) and confirm the pill
  remains legible (white text on translucent white overlay works because the header
  background is always the theme's `--primary`/`--primary-dark` gradient, which is dark
  enough for white text in every theme — spot-check `light` and `paper` specifically
  since those are the lightest primaries).

- [ ] **Step 4: Commit**

```bash
git add branches/gui/enhanced-index.html branches/gui/gui-themes.css
git commit -m "feat: add live-status pill to GUI header"
```

---

### Task 4: Sidebar stats-panel card consistency

**Files:**
- Modify: `branches/gui/gui-themes.css:752-777` (`.stat` and related rules)

**Interfaces:**
- Consumes: nothing new.
- Produces: nothing consumed elsewhere.

- [ ] **Step 1: Update the `.stat` rule**

In `branches/gui/gui-themes.css`, the current rule (lines 752-761):

```css
.stat {
  margin-bottom: var(--space-md);
}

.stat label {
  display: block;
  font-size: 0.8em;
  color: var(--text-secondary);
  margin-bottom: 4px;
}
```

Replace with:

```css
.stat {
  margin-bottom: var(--space-sm);
  padding: var(--space-sm);
  border-radius: var(--radius-sm);
  background: var(--bg-tertiary);
  border: 1px solid var(--border);
  transition: border-color var(--duration-normal), box-shadow var(--duration-normal);
}

.stat:hover {
  border-color: var(--primary);
  box-shadow: 0 2px 8px var(--shadow);
}

.stat label {
  display: block;
  font-size: 0.8em;
  color: var(--text-secondary);
  margin-bottom: 4px;
}
```

- [ ] **Step 2: Verify manually**

Run `npm run start:gui`. Confirm:
- Each of the five sidebar stat rows (CPU, RAM, GPU, Power, Temp) now renders with a
  subtle card background and border, matching the visual weight of `.stat-card` used
  elsewhere (System Monitor tab).
- Hovering a stat row shows a border/shadow highlight, consistent with `.stat-card:hover`
  (`branches/gui/gui-themes.css:807-810`).
- Switch to Density → Compact and Density → Spacious (sidebar → Appearance) and confirm
  the cards still look correct at both paddings (no overflow, no cramped text).
- Switch Effects → Reduced and confirm the hover shadow/transition is suppressed (handled
  by the existing reduced-motion rule at `gui-themes.css:591-596` — verify it applies,
  since that rule already lists `.stat-card:hover` but not `.stat:hover`; if the shadow
  still appears under Reduced, add `.stat:hover` to the selector list at
  `gui-themes.css:591-596` and re-verify).

- [ ] **Step 3: Commit**

```bash
git add branches/gui/gui-themes.css
git commit -m "feat: align sidebar stat rows with card visual language"
```

---

### Task 5: Tab underline motion

**Files:**
- Modify: `branches/gui/enhanced-index.html:891-897` (tabs markup)
- Modify: `branches/gui/gui-themes.css:959-985` (`.tabs` / `.tab-btn` rules)
- Modify: `branches/gui/gui-renderer.js:94-100` (`switchTab`) and `:28-44` (constructor)

**Interfaces:**
- Consumes: `GUIRenderer.switchTab(tab, target)` (existing method, signature unchanged).
- Produces: `GUIRenderer.updateTabIndicator(target)` — a new private helper method other
  tasks do not need, but keep the name exact since it's referenced in two places within
  this same task (constructor + `switchTab`).

- [ ] **Step 1: Add the indicator element to the tabs markup**

In `branches/gui/enhanced-index.html`, replace:

```html
        <div class="tabs">
          <button class="tab-btn active" data-tab="services">Services</button>
          <button class="tab-btn" data-tab="processes">Processes</button>
          <button class="tab-btn" data-tab="monitor">System Monitor</button>
          <button class="tab-btn" data-tab="modes">Modes & Custom</button>
          <button class="tab-btn" data-tab="info">Info</button>
        </div>
```

with:

```html
        <div class="tabs" id="tabs">
          <button class="tab-btn active" data-tab="services">Services</button>
          <button class="tab-btn" data-tab="processes">Processes</button>
          <button class="tab-btn" data-tab="monitor">System Monitor</button>
          <button class="tab-btn" data-tab="modes">Modes & Custom</button>
          <button class="tab-btn" data-tab="info">Info</button>
          <span class="tab-indicator" id="tab-indicator"></span>
        </div>
```

- [ ] **Step 2: Update `.tabs` / `.tab-btn.active` CSS**

In `branches/gui/gui-themes.css`, the current rule (lines 959-985) reads:

```css
.tabs {
  display: flex;
  gap: 4px;
  border-bottom: 1px solid var(--border);
  margin-bottom: var(--space-lg);
}

.tab-btn {
  color: var(--text-secondary);
  background: transparent;
  border: none;
  border-bottom: 2px solid transparent;
  padding: 10px 16px;
  font-weight: 500;
  transition: all var(--duration-normal);
}

.tab-btn:hover {
  color: var(--text-primary);
  border-bottom-color: var(--primary);
}

.tab-btn.active {
  color: var(--primary-light);
  border-bottom-color: var(--primary-light);
  box-shadow: 0 2px 8px var(--shadow);
}
```

Replace with:

```css
.tabs {
  position: relative;
  display: flex;
  gap: 4px;
  border-bottom: 1px solid var(--border);
  margin-bottom: var(--space-lg);
}

.tab-btn {
  color: var(--text-secondary);
  background: transparent;
  border: none;
  border-bottom: 2px solid transparent;
  padding: 10px 16px;
  font-weight: 500;
  transition: all var(--duration-normal);
}

.tab-btn:hover {
  color: var(--text-primary);
  border-bottom-color: var(--primary);
}

.tab-btn.active {
  color: var(--primary-light);
  border-bottom-color: transparent;
  box-shadow: 0 2px 8px var(--shadow);
}

.tab-indicator {
  position: absolute;
  bottom: -1px;
  left: 0;
  height: 2px;
  background: var(--primary-light);
  transition: transform var(--duration-normal), width var(--duration-normal);
  pointer-events: none;
}
```

- [ ] **Step 3: Add `updateTabIndicator` and wire it into `switchTab` + startup**

In `branches/gui/gui-renderer.js`, the current `switchTab` (lines 94-100) reads:

```js
  switchTab(tab, target) {
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.tab-content').forEach(tc => tc.classList.remove('active'));
    target.classList.add('active');
    document.getElementById(tab).classList.add('active');
    if (tab === 'monitor') this.refreshMonitor();
  }
```

Replace with:

```js
  switchTab(tab, target) {
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.tab-content').forEach(tc => tc.classList.remove('active'));
    target.classList.add('active');
    document.getElementById(tab).classList.add('active');
    this.updateTabIndicator(target);
    if (tab === 'monitor') this.refreshMonitor();
  }

  updateTabIndicator(target) {
    const indicator = document.getElementById('tab-indicator');
    const tabs = document.getElementById('tabs');
    if (!indicator || !tabs || !target) return;
    const tabsRect = tabs.getBoundingClientRect();
    const targetRect = target.getBoundingClientRect();
    indicator.style.width = `${targetRect.width}px`;
    indicator.style.transform = `translateX(${targetRect.left - tabsRect.left}px)`;
  }
```

Then, in the constructor (lines 40-44), the current code:

```js
    this.appearance.init();
    this.monitor.mount();
    this.setupEventListeners();
    this.reloadData();
```

Replace with:

```js
    this.appearance.init();
    this.monitor.mount();
    this.setupEventListeners();
    this.updateTabIndicator(document.querySelector('.tab-btn.active'));
    this.reloadData();
```

- [ ] **Step 4: Verify manually**

Run `npm run start:gui`. Confirm:
- On load, the indicator bar sits under the "Services" tab (the default active tab)
  without needing a click first.
- Clicking each tab (Processes, System Monitor, Modes & Custom, Info, back to Services)
  slides the indicator smoothly to the newly active tab, matching its width and position.
- Resize the window while on a non-first tab and confirm the indicator doesn't visually
  drift out of alignment (if it does, that's expected on resize until the next tab click —
  acceptable for this pass; do not add a resize listener, that's out of scope).
- Switch Effects → Reduced and confirm the indicator still jumps to the correct tab
  instantly (no slide animation) rather than disappearing or misplacing — this exercises
  the existing `[data-effects="reduced"] * { transition: none !important; }` rule against
  the new `.tab-indicator` transition.

- [ ] **Step 5: Commit**

```bash
git add branches/gui/enhanced-index.html branches/gui/gui-themes.css branches/gui/gui-renderer.js
git commit -m "feat: animate GUI tab underline indicator"
```

---

### Task 6: Notification icons + stacking

**Files:**
- Modify: `branches/gui/enhanced-index.html` (add a notification-stack container to the
  body, and update the inline `.notification` styles in the `<style>` block)
- Modify: `branches/gui/gui-renderer.js:314-321` (`showNotification`)

**Interfaces:**
- Consumes: `GUIRenderer.showNotification(message, type = 'info')` (existing signature,
  unchanged — callers throughout `gui-renderer.js` at lines 215, 274, 288, 765, 774 keep
  working without modification).
- Produces: nothing consumed by other tasks.

- [ ] **Step 1: Add a notification-stack container**

In `branches/gui/enhanced-index.html`, find the closing of `.container` near the end of
the body:

```html
    </div>
  </div>

  <script type="module" src="gui-renderer.js"></script>
</body>
</html>
```

Replace with:

```html
    </div>
  </div>

  <div id="notification-stack" class="notification-stack"></div>

  <script type="module" src="gui-renderer.js"></script>
</body>
</html>
```

- [ ] **Step 2: Update the inline notification CSS**

In `branches/gui/enhanced-index.html`'s inline `<style>` block, the current rules read:

```css
    .notification {
      position: fixed;
      top: 20px;
      right: 20px;
      padding: 16px 24px;
      background: var(--bg-secondary);
      border: 2px solid var(--border);
      border-radius: 8px;
      color: var(--text-primary);
      box-shadow: 0 4px 12px var(--shadow);
      animation: slideIn 0.3s ease-out;
      z-index: 1000;
    }

    .notification-success {
      border-color: var(--success);
      background: var(--success-tint);
      color: var(--success);
    }

    .notification-error {
      border-color: var(--danger);
      background: var(--danger-tint);
      color: var(--danger);
    }

    .notification-info {
      border-color: var(--primary);
      background: var(--bg-secondary);
      color: var(--text-primary);
    }
```

Replace with:

```css
    .notification-stack {
      position: fixed;
      top: 20px;
      right: 20px;
      z-index: 1000;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }

    .notification {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 16px 24px;
      background: var(--bg-secondary);
      border: 2px solid var(--border);
      border-radius: 8px;
      color: var(--text-primary);
      box-shadow: 0 4px 12px var(--shadow);
      animation: slideIn 0.3s ease-out;
    }

    .notification::before {
      font-weight: 700;
    }

    .notification-success {
      border-color: var(--success);
      background: var(--success-tint);
      color: var(--success);
    }

    .notification-success::before {
      content: "✓";
    }

    .notification-error {
      border-color: var(--danger);
      background: var(--danger-tint);
      color: var(--danger);
    }

    .notification-error::before {
      content: "✕";
    }

    .notification-info {
      border-color: var(--primary);
      background: var(--bg-secondary);
      color: var(--text-primary);
    }

    .notification-info::before {
      content: "ℹ";
    }
```

- [ ] **Step 3: Append notifications into the stack container**

In `branches/gui/gui-renderer.js`, the current `showNotification` (lines 314-321) reads:

```js
  showNotification(message, type = 'info') {
    const notification = document.createElement('div');
    notification.className = `notification notification-${type}`;
    notification.textContent = message;
    document.body.appendChild(notification);

    setTimeout(() => notification.remove(), 3000);
  }
```

Replace with:

```js
  showNotification(message, type = 'info') {
    const stack = document.getElementById('notification-stack');
    if (!stack) return;
    const notification = document.createElement('div');
    notification.className = `notification notification-${type}`;
    notification.textContent = message;
    stack.appendChild(notification);

    setTimeout(() => notification.remove(), 3000);
  }
```

- [ ] **Step 4: Verify manually**

Run `npm run start:gui`. Confirm:
- Triggering a single notification (e.g. click a profile button, or stop/start a safe
  service) shows the toast in the top-right with the correct icon for its type (✓ for
  success, ✕ for error, ℹ for info) rendered before the message text.
- Trigger two notifications in quick succession (e.g. click two different profile buttons
  within a couple seconds) and confirm they stack vertically with a gap, instead of
  overlapping at the same position.
- Switch Effects → Reduced and confirm the slide-in animation is suppressed (existing
  global rule) but the notification still appears and stacks correctly.
- Open DevTools console and confirm no errors were logged when notifications fired.

- [ ] **Step 5: Commit**

```bash
git add branches/gui/enhanced-index.html branches/gui/gui-renderer.js
git commit -m "feat: add icons and stacking to GUI notifications"
```

---

## Final Verification

- [ ] **Full manual pass**

Run `npm run start:gui` one more time and walk through all six changes together in one
session: tab through the whole UI with keyboard, switch themes via the new swatch grid,
observe the header pill, hover the sidebar stats, click through tabs, and fire a couple of
notifications. Confirm nothing regressed relative to the pre-change screenshots you'd
expect from `git log -p` on `branches/gui/`.

- [ ] **Diff review**

```bash
git diff main -- branches/gui/
```

Confirm the diff touches only `enhanced-index.html`, `gui-themes.css`, and
`gui-renderer.js` inside `branches/gui/`, and nothing under `branches/tui/` or
`branches/shared/`.
