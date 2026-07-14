# Three-Layer Architecture — GUI Integration (Plan 3 of 3) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Migrate `branches/gui/` off `system-controller.js` onto the three
new layers, add a Diagnostics tab, and — as the final task — delete
`branches/shared/system-controller.js` now that nothing references it.

**Architecture:** The GUI's IPC surface (`window.api.X` in the renderer,
`ipcMain.handle('X', ...)` in the main process) keeps every existing channel
name exactly as-is — only what `main.js` dispatches each channel *to*
changes (from `systemController[method]` to `monitor[method]` or
`tuning[method]`, split by which layer owns it). That means
`gui-renderer.js`'s *existing* `window.api.getServices()` /
`.stopService()` / etc. call sites need **no changes at all** — only the two
`applyProfile` call sites change, to also pass the profile key through (the
same thing Plan 2 did for the TUI, and for the same reason: it's what makes
`TuningService.currentProfileKey` — and therefore the profile-drift
diagnosis rule — work). Two new channels (`getDiagnosticFindings`,
`applyDiagnosisFix`) are added for the new tab. The Diagnostics tab itself is
a new `gui-diagnostics.js` module, matching the existing one-module-per-tab
pattern (`gui-monitor.js`, `gui-processes.js`), and reuses existing CSS
classes (`.service-item`, `.impact-indicator`, `.action-btn`, `.custom-empty`)
rather than adding new styles.

**Tech Stack:** Same as Plans 1-2 — vanilla ES modules, no new dependencies.
Electron requires a display this sandboxed environment doesn't have, so this
plan's verification is: `node --check` on every JS file, structural `grep`
checks on the HTML, and a documented manual checklist (matching
`ARCHITECTURE.md`'s existing "Manual Testing Checklist" / "Enable dev tools"
approach) for the parts that need a real Electron window — run `npm start`
and walk the checklist before considering this plan done.

## Global Constraints

- Work only inside `branched-performance-mode-manager/`. Never edit anything
  under `git/`.
- No new npm dependencies.
- Depends on Plan 1 (`monitor`/`tuning`/`diagnosis` singletons exist) and
  Plan 2 (confirms the pattern works end-to-end in the TUI first).
- Do not add new CSS unless something genuinely has no existing equivalent —
  reuse `.service-item`, `.impact-indicator.impact-{low,medium,high}`,
  `.action-btn`, `.custom-empty`, `.loading` for the Diagnostics tab.
- `branches/shared/system-controller.js` is deleted only in this plan's
  final task, and only after confirming (via `grep`) that nothing else
  imports it — TUI no longer does after Plan 2; this plan's Task 1 removes
  the GUI's last reference.

---

## Task 1: Migrate the GUI's IPC layer off `system-controller.js`

**Files:**
- Modify: `branches/gui/main.js`
- Modify: `branches/gui/preload.cjs`

**Interfaces:**
- Consumes: `monitor`, `tuning`, `diagnosis` default exports (Plan 1).
- Produces: two new IPC channels, `getDiagnosticFindings` and
  `applyDiagnosisFix`, that Task 2/3's `gui-diagnostics.js` will call via
  `window.api.getDiagnosticFindings()` / `window.api.applyDiagnosisFix(id)`.

- [ ] **Step 1: Rewrite `main.js`'s IPC dispatch**

Current `branches/gui/main.js`:
```js
import { app, BrowserWindow, Menu, ipcMain } from 'electron';
import { fileURLToPath } from 'url';
import path from 'path';
import systemController from '../shared/system-controller.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const IPC_METHODS = [
  'getServices',
  'getProcesses',
  'getSystemStats',
  'getExtendedStats',
  'stopService',
  'startService',
  'killProcess',
  'applyProfile',
  'setCPUGovernor',
  'setSwappiness',
  'setTurboBoost'
];

for (const method of IPC_METHODS) {
  ipcMain.handle(method, (event, ...args) => systemController[method](...args));
}
```

