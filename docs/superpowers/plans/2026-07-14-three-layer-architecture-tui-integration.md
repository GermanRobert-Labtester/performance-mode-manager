# Three-Layer Architecture — TUI Integration (Plan 2 of 3) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Migrate `branches/tui/tui-app.js` off `system-controller.js` onto the
three new layers (`monitor`/`tuning`/`diagnosis` from Plan 1), and add a new
Diagnostics screen (`g` key) that lists findings and lets the user apply a
suggested fix.

**Architecture:** All read calls (`getServices`, `getProcesses`,
`getSystemStats`, `getExtendedStats`) switch from `systemController.X` to
`monitor.X`. All mutating calls (`applyProfile`) switch to `tuning.X`, and
now pass the profile key through so `TuningService.currentProfileKey` is set
— which is what makes the Diagnosis layer's profile-drift rule work at all.
The new Diagnostics screen follows the same `ask()`-loop pattern already used
by `showCustomMode()`/`showThemeSettings()` — no raw-mode keyboard handling
needed (that's only used by the System Monitor screen for its live redraw).

**Tech Stack:** Same as Plan 1 — vanilla ES modules, no new dependencies, no
test framework. Verification is manual smoke-testing via piped stdin (the
TUI's `readline` interface accepts piped input line-by-line, so a scripted
keystroke sequence can drive it non-interactively for verification) plus a
`node --check` syntax pass.

## Global Constraints

- Work only inside `branched-performance-mode-manager/`. Never edit anything
  under `git/`.
- No new npm dependencies.
- Depends on Plan 1 being complete: `branches/shared/monitoring/monitor-service.js`,
  `branches/shared/tuning/tuning-service.js`, `branches/shared/diagnosis/diagnosis-service.js`
  must already exist and export default singletons (`monitor`, `tuning`,
  `diagnosis` respectively).
- Do not touch `branches/gui/` in this plan — that's Plan 3.
- Do not delete `branches/shared/system-controller.js` in this plan — GUI
  still depends on it until Plan 3 migrates it. Deletion happens at the end
  of Plan 3.
- Preserve all existing TUI behavior (profiles, themes, System Monitor,
  Custom Mode, keybindings) exactly. This plan only changes which module
  backs each call, plus adds the new Diagnostics screen.

---

## Task 1: Migrate `tui-app.js` off `system-controller.js`

**Files:**
- Modify: `branches/tui/tui-app.js:4` (import)
- Modify: `branches/tui/tui-app.js:226-228` (`loadData`)
- Modify: `branches/tui/tui-app.js:238` (`startStatsLoop`)
- Modify: `branches/tui/tui-app.js:662` (`applyProfile`)
- Modify: `branches/tui/tui-app.js:1003` (`showSystemMonitor`'s `fetchStats`)
- Modify: `branches/tui/tui-app.js:1227` (`applyCustom`)

**Interfaces:**
- Consumes: `monitor` default export from `../shared/monitoring/monitor-service.js`,
  `tuning` default export from `../shared/tuning/tuning-service.js`, and
  `diagnosis` default export from `../shared/diagnosis/diagnosis-service.js`
  (the last is unused until Task 2, but imported here so both tasks' diffs
  stay focused on what they touch).

- [ ] **Step 1: Replace the import**

In `branches/tui/tui-app.js`, change line 4 from:
```js
import systemController from '../shared/system-controller.js';
```
to:
```js
import monitor from '../shared/monitoring/monitor-service.js';
import tuning from '../shared/tuning/tuning-service.js';
import diagnosis from '../shared/diagnosis/diagnosis-service.js';
```

- [ ] **Step 2: Update `loadData()` (was lines 226-228)**

Change:
```js
    const [services, processes, stats] = await Promise.all([
      systemController.getServices(),
      systemController.getProcesses(),
      systemController.getSystemStats()
    ]);
```
to:
```js
    const [services, processes, stats] = await Promise.all([
      monitor.getServices(),
      monitor.getProcesses(),
      monitor.getSystemStats()
    ]);
```

- [ ] **Step 3: Update `startStatsLoop()` (was line 238)**

Change:
```js
        this.stats = await systemController.getSystemStats();
```
to:
```js
        this.stats = await monitor.getSystemStats();
```

- [ ] **Step 4: Update `applyProfile(profileKey)` (was line 662)**

Change:
```js
    const result = await systemController.applyProfile(profile);
```
to:
```js
    const result = await tuning.applyProfile(profile, profileKey);
```
(`profileKey` is already the method's parameter — this is what makes
`TuningService.currentProfileKey` track the active profile.)

- [ ] **Step 5: Update `showSystemMonitor()`'s `fetchStats` (was line 1003)**

Change:
```js
        stats = await systemController.getExtendedStats();
```
to:
```js
        stats = await monitor.getExtendedStats();
```

- [ ] **Step 6: Update `applyCustom()` (was lines 1227-1231)**

Change:
```js
    const result = await systemController.applyProfile({
      services: [...this.customServices],
      processes: [...this.customProcesses],
      settings: {}
    });
```
to:
```js
    const result = await tuning.applyProfile({
      services: [...this.customServices],
      processes: [...this.customProcesses],
      settings: {}
    }, 'custom');
```

- [ ] **Step 7: Verify no stale references remain and syntax is valid**

Run:
```bash
cd /home/robertsrff/performance-mode-manager/branched-performance-mode-manager
grep -n "systemController" branches/tui/tui-app.js
node --check branches/tui/tui-app.js
```
Expected: `grep` prints nothing, `node --check` is silent.

- [ ] **Step 8: Headless boot smoke test**

Run:
```bash
cd /home/robertsrff/performance-mode-manager/branched-performance-mode-manager
timeout 3 node branches/tui/tui-app.js < /dev/null > /tmp/tui-boot-check.txt 2>&1; echo "exit code: $?"
grep -c "System data loaded" /tmp/tui-boot-check.txt
grep -c "BALANCED" /tmp/tui-boot-check.txt
```
Expected: exit code `0`, both `grep -c` counts `>= 1` — confirms the app
still boots, loads data through `monitor`, and renders the menu exactly as
before.

- [ ] **Step 9: Commit**

```bash
cd /home/robertsrff/performance-mode-manager/branched-performance-mode-manager
git add branches/tui/tui-app.js
git commit -m "refactor: migrate TUI off system-controller.js onto monitor/tuning layers"
```

---

## Task 2: Add the Diagnostics screen

Adds a `g` menu entry that lists findings from `diagnosis.getFindings()`,
lets the user type a number to apply that finding's suggested fix (if any)
via `diagnosis.applyFix(finding.id)`, or `r` to refresh, matching the
existing `ask()`-loop pattern used by `showCustomMode()`.

**Files:**
- Modify: `branches/tui/tui-app.js:393` (compact menu legend)
- Modify: `branches/tui/tui-app.js:420` (detailed menu — add a line)
- Modify: `branches/tui/tui-app.js:519` (help screen — add a line)
- Modify: `branches/tui/tui-app.js:575` (menu dispatch — add a case)
- Modify: `branches/tui/tui-app.js:1155` (add new `showDiagnostics()` method
  right after `showSystemMonitor()` ends, before `showCustomMode()`)

**Interfaces:**
- Consumes: `diagnosis.getFindings(): Promise<Finding[]>`,
  `diagnosis.applyFix(id: string): Promise<{success, error?}>` (from Plan 1).
  Also reuses the class's own `this.ask()`, `this.pause()`, `this.delay()`,
  `this.reportResult()`, `this.showError()`, `this.showWarning()` helpers —
  no new instance state is added.

- [ ] **Step 1: Add the `g` entry to the compact menu legend**

Change (line 393):
```js
        `${dim}6 Custom · 7 Services · 8 Processes · 9 Themes · m Monitor · ` +
        `d Density · l Live:${this.liveRedraw ? success + 'ON' : dim + 'off'}${reset} · ` +
        `r Refresh · 0 Exit${reset}`
```
to:
```js
        `${dim}6 Custom · 7 Services · 8 Processes · 9 Themes · m Monitor · g Diagnostics · ` +
        `d Density · l Live:${this.liveRedraw ? success + 'ON' : dim + 'off'}${reset} · ` +
        `r Refresh · 0 Exit${reset}`
```

- [ ] **Step 2: Add the `g` entry to the detailed menu**

After line 420 (`console.log(\`│  m. 🌡️  ${bold}System Monitor${reset} ${dim}— temps, CPU, disk, network...${reset}\`);`),
insert:
```js
    console.log(`│  g. 🩺 ${bold}Diagnostics${reset} ${dim}— conflicts, drift, thermal warnings...${reset}`);
```

- [ ] **Step 3: Add the `g` entry to the help screen**

After line 519 (`console.log(\`│   ${dim}m${reset}               ${dim}—${reset} System monitor\`);`),
insert:
```js
    console.log(`│   ${dim}g${reset}               ${dim}—${reset} Diagnostics`);
```

- [ ] **Step 4: Add the `g` case to `handleMenuChoice`**

After line 575 (`case 'm': await this.showSystemMonitor(); break;`), insert:
```js
      case 'g': await this.showDiagnostics(); break;
```

- [ ] **Step 5: Add the `showDiagnostics()` method**

Insert after line 1155 (the closing `}` of `showSystemMonitor()`, right
before `async showCustomMode() {`):

```js
  // --- Diagnostics -------------------------------------------------------------

  async showDiagnostics() {
    while (this.running) {
      this.clear();
      this.printHeader();
      const { bold, dim, reset, success, warning, danger, primary } = this.theme;

      console.log(`${bold}🩺 Diagnostics${reset}`);
      this.showLoading('Checking system');
      let findings = [];
      try {
        findings = await diagnosis.getFindings();
        this.clearLoading();
      } catch (error) {
        this.clearLoading();
        this.showError(`Failed to run diagnostics: ${error.message}`);
      }

      if (findings.length === 0) {
        console.log(`${dim}No issues detected.${reset}`);
        console.log(`\n${dim}Commands: r refresh · Enter back${reset}`);
      } else {
        const severityColor = { critical: danger, warning, info: primary };
        findings.forEach((finding, idx) => {
          const color = severityColor[finding.severity] || dim;
          console.log(`${String(idx + 1).padStart(2)}. ${color}[${finding.severity.toUpperCase()}]${reset} ${bold}${finding.title}${reset}`);
          console.log(`    ${dim}${finding.detail}${reset}`);
          if (finding.suggestedFix) {
            console.log(`    ${success}Fix available:${reset} ${finding.suggestedFix.label} ${dim}(type ${idx + 1} to apply)${reset}`);
          }
        });
        console.log(`\n${dim}Commands: <number> apply fix · r refresh · Enter back${reset}`);
      }

      const answer = (await this.ask(`${this.theme.primary}> ${reset}`)).toLowerCase();
      if (!this.running || answer === '') return;
      if (answer === 'r') continue;

      const index = parseInt(answer, 10) - 1;
      const finding = findings[index];
      if (!finding) {
        this.showError(`Unknown option: ${answer}`);
        await this.delay(800);
        continue;
      }
      if (!finding.suggestedFix) {
        this.showWarning('No automatic fix available for this finding.');
        await this.delay(1000);
        continue;
      }

      console.log(`\n${this.theme.primary}Applying: ${finding.suggestedFix.label}...${this.theme.reset}`);
      const result = await diagnosis.applyFix(finding.id);
      this.reportResult(result, `${finding.suggestedFix.label} applied`);
      await this.pause();
    }
  }

```

- [ ] **Step 6: Syntax check**

Run:
```bash
node --check /home/robertsrff/performance-mode-manager/branched-performance-mode-manager/branches/tui/tui-app.js
```
Expected: silent success.

- [ ] **Step 7: Scripted keystroke smoke test**

This drives the real TUI over piped stdin: enter the Diagnostics screen
(`g`), refresh (`r`), go back (blank line), then exit (`0`). `readline`
consumes piped input line-by-line, so this exercises the exact same code
path a human typing at the prompt would.

Run:
```bash
cd /home/robertsrff/performance-mode-manager/branched-performance-mode-manager
printf 'g\nr\n\n0\n' | timeout 5 node branches/tui/tui-app.js > /tmp/tui-diagnostics-check.txt 2>&1
echo "exit code: $?"
grep -c "Diagnostics" /tmp/tui-diagnostics-check.txt
grep -c "Goodbye" /tmp/tui-diagnostics-check.txt
cat /tmp/tui-diagnostics-check.txt | grep -A2 "🩺 Diagnostics" | head -10
```
Expected: exit code `0`, both `grep -c` counts `>= 1` (the screen was
entered at least twice — once for `g`, once for the `r` refresh — and the
app reached the clean `Goodbye!` shutdown message via `0`). The last command
shows either `No issues detected.` or real findings (both are valid,
depending on this machine's current state — e.g. `tuned` running would
produce a `conflicting-daemon-tuned` finding, matching what Plan 1's smoke
tests already observed on this system).

- [ ] **Step 8: Commit**

```bash
cd /home/robertsrff/performance-mode-manager/branched-performance-mode-manager
git add branches/tui/tui-app.js
git commit -m "feat: add TUI Diagnostics screen (g key)"
```

---

## What's next

Plan 3 migrates `branches/gui/` off `system-controller.js`, adds the GUI's
Diagnostics tab, and — as its final task — deletes
`branches/shared/system-controller.js` once both frontends no longer
reference it.
