# Part 2 Verification Gap Closure Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the two things Part 2 left unproven — that undo reverts a *live* kernel value, and that the GUI's palette and confirm dialog actually work when driven — into automated, repeatable tests that need no password and no human clicking.

**Architecture:** Two independent harnesses, neither of which adds a dependency. (1) A **user-namespace sysctl test**: `unshare -Urn` grants root inside a throwaway user+network namespace, where `net.*` sysctls are genuinely writable through `/proc/sys` — so `RealKernelInterface` and `restoreFromPreSnapshot` run for real against a real kernel, with zero risk to the host and no `sudo`. (2) A **CDP end-to-end harness**: the real app is launched with `--remote-debugging-port`, and real key events are dispatched to the real renderer over the DevTools protocol, which Node 24's global `WebSocket` can speak without a client library.

**Tech Stack:** Vanilla JS (ES modules), `node:test`, `unshare` (util-linux), Chrome DevTools Protocol over Node 24's global `WebSocket`, Electron (already a devDependency).

## Global Constraints

- **Do not add runtime dependencies.** The repo ships exactly one (`ps-tree`). **Do not add dev dependencies either** — no jsdom, no Playwright, no `ws`. Both harnesses below are designed around what is already present.
- **Never write a non-namespaced sysctl in a test.** `vm.swappiness` is global: writing it would need real root *and* would change the host. Only `net.*` sysctls are network-namespaced and therefore safe. This is the whole reason Task 1 uses `net.ipv4.ip_local_port_range`.
- **Both harnesses must skip, not fail, where their prerequisite is absent.** Hardened kernels disable unprivileged user namespaces; CI has no display. A test that cannot run must say so and pass — a red suite on a machine that was never able to run the test teaches people to ignore red.
- **The e2e harness must not join `npm test`.** It needs a display and spawns a real app. It gets its own `npm run test:e2e`. `npm test` must stay hermetic.
- The suite must stay green (**984 tests** as of Part 2 completion) and `npm run lint` must exit 0. Tests first.
- Do not add test hooks to production code. `branches/gui/main.js` must not learn about e2e. The harness drives the app exactly as a user does — real key events — or it proves nothing.

---

### Task 1: Prove undo reverts a live kernel value, without root

Closes Task 6 Step 4 of the Part 2 plan, which currently reads "needs root and has not been run".

**Why this works:** `net.ipv4.ip_local_port_range` lives in the *network* namespace. `unshare -Urn` maps the invoking user to uid 0 inside a fresh user namespace and gives it a fresh network namespace, so `/proc/sys/net/ipv4/ip_local_port_range` becomes writable — a genuine `write(2)` to a genuine kernel `/proc` handler. Nothing leaks to the host: the namespace dies with the process. Verified working on this machine.

**Files:**
- Create: `tests/undo-live-sysctl.test.js`
- Create: `tests/helpers/namespace.js`

**Interfaces:**
- Consumes: `UndoService` from `branches/shared/qol/undo-service.js`; `RealKernelInterface` from `branches/shared/testing/kernel-interface.js` (methods `readSysctl(key) -> Promise<string>`, `writeSysctl(key, value) -> Promise<void>`).
- Produces: `canUseUserNamespace() -> Promise<boolean>` and `runInNamespace(scriptPath) -> Promise<{ code, stdout, stderr }>` from `tests/helpers/namespace.js`, reusable by any later test needing a real-but-safe kernel write.

- [ ] **Step 1: Write the namespace helper**

Create `tests/helpers/namespace.js`:

```js
// Real kernel writes, no root, no risk to the host.
//
// `unshare -Urn` maps the calling user to uid 0 in a new user namespace and
// gives it a new network namespace. Inside, `net.*` sysctls are genuinely
// writable — a real write(2) to a real /proc handler — because they are
// network-namespaced. The namespace dies with the process, so nothing leaks.
//
// Deliberately net.* only: vm.swappiness and friends are global, so writing
// them would need real root AND would change the developer's machine.

import { execFile } from 'node:child_process';

/**
 * @returns {Promise<boolean>} false where unprivileged user namespaces are
 *   unavailable — hardened kernels disable them, and some containers do too.
 *   Callers skip rather than fail: a test that never could have run here is
 *   not a regression.
 */
export function canUseUserNamespace() {
  return new Promise(resolve => {
    execFile('unshare', ['-Urn', 'true'], { timeout: 10_000 }, error => resolve(!error));
  });
}

/**
 * Run a Node script inside a fresh user+network namespace.
 *
 * @param {string} scriptPath - absolute path to an ESM script
 * @returns {Promise<{ code: number, stdout: string, stderr: string }>}
 *   Never rejects on a non-zero exit; the caller wants to assert on it.
 */
export function runInNamespace(scriptPath) {
  return new Promise(resolve => {
    execFile('unshare', ['-Urn', process.execPath, scriptPath], { timeout: 60_000 },
      (error, stdout, stderr) => resolve({
        code: error?.code ?? 0,
        stdout: String(stdout),
        stderr: String(stderr)
      }));
  });
}
```

- [ ] **Step 2: Write the test**

Create `tests/undo-live-sysctl.test.js`. The test spawns a child inside the namespace because `unshare` cannot be applied to an already-running process — the child does the work and reports JSON on stdout.

```js
// Task 6 Step 4: prove undo reverts the LIVE kernel value, not just the UI.
//
// Every other undo test fakes the kernel, which is right for testing decisions
// (drift refusal, redo ordering) but cannot catch the thing that would actually
// hurt: restoreFromPreSnapshot swallows write errors as "best effort", so an
// undo that silently writes nothing looks identical to one that worked.
//
// This runs the real RealKernelInterface against a real /proc/sys handler. It
// needs no root: `unshare -Urn` gives uid 0 in a throwaway namespace where
// net.* sysctls are genuinely writable, and the namespace dies with the child.

import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { canUseUserNamespace, runInNamespace } from './helpers/namespace.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const worker = path.join(here, 'helpers', 'undo-live-sysctl-worker.mjs');

test('undo and redo move the live kernel value, not just the log', async t => {
  if (!await canUseUserNamespace()) {
    t.skip('unprivileged user namespaces unavailable (hardened kernel or container)');
    return;
  }

  const { code, stdout, stderr } = await runInNamespace(worker);
  assert.equal(code, 0, `worker failed:\n${stdout}\n${stderr}`);

  const result = JSON.parse(stdout.trim().split('\n').pop());

  assert.equal(result.appliedLive, result.applied,
    'the write must reach the kernel, or the rest of this proves nothing');
  assert.equal(result.afterUndoLive, result.original,
    'undo must move the LIVE value back, not just mark the log entry reverted');
  assert.equal(result.afterRedoLive, result.applied,
    'redo must re-apply the live value');
  assert.equal(result.afterSecondUndoLive, result.original,
    'the undo/redo cycle must be stable rather than drifting');
  assert.equal(result.driftRefused, true,
    'an undo whose value moved underneath it must refuse against a real kernel too');
  assert.equal(result.driftLiveUntouched, true,
    'a refused undo must write nothing at all');
});
```

- [ ] **Step 3: Write the namespace worker**

Create `tests/helpers/undo-live-sysctl-worker.mjs`:

```js
// Runs inside `unshare -Urn`. Prints one line of JSON on stdout.
//
// Only net.* keys are safe here — they are network-namespaced, so this write
// is real but confined to a namespace that dies with this process.

import { RealKernelInterface } from '../../branches/shared/testing/kernel-interface.js';
import { UndoService } from '../../branches/shared/qol/undo-service.js';

const KEY = 'net.ipv4.ip_local_port_range';
const kernel = new RealKernelInterface();

const original = String(await kernel.readSysctl(KEY));
// Tab-separated, because that is how the kernel formats this key; picking a
// value that differs from the default makes the revert observable.
const applied = '20000\t30000';

function entryFor(id, oldValue, newValue) {
  return {
    id, timestamp: Date.now(), actionType: 'action.sysctl', target: KEY,
    oldValue, newValue, outcome: 'success', rollbackApplied: false,
    preSnapshot: { capturedAt: Date.now(), values: { [KEY]: oldValue } },
    postSnapshot: null
  };
}

function logFor(entry) {
  return {
    async undoableEntries() { return [entry]; },
    async list() { return [entry]; },
    async get() { return entry; },
    async update(_id, patch) { Object.assign(entry, patch); return entry; }
  };
}

const result = { original, applied };

// 1. Apply, and confirm the kernel actually took it.
await kernel.writeSysctl(KEY, applied);
result.appliedLive = String(await kernel.readSysctl(KEY));

// 2. Undo, and read the live value back.
const entry = entryFor('live', original, applied);
const service = new UndoService({ log: logFor(entry), kernel });
await service.undoLast();
result.afterUndoLive = String(await kernel.readSysctl(KEY));

// 3. Redo, and read the live value back.
await service.redoLast();
result.afterRedoLive = String(await kernel.readSysctl(KEY));

// 4. Undo again: the cycle must be stable.
await service.undoLast();
result.afterSecondUndoLive = String(await kernel.readSysctl(KEY));

// 5. Drift refusal against a real kernel: move the value out from under it.
await kernel.writeSysctl(KEY, applied);
const drifted = entryFor('drift', original, '1024\t1025');
const driftService = new UndoService({ log: logFor(drifted), kernel });
const refusal = await driftService.undoLast();
result.driftRefused = refusal.success === false;
result.driftLiveUntouched = String(await kernel.readSysctl(KEY)) === applied;

console.log(JSON.stringify(result));
```

- [ ] **Step 4: Run the test**

Run: `node --test tests/undo-live-sysctl.test.js`
Expected: PASS, 1 test.

**There is no meaningful RED step here, and pretending otherwise would be theatre.** The usual TDD cycle assumes the implementation does not exist yet; here `UndoService` already works and this test characterises it against a real kernel. A test written against working code proves nothing until you show it can fail — which is Step 5, and Step 5 is not optional.

- [ ] **Step 5: Prove the test can fail — mutate the implementation**

A live-kernel test that passes whatever the code does is worse than no test. Temporarily break the revert in `branches/shared/qol/undo-service.js` by making `revertEntry` skip the restore:

```js
// TEMPORARY — revert this immediately after the check.
const rollback = { restored: [] }; // was: await restoreFromPreSnapshot(entry.preSnapshot, this.kernel);
```

Run: `node --test tests/undo-live-sysctl.test.js`
Expected: FAIL with "undo must move the LIVE value back, not just mark the log entry reverted".

Then restore the line exactly as it was and re-run. Expected: PASS.

- [ ] **Step 6: Confirm the host was not touched**

Run: `sysctl -n net.ipv4.ip_local_port_range`
Expected: `32768	60999` (the host default, unchanged) — the namespace confined every write.

- [ ] **Step 7: Run the full suite and lint**

Run: `npm test`
Expected: 985 tests, 0 failures.

Run: `npm run lint`
Expected: exit 0.

- [ ] **Step 8: Commit**

```bash
git add tests/undo-live-sysctl.test.js tests/helpers/namespace.js tests/helpers/undo-live-sysctl-worker.mjs
git commit -m "test: prove undo reverts a live kernel value, without root

Uses unshare -Urn: net.* sysctls are network-namespaced, so a real
/proc/sys write is possible with no privileges and no host impact.
Closes the last unverified step of the Part 2 plan."
```

- [ ] **Step 9: Tick the plan and update AGENTS.md**

In `docs/superpowers/plans/2026-07-16-part2-theming-completion-and-qol-state.md`, change Task 6 Step 4 from `- [ ]` to `- [x]` and append:

```
  - **As built:** automated in `tests/undo-live-sysctl.test.js` rather than run
    by hand with sudo. `unshare -Urn` gives uid 0 in a throwaway user+network
    namespace where `net.ipv4.ip_local_port_range` is genuinely writable, so
    RealKernelInterface and restoreFromPreSnapshot run against a real kernel
    with no password and no host impact. Skips where userns is disabled.
```