Change the import and the dispatch block to:
```js
import { app, BrowserWindow, Menu, ipcMain } from 'electron';
import { fileURLToPath } from 'url';
import path from 'path';
import monitor from '../shared/monitoring/monitor-service.js';
import tuning from '../shared/tuning/tuning-service.js';
import diagnosis from '../shared/diagnosis/diagnosis-service.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const MONITOR_METHODS = ['getServices', 'getProcesses', 'getSystemStats', 'getExtendedStats'];
const TUNING_METHODS = [
  'stopService', 'startService', 'killProcess', 'applyProfile',
  'setCPUGovernor', 'setSwappiness', 'setTurboBoost'
];

for (const method of MONITOR_METHODS) {
  ipcMain.handle(method, (event, ...args) => monitor[method](...args));
}
for (const method of TUNING_METHODS) {
  ipcMain.handle(method, (event, ...args) => tuning[method](...args));
}
ipcMain.handle('getDiagnosticFindings', () => diagnosis.getFindings());
ipcMain.handle('applyDiagnosisFix', (event, findingId) => diagnosis.applyFix(findingId));
```
(Everything below this block — `createWindow`, the `app.on(...)` handlers —
is unchanged.)

- [ ] **Step 2: Add the two new bridge methods to `preload.cjs`**

Current `branches/gui/preload.cjs` `contextBridge.exposeInMainWorld` call:
```js
contextBridge.exposeInMainWorld('api', {
  getServices: bridgeMethod('getServices'),
  getProcesses: bridgeMethod('getProcesses'),
  getSystemStats: bridgeMethod('getSystemStats'),
  getExtendedStats: bridgeMethod('getExtendedStats'),
  stopService: bridgeMethod('stopService'),
  startService: bridgeMethod('startService'),
  killProcess: bridgeMethod('killProcess'),
  applyProfile: bridgeMethod('applyProfile'),
  setCPUGovernor: bridgeMethod('setCPUGovernor'),
  setSwappiness: bridgeMethod('setSwappiness'),
  setTurboBoost: bridgeMethod('setTurboBoost'),
```
Add two lines after `setTurboBoost: bridgeMethod('setTurboBoost'),`:
```js
  setTurboBoost: bridgeMethod('setTurboBoost'),
  getDiagnosticFindings: bridgeMethod('getDiagnosticFindings'),
  applyDiagnosisFix: bridgeMethod('applyDiagnosisFix'),
```
(The rest of the file — `setZoomFactor`, `getZoomFactor` — is unchanged.
`bridgeMethod` already forwards `(...args)`, so `applyProfile`'s existing
bridge method needs no change to support the second `profileKey` argument
Task 3 will start passing.)

- [ ] **Step 3: Verify**

Run:
```bash
cd /home/robertsrff/performance-mode-manager/branched-performance-mode-manager
grep -n "systemController" branches/gui/main.js
node --check branches/gui/main.js
node --check branches/gui/preload.cjs
```
Expected: `grep` prints nothing, both `node --check` calls are silent.

Since `preload.cjs` is CommonJS (`require`), also confirm it still loads under Node's CJS loader:
```bash
node -e "require('/home/robertsrff/performance-mode-manager/branched-performance-mode-manager/branches/gui/preload.cjs')" 2>&1 | head -5
```
Expected: it will throw on `require('electron')` (electron isn't a real
module outside an Electron process) — that's fine and expected; the point of
this check is confirming it fails at the `require('electron')` line and not
at a syntax or earlier logic error. Look for
`Cannot find module 'electron'` in the output, not a `SyntaxError`.

- [ ] **Step 4: Commit**

```bash
cd /home/robertsrff/performance-mode-manager/branched-performance-mode-manager
git add branches/gui/main.js branches/gui/preload.cjs
git commit -m "refactor: migrate GUI IPC layer off system-controller.js, add diagnosis channels"
```

---

## Task 2: Create `gui-diagnostics.js`

**Files:**
- Create: `branches/gui/gui-diagnostics.js`

**Interfaces:**
- Produces: `DiagnosticsView` class with `constructor({ getFindings, onApplyFix })`,
  `mount()`, `async refresh()`. Matches the shape of `MonitorView` in
  `gui-monitor.js` closely enough to read consistently, but without its
  settings/persistence machinery — findings have no user-configurable
  display options.
- Consumes: `escapeHtml` from `./gui-dom.js` (existing).

- [ ] **Step 1: Write the file**