In `AGENTS.md`, replace the "**Not yet verified:**" paragraph at the end of the Part 2 section with:

```
**Live-kernel testing:** `tests/undo-live-sysctl.test.js` proves undo/redo move a
real `/proc/sys` value. It needs no root — `unshare -Urn` (see
`tests/helpers/namespace.js`) gives uid 0 in a throwaway namespace. **Only `net.*`
sysctls are safe there**: they are network-namespaced. `vm.swappiness` is global,
so testing against it would need real root and would change the host machine.
```

---

### Task 2: Drive the real GUI, so "launched and driven by hand" stops meaning "by hand"

Closes the Part 2 plan's completion item "Both apps launched and each feature driven by hand", which is currently marked `[~]` because the GUI palette and confirm dialog were never actually driven.

**Why CDP:** the sandboxed renderer has no test hook and must not grow one. Launching the app with `--remote-debugging-port` and dispatching real `Input.dispatchKeyEvent` messages drives the same handlers a user's keyboard does. Node 24 ships a global `WebSocket`, so the DevTools protocol needs no client library. Verified working on this machine.

**Files:**
- Create: `tests/e2e/cdp-client.js`
- Create: `tests/e2e/gui-palette.e2e.js`
- Modify: `package.json` (add the `test:e2e` script)

**Interfaces:**
- Consumes: nothing from Task 1.
- Produces: `launchApp() -> Promise<{ evaluate, key, type, close }>` from `tests/e2e/cdp-client.js`, where `evaluate(expr) -> Promise<any>` runs an expression in the renderer and returns it by value, `key(spec)` dispatches one real key event, and `type(text)` types real characters.

- [ ] **Step 1: Write the CDP client**

Create `tests/e2e/cdp-client.js`. Two behaviours here were learned the hard way while spiking this and must not be simplified away — both are documented inline.

```js
// Drives the real app over the Chrome DevTools Protocol.
//
// The renderer is sandboxed and has no test hook, and must not grow one:
// production code should not know it is being tested. So this launches the app
// exactly as a user would and dispatches real key events to real handlers. If
// a keybinding is broken, this notices; a test that called the handler directly
// would not.
//
// No dependency: Node 24 ships a global WebSocket, and Electron is already a
// devDependency.

import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PORT = 9333;
const BOOT_TIMEOUT_MS = 30_000;

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function waitForTarget() {
  const deadline = Date.now() + BOOT_TIMEOUT_MS;
  while (Date.now() < deadline) {
    try {
      const targets = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
      const page = targets.find(target => target.type === 'page');
      if (page?.webSocketDebuggerUrl) return page;
    } catch {
      // The app has not opened the port yet. Expected; keep waiting.
    }
    await sleep(250);
  }
  throw new Error(`app did not expose a debugger on :${PORT} within ${BOOT_TIMEOUT_MS}ms`);
}

export async function launchApp() {
  const child = spawn('npx', ['electron', '.', `--remote-debugging-port=${PORT}`], {
    cwd: ROOT,
    stdio: 'ignore',
    detached: false
  });

  const page = await waitForTarget();
  const socket = new WebSocket(page.webSocketDebuggerUrl);
  const pending = new Map();
  let nextId = 0;

  socket.onmessage = event => {
    const message = JSON.parse(event.data);
    pending.get(message.id)?.(message);
    pending.delete(message.id);
  };
  await new Promise(resolve => { socket.onopen = resolve; });

  const send = (method, params) => new Promise(resolve => {
    const id = ++nextId;
    pending.set(id, resolve);
    socket.send(JSON.stringify({ id, method, params }));
  });

  const evaluate = async expression => {
    const reply = await send('Runtime.evaluate', {
      expression, awaitPromise: true, returnByValue: true
    });
    const details = reply.result?.exceptionDetails;
    if (details) throw new Error(`renderer threw: ${details.exception?.description ?? details.text}`);
    return reply.result?.result?.value;
  };

  return {
    evaluate,

    async key({ key, code, keyCode, modifiers = 0 }) {
      for (const type of ['keyDown', 'keyUp']) {
        await send('Input.dispatchKeyEvent', { type, key, code, windowsVirtualKeyCode: keyCode, modifiers });
      }
    },

    async type(text) {
      for (const character of text) {
        // keyDown carries no `text`, because a keyDown *with* text inserts the
        // character and so does the following `char` — the spike typed "i2c"
        // and the input box read "ii22cc". The char event is what types; the
        // keyDown/keyUp pair is what any keydown handler sees.
        await send('Input.dispatchKeyEvent', { type: 'keyDown', key: character });
        await send('Input.dispatchKeyEvent', { type: 'char', text: character });
        await send('Input.dispatchKeyEvent', { type: 'keyUp', key: character });
      }
    },

    async close() {
      socket.close();
      child.kill('SIGTERM');
      // SIGTERM is usually enough; a renderer mid-navigation occasionally is
      // not, and a stray Electron holding :9333 breaks the next run.
      await sleep(500);
      if (child.exitCode === null) child.kill('SIGKILL');
    }
  };
}
```

- [ ] **Step 2: Write the e2e test**

Create `tests/e2e/gui-palette.e2e.js`:

```js
// The GUI half of Part 2, driven for real.
//
// These are the paths no unit test reaches: the palette only exists once
// something opens it, and the confirm dialog only exists once a profile is
// applied. Both are built from data the unit tests already cover — so what is
// left to prove is that the wiring in between actually runs.

import assert from 'node:assert/strict';
import test from 'node:test';
import { launchApp } from './cdp-client.js';

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

test('the GUI palette finds i2c across categories', async t => {
  const app = await launchApp();
  t.after(() => app.close());

  // Ctrl+K is a toggle, so this asserts the starting state rather than
  // assuming it. The spike opened the palette, left it open, and the next run's
  // Ctrl+K closed it — the test then "failed" for a reason that was not a bug.
  assert.equal(await app.evaluate(`!!document.querySelector('.command-palette:not([hidden])')`), false,
    'the palette should start closed');

  await app.key({ key: 'k', code: 'KeyK', keyCode: 75, modifiers: 2 }); // 2 = Ctrl
  await sleep(400);
  assert.equal(await app.evaluate(`!!document.querySelector('.command-palette:not([hidden])')`), true,
    'Ctrl+K must open the palette — this is the real keybinding, not a direct call');

  await app.type('i2c');
  await sleep(1500); // the live providers have a 250ms deadline; this is slack.

  assert.equal(await app.evaluate(`document.querySelector('.command-palette-input')?.value`), 'i2c');

  const headings = await app.evaluate(
    `[...document.querySelectorAll('.command-palette-group')].map(node => node.textContent)`);
  assert.ok(headings.includes('Kernel'), `expected a Kernel group, got ${JSON.stringify(headings)}`);

  const titles = await app.evaluate(
    `[...document.querySelectorAll('.command-palette-item .command-palette-title')].map(node => node.textContent)`);
  assert.ok(titles.some(title => title.includes('i2c_designware')),
    `expected the i2c kernel parameter among ${JSON.stringify(titles.slice(0, 5))}`);
});

test('the extreme-performance dialog leads with its risk, in text', async t => {
  const app = await launchApp();
  t.after(() => app.close());

  // Straight at confirmProfileApply: clicking through the profile UI would test
  // the profile UI, and what is under test here is the dialog.
  await app.evaluate(`window.dispatchEvent(new CustomEvent('e2e-noop')); 1`);
  await app.evaluate(`document.querySelector('[data-profile="extreme-performance"]')?.click(); 1`);
  await sleep(700);

  const badge = await app.evaluate(`document.querySelector('.confirm-risk-badge')?.textContent`);
  assert.equal(badge, '[HIGH RISK]',
    'the risk must be text — the colour says nothing on the monochrome and no-color themes');

  const title = await app.evaluate(`document.querySelector('#confirm-title')?.textContent`);
  assert.equal(title, 'Extreme Performance Mode', 'the GUI wording must match the TUI');

  // Leave the machine as we found it.
  await app.evaluate(`document.querySelector('[data-confirm-cancel]')?.click(); 1`);
});
```