```js
// The GUI's Diagnostics panel: fetches findings from the Diagnosis layer and
// renders them with severity badges and an "Apply fix" button. Reuses the
// Services tab's existing card markup/classes (impact-indicator,
// service-item, action-btn) instead of introducing new styles, and follows
// the same per-tab module shape as gui-monitor.js / gui-processes.js.
import { escapeHtml } from './gui-dom.js';

// Reuses the impact-indicator CSS classes (impact-low/medium/high) that
// already exist for the Services tab's Low/Medium/High badges.
const SEVERITY_LABELS = { critical: 'High', warning: 'Medium', info: 'Low' };

export class DiagnosticsView {
  constructor({ getFindings, onApplyFix }) {
    this.getFindings = getFindings;
    this.onApplyFix = onApplyFix;
    this.root = null;
    this.findings = [];
  }

  mount() {
    this.root = document.getElementById('diagnostics-content');
    if (!this.root) return;
    this.root.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-apply-fix]');
      if (!btn) return;
      this.onApplyFix(btn.dataset.applyFix);
    });
  }

  async refresh() {
    if (!this.root) return;
    this.root.innerHTML = '<div class="loading">Checking system…</div>';
    try {
      this.findings = await this.getFindings();
    } catch (e) {
      this.root.innerHTML = '<div class="loading">Failed to run diagnostics.</div>';
      return;
    }
    this.render();
  }

  render() {
    if (!this.root) return;
    if (this.findings.length === 0) {
      this.root.innerHTML = '<p class="custom-empty">No issues detected.</p>';
      return;
    }
    this.root.innerHTML = this.findings.map(finding => {
      const severityLabel = SEVERITY_LABELS[finding.severity] || finding.severity;
      const fixButton = finding.suggestedFix
        ? `<div class="service-item-actions">
             <button type="button" class="action-btn" data-apply-fix="${escapeHtml(finding.id)}">${escapeHtml(finding.suggestedFix.label)}</button>
           </div>`
        : '';
      return `
        <div class="service-item${finding.severity === 'critical' ? ' service-item-caution' : ''}">
          <div class="service-item-header">
            <div class="item-info">
              <span class="item-name">
                ${escapeHtml(finding.title)}
                <span class="impact-indicator impact-${severityLabel.toLowerCase()}">${escapeHtml(severityLabel)}</span>
              </span>
              <span class="item-description">${escapeHtml(finding.detail)}</span>
            </div>
            ${fixButton}
          </div>
        </div>
      `;
    }).join('');
  }
}
```

- [ ] **Step 2: Syntax check**

Run:
```bash
node --check /home/robertsrff/performance-mode-manager/branched-performance-mode-manager/branches/gui/gui-diagnostics.js
```
Expected: silent success. (This file references `document`, so it can't be
smoke-run under plain Node the way Plan 1's shared-layer files were — syntax
checking plus the manual checklist in Task 4 is the verification path here,
same as every other GUI-side file in this codebase.)

- [ ] **Step 3: Commit**

```bash
cd /home/robertsrff/performance-mode-manager/branched-performance-mode-manager
git add branches/gui/gui-diagnostics.js
git commit -m "feat: add gui-diagnostics.js (DiagnosticsView)"
```

---

## Task 3: Add the Diagnostics tab and wire it into `gui-renderer.js`

**Files:**
- Modify: `branches/gui/enhanced-index.html`
- Modify: `branches/gui/gui-renderer.js`

**Interfaces:**
- Consumes: `DiagnosticsView` from `./gui-diagnostics.js` (Task 2),
  `window.api.getDiagnosticFindings()` / `window.api.applyDiagnosisFix(id)`
  (Task 1).

- [ ] **Step 1: Add the tab button**

In `branches/gui/enhanced-index.html`, change:
```html
        <div class="tabs">
          <button class="tab-btn active" data-tab="services">Services</button>
          <button class="tab-btn" data-tab="processes">Processes</button>
          <button class="tab-btn" data-tab="monitor">System Monitor</button>
          <button class="tab-btn" data-tab="modes">Modes & Custom</button>
          <button class="tab-btn" data-tab="info">Info</button>
        </div>
```
to:
```html
        <div class="tabs">
          <button class="tab-btn active" data-tab="services">Services</button>
          <button class="tab-btn" data-tab="processes">Processes</button>
          <button class="tab-btn" data-tab="monitor">System Monitor</button>
          <button class="tab-btn" data-tab="modes">Modes & Custom</button>
          <button class="tab-btn" data-tab="diagnostics">Diagnostics</button>
          <button class="tab-btn" data-tab="info">Info</button>
        </div>
```

- [ ] **Step 2: Add the tab content panel**