- [ ] **Step 3: Run it**

Run: `npm run test:e2e` after Step 4, or `node --test tests/e2e/gui-palette.e2e.js` from the repo root.
Expected: **PASS.** As in Task 1, there is no honest RED here — the app and the palette already work, and this test characterises them. The proof that it means anything is the mutation in Step 6, not a manufactured failure.

The selectors used in Step 2 are **verified against the running app**, not guessed:
- `[data-profile="extreme-performance"]` — `branches/gui/enhanced-index.html:1023`
- `.confirm-risk-badge` renders `[HIGH RISK]` with `style.color` = `var(--danger)`
- `#confirm-title` renders `Extreme Performance Mode`
- `[data-confirm-cancel]` closes the dialog and removes the badge from the DOM

- [ ] **Step 4: Add the e2e script**

In `package.json`, add to `"scripts"`:

```json
"test:e2e": "node --test tests/e2e/"
```

It is deliberately **not** part of `npm test`: it needs a display and spawns a real Electron app, and `npm test` must stay hermetic.

- [ ] **Step 5: Run it via the script**

Run: `npm run test:e2e`
Expected: PASS, 2 tests. A window will appear and close.

- [ ] **Step 6: Prove the palette test can fail**

Temporarily break the merge in `branches/gui/gui-command-palette.js` by dropping the live rows:

```js
// TEMPORARY — revert immediately after the check.
merge() {
  return [...this.actionResults];
}
```

Run: `npm run test:e2e`
Expected: FAIL with "expected a Kernel group".

Restore `merge()` exactly as it was and re-run. Expected: PASS.

- [ ] **Step 7: Confirm no stray app survives a failure**

Run: `npm run test:e2e`, then `pgrep -af "remote-debugging-port"`
Expected: no output. `t.after(() => app.close())` runs even when an assertion throws; if a process survives, the next run cannot bind :9333 and will fail confusingly.

- [ ] **Step 8: Run the full suite and lint**

`npm test` must be unaffected — the e2e directory is not in its path.

Run: `npm test`
Expected: 985 tests, 0 failures.

Run: `npm run lint`
Expected: exit 0. (`eslint` globs `tests/**/*.js`, so the new files are linted.)

- [ ] **Step 9: Commit**

```bash
git add tests/e2e/ package.json
git commit -m "test: drive the real GUI palette and risk dialog over CDP

Real key events to the real renderer, so a broken keybinding is caught.
No new dependency: Node 24 has a global WebSocket and Electron is already
a devDependency. Not part of npm test, which stays hermetic."
```

- [ ] **Step 10: Tick the plan and document the harness**

In `docs/superpowers/plans/2026-07-16-part2-theming-completion-and-qol-state.md`, change the completion item from `[~]` to `[x]`:

```
- [x] Both apps launched and each feature driven by hand. — TUI driven by hand;
  the GUI palette and risk dialog are now driven automatically by
  `npm run test:e2e` over CDP, which is stronger than a one-off click-through.
```

In `AGENTS.md`, add to the Part 2 section:

```
- **`npm run test:e2e` drives the real GUI** (`tests/e2e/`) over the DevTools
  protocol with real key events — it is not part of `npm test`, which stays
  hermetic. Two things there are load-bearing: a `keyDown` carrying `text`
  double-types when followed by a `char` event, and Ctrl+K is a **toggle**, so
  the test asserts the palette starts closed rather than assuming it.
```

---

## Completion

- [ ] `npm test` green (985 tests), `npm run lint` exit 0.
- [ ] `npm run test:e2e` green (2 tests), and no Electron process survives it.
- [ ] Both mutation checks (Task 1 Step 6, Task 2 Step 6) confirmed the new tests can actually fail.
- [ ] `sysctl -n net.ipv4.ip_local_port_range` and `sysctl -n vm.swappiness` are unchanged on the host.
- [ ] Part 2 plan has no `- [ ]` or `- [~]` items left.
- [ ] `AGENTS.md` records the two harnesses and their constraints.