In the same file, change:
```html
        <!-- Info Tab -->
        <div id="info" class="tab-content">
```
to:
```html
        <!-- Diagnostics Tab -->
        <div id="diagnostics" class="tab-content">
          <h2>Diagnostics</h2>
          <p class="monitor-hint">Checks for conflicting power tools, profile drift, thermal warnings, and more.</p>
          <div class="diagnostics-list" id="diagnostics-content">
            <div class="loading">Checking system…</div>
          </div>
        </div>

        <!-- Info Tab -->
        <div id="info" class="tab-content">
```

- [ ] **Step 3: Wire up `gui-renderer.js` — import and constructor**

Change:
```js
import { PROFILES, SAFE_SERVICES, PROFILES_REQUIRING_CONFIRMATION } from '../shared/tuning/core-profiles.js';
import { DEFAULT_PROCESS_VIEW, PROCESS_VIEW_IDS } from '../shared/process-views.js';
import { AppearanceManager } from './appearance.js';
import { MonitorView } from './gui-monitor.js';
import { renderProcessPanel, renderProcessModes } from './gui-processes.js';
import { escapeHtml } from './gui-dom.js';
```
to:
```js
import { PROFILES, SAFE_SERVICES, PROFILES_REQUIRING_CONFIRMATION } from '../shared/tuning/core-profiles.js';
import { DEFAULT_PROCESS_VIEW, PROCESS_VIEW_IDS } from '../shared/process-views.js';
import { AppearanceManager } from './appearance.js';
import { MonitorView } from './gui-monitor.js';
import { DiagnosticsView } from './gui-diagnostics.js';
import { renderProcessPanel, renderProcessModes } from './gui-processes.js';
import { escapeHtml } from './gui-dom.js';
```

Change the constructor:
```js
    this.monitor = new MonitorView({
      getStats: () => window.api.getExtendedStats(),
      onKill: (pid) => this.killProcessById(pid),
      onProcessViewChange: (viewId) => this.syncProcessView(viewId, { skipMonitor: true })
    });
    this.appearance.init();
    this.monitor.mount();
    this.setupEventListeners();
    this.reloadData();
  }
```
to:
```js
    this.monitor = new MonitorView({
      getStats: () => window.api.getExtendedStats(),
      onKill: (pid) => this.killProcessById(pid),
      onProcessViewChange: (viewId) => this.syncProcessView(viewId, { skipMonitor: true })
    });
    this.diagnostics = new DiagnosticsView({
      getFindings: () => window.api.getDiagnosticFindings(),
      onApplyFix: (findingId) => this.applyDiagnosisFix(findingId)
    });
    this.appearance.init();
    this.monitor.mount();
    this.diagnostics.mount();
    this.setupEventListeners();
    this.reloadData();
  }
```

- [ ] **Step 4: Wire up tab switching**

Change:
```js
  switchTab(tab, target) {
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.tab-content').forEach(tc => tc.classList.remove('active'));
    target.classList.add('active');
    document.getElementById(tab).classList.add('active');
    if (tab === 'monitor') this.refreshMonitor();
  }

  refreshMonitor() {
    return this.monitor.refresh();
  }
```
to:
```js
  switchTab(tab, target) {
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.tab-content').forEach(tc => tc.classList.remove('active'));
    target.classList.add('active');
    document.getElementById(tab).classList.add('active');
    if (tab === 'monitor') this.refreshMonitor();
    if (tab === 'diagnostics') this.refreshDiagnostics();
  }

  refreshMonitor() {
    return this.monitor.refresh();
  }

  refreshDiagnostics() {
    return this.diagnostics.refresh();
  }

  async applyDiagnosisFix(findingId) {
    const result = await window.api.applyDiagnosisFix(findingId);
    this.showNotification(
      result.success ? 'Fix applied' : `Failed: ${result.error}`,
      result.success ? 'success' : 'error'
    );
    await this.diagnostics.refresh();
    await this.reloadData();
  }
```

- [ ] **Step 5: Pass the profile key through both `applyProfile` call sites**

Change (in `applyProfile(profileKey)`):
```js
    const result = await window.api.applyProfile(profile);
```
to:
```js
    const result = await window.api.applyProfile(profile, profileKey);
```

Change (in `applyCustomConfig()`):
```js
    const result = await window.api.applyProfile(customProfile);
```
to:
```js
    const result = await window.api.applyProfile(customProfile, 'custom');
```

- [ ] **Step 6: Verify**

Run:
```bash
cd /home/robertsrff/performance-mode-manager/branched-performance-mode-manager
node --check branches/gui/gui-renderer.js
grep -c 'data-tab="diagnostics"' branches/gui/enhanced-index.html
grep -c 'id="diagnostics"' branches/gui/enhanced-index.html
grep -c 'id="diagnostics-content"' branches/gui/enhanced-index.html
```
Expected: `node --check` silent; each `grep -c` prints `1`.

- [ ] **Step 7: Commit**

```bash
cd /home/robertsrff/performance-mode-manager/branched-performance-mode-manager
git add branches/gui/enhanced-index.html branches/gui/gui-renderer.js
git commit -m "feat: add GUI Diagnostics tab"
```

---

## Task 4: Manual verification, then delete `system-controller.js`

This is the point where every consumer of `system-controller.js` has been
migrated (TUI in Plan 2, GUI in this plan's Tasks 1-3), so it's safe to
delete. Do the manual GUI checklist **first** — deleting the file first and
discovering a missed reference via a launch failure is a worse debugging
experience than catching it with `npm start` while the file still exists as
a fallback to diff against.

**Files:**
- Delete: `branches/shared/system-controller.js`

- [ ] **Step 1: Manual GUI verification checklist**

Run the GUI (requires a display — this is a step for you to run and
observe, not for a sandboxed agent):
```bash
cd /home/robertsrff/performance-mode-manager/branched-performance-mode-manager
npm run start:gui
```
Walk this checklist:
- [ ] App launches without errors (check the terminal and DevTools console —
      View → Toggle Dev Tools)
- [ ] Services tab loads and shows real services
- [ ] Processes tab loads and shows real processes
- [ ] System Monitor tab still works (unchanged by this plan, but confirms
      `getExtendedStats` still flows correctly through the new dispatch)
- [ ] Click a profile button (e.g. Balanced) — applies without error, shows
      a success notification
- [ ] Open the new **Diagnostics** tab — it loads findings (or shows "No
      issues detected.") without a stuck "Checking system…" spinner
- [ ] If any finding shows a fix button, clicking it shows a
      success/failure notification and the findings list refreshes
- [ ] No errors in the DevTools console during any of the above

If anything in this checklist fails, stop and fix it before proceeding to
Step 2 — do not delete `system-controller.js` with a known-broken GUI.

- [ ] **Step 2: Confirm nothing references `system-controller.js` anymore**

Run:
```bash
cd /home/robertsrff/performance-mode-manager/branched-performance-mode-manager
grep -rln "system-controller" branches/
```
Expected: prints only `branches/shared/system-controller.js` itself (the
file defining itself doesn't count as an external reference) — no other file
should appear. If anything else appears, stop and migrate that reference
before continuing.

- [ ] **Step 3: Delete the file**

```bash
cd /home/robertsrff/performance-mode-manager/branched-performance-mode-manager
git rm branches/shared/system-controller.js
```

- [ ] **Step 4: Final full-tree sanity check**

Run:
```bash
cd /home/robertsrff/performance-mode-manager/branched-performance-mode-manager
node --check branches/gui/main.js
node --check branches/tui/tui-app.js
timeout 3 node branches/tui/tui-app.js < /dev/null > /tmp/final-tui-check.txt 2>&1; echo "TUI exit code: $?"
grep -c "System data loaded" /tmp/final-tui-check.txt
find branches/shared -name "*.js" | xargs -I{} node --check {}
echo "ALL FILES SYNTAX-VALID"
```
Expected: both `node --check` calls silent, TUI exit code `0`, the `grep -c`
count `>= 1`, and the loop over every file under `branches/shared` prints no
errors before `ALL FILES SYNTAX-VALID`.

- [ ] **Step 5: Commit**

```bash
cd /home/robertsrff/performance-mode-manager/branched-performance-mode-manager
git add -A
git status
git commit -m "refactor: delete system-controller.js — fully replaced by monitoring/tuning/diagnosis layers"
```

---

## Done

At this point `branches/shared/` contains only the three-layer structure
(`monitoring/`, `tuning/`, `diagnosis/`, plus the pre-existing
`format.js`/`monitor-config.js`/`monitor-styles.js`/`process-views.js`,
which were never part of `system-controller.js`). Both the TUI and GUI have
a Diagnostics surface backed by the same shared rule engine. This closes out
all three plans from the approved design spec
(`docs/superpowers/specs/2026-07-14-three-layer-architecture-design.md`).
