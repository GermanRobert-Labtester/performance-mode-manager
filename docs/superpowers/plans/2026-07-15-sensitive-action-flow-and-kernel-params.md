# Sensitive Action Confirmation Flow, Kernel Parameter Manager, Dependency Manager Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add this app's first boot/hardware-risk-tier mutation capability — a curated Kernel Parameter Manager built on `grubby` — gated by a reusable three-gate human confirmation flow (dry-run → two fresh authentications → 15s+checkbox final gate → execute), plus a Dependency Manager to install/reinstall/remove the optional `ksshaskpass` helper that flow prefers.

**Architecture:** `SensitiveAuthSession` (shared, Node) forces two distinct `sudo`+askpass authentications via `ksshaskpass` (falling back to `pkexec` if no askpass helper is present), then runs the real privileged `grubby`/`dnf` command reusing the second authentication's still-valid `sudo` credential cache — no custom PolicyKit policy file needed. Both frontends get a three-gate confirmation UI wrapping this, and two new features (Kernel Parameter Manager, Dependency Manager) that use it.

**Tech Stack:** Node.js (`child_process.execFile`, fixed argv only), `grubby` (Fedora's BLS-aware kernel-parameter tool), `dnf`, `sudo`/`ksshaskpass`/`pkexec`, vanilla DOM (GUI), `node --test`.

**Design doc:** `docs/superpowers/specs/2026-07-15-sensitive-action-flow-and-kernel-params-design.md` — read it for the full research findings (this system uses BLS, not classic GRUB cmdline editing; `/etc/default/grub` has two inert leftover lines on this exact machine; `ksshaskpass` and a live KDE PolicyKit agent are both confirmed present).

## Global Constraints

- Never build shell command strings — always `execFile(cmd, [args])` with a fixed argv array.
- Every privileged call is one of a small, fixed set of validated operations (`grubby --update-kernel=ALL --args="<validated-known-param>"`, `dnf install/reinstall/remove -y ksshaskpass`) — never a free-text command built from user input.
- The three-gate flow is reserved for boot/hardware-risk actions (Kernel Parameter Manager only, in this pass). Dependency Manager's install/reinstall/remove use a single lighter dry-run+confirm dialog, not the three-gate flow.
- `KNOWN_KERNEL_PARAMS` is the single source of truth for which parameter keys can ever be passed to `grubby` — `buildGrubbyArgs` must reject anything not in that list, and reject any value that doesn't match the safe-value pattern.
- **Documented residual assumption, not verified end-to-end with a real password in this session:** gate 3 relies on `sudo`'s credential cache persisting across separate `execFile('sudo', ...)` calls made from the same running Node process without a controlling TTY. If that assumption doesn't hold in practice (e.g. due to `tty_tickets` sudoers scoping), `sudo` will simply prompt via the askpass helper again at gate 3 — a safe, graceful degradation (more authentication, not less), never a security gap. Confirm this in practice by running the Kernel Parameter Manager for real the first time and noting whether gate 3 prompts.
- `npm test` and `npm run lint` must stay clean after every task.
- Do not actually execute a real `grubby`/`dnf` mutation against a live machine as part of automated verification — unit-test with overridden methods, and reserve any real end-to-end run for the user's own deliberate, manual trigger (running the automated multi-gate flow yourself would defeat the entire point of the human-in-the-loop safety mechanism being built).

---

## Task 1: `SensitiveAuthSession` (shared, Node)

**Files:**
- Create: `branches/shared/tuning/sensitive-auth.js`
- Test: `tests/sensitive-auth.test.js`

**Interfaces:**
- Produces: `class SensitiveAuthSession` with `getAskpassPath()`, `authenticateFresh() => {ok, mechanism, error?}`, `runPrivileged(command, args) => {success, stdout, stderr}`; singleton export `sensitiveAuth`. Consumed by Task 2 (kernel-cmdline-service), Task 5 (GUI IPC), Task 8/9 (TUI).
- `execSudo(args, env)`/`execPkexec(args)` are separate, overridable instance methods (not inlined `execFileAsync` calls), so tests never spawn a real `sudo`/`pkexec`.

- [ ] **Step 1: Write the failing tests**

Create `tests/sensitive-auth.test.js`:

```js
import assert from 'node:assert/strict';
import test from 'node:test';
import { SensitiveAuthSession } from '../branches/shared/tuning/sensitive-auth.js';

test('getAskpassPath returns null or a real path without throwing', async () => {
  const session = new SensitiveAuthSession();
  const result = await session.getAskpassPath();
  assert.ok(result === null || typeof result === 'string');
});

test('authenticateFresh invalidates then re-validates sudo when an askpass helper is available', async () => {
  const session = new SensitiveAuthSession();
  session.askpassPath = '/usr/bin/fake-askpass';
  const calls = [];
  session.execSudo = async (args, env) => { calls.push({ args, env }); return { stdout: '', stderr: '' }; };
  const result = await session.authenticateFresh();
  assert.equal(result.ok, true);
  assert.equal(result.mechanism, 'sudo');
  assert.deepEqual(calls[0].args, ['-k']);
  assert.deepEqual(calls[1].args, ['-A', '-v']);
  assert.equal(calls[1].env.SUDO_ASKPASS, '/usr/bin/fake-askpass');
});

test('authenticateFresh falls back to pkexec when no askpass helper is found', async () => {
  const session = new SensitiveAuthSession();
  session.askpassPath = null;
  let pkexecArgs = null;
  session.execPkexec = async (args) => { pkexecArgs = args; return { stdout: '', stderr: '' }; };
  const result = await session.authenticateFresh();
  assert.equal(result.ok, true);
  assert.equal(result.mechanism, 'pkexec');
  assert.deepEqual(pkexecArgs, ['/usr/bin/true']);
});

test('authenticateFresh reports failure without throwing when auth is rejected', async () => {
  const session = new SensitiveAuthSession();
  session.askpassPath = '/usr/bin/fake-askpass';
  session.execSudo = async () => { throw new Error('incorrect password attempt'); };
  const result = await session.authenticateFresh();
  assert.equal(result.ok, false);
  assert.match(result.error, /incorrect password/);
});

test('runPrivileged uses plain sudo (reusing the cache) when an askpass helper is available', async () => {
  const session = new SensitiveAuthSession();
  session.askpassPath = '/usr/bin/fake-askpass';
  const calls = [];
  session.execSudo = async (args) => { calls.push(args); return { stdout: 'ok', stderr: '' }; };
  const result = await session.runPrivileged('grubby', ['--update-kernel=ALL', '--args=foo=1']);
  assert.equal(result.success, true);
  assert.equal(result.stdout, 'ok');
  assert.deepEqual(calls[0], ['grubby', '--update-kernel=ALL', '--args=foo=1']);
});

test('runPrivileged falls back to pkexec when no askpass helper is available', async () => {
  const session = new SensitiveAuthSession();
  session.askpassPath = null;
  let pkexecArgs = null;
  session.execPkexec = async (args) => { pkexecArgs = args; return { stdout: '', stderr: '' }; };
  await session.runPrivileged('grubby', ['--args=foo=1']);
  assert.deepEqual(pkexecArgs, ['grubby', '--args=foo=1']);
});

test('runPrivileged reports failure with stderr rather than throwing', async () => {
  const session = new SensitiveAuthSession();
  session.askpassPath = '/usr/bin/fake-askpass';
  session.execSudo = async () => { const e = new Error('boom'); e.stderr = 'grubby: bad argument'; throw e; };
  const result = await session.runPrivileged('grubby', ['--bad']);
  assert.equal(result.success, false);
  assert.match(result.stderr, /bad argument/);
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `node --test tests/sensitive-auth.test.js`
Expected: FAIL — module not found

- [ ] **Step 3: Write the implementation**

Create `branches/shared/tuning/sensitive-auth.js`:

```js
// Forces two distinct, fresh, graphical authentications, then runs the real
// privileged command reusing the second authentication's still-valid sudo
// credential cache. See docs/superpowers/specs/2026-07-15-sensitive-action-
// flow-and-kernel-params-design.md for why this needed no custom PolicyKit
// policy file: a graphical askpass helper (ksshaskpass) plus sudo's own
// timestamp cache is enough, with pkexec as a fallback when no askpass
// helper is installed.
import { execFile } from 'child_process';
import { promisify } from 'util';
import fs from 'fs/promises';

const execFileAsync = promisify(execFile);

const ASKPASS_CANDIDATES = [
  '/usr/bin/ksshaskpass',
  '/usr/bin/ssh-askpass',
  '/usr/bin/lxqt-openssh-askpass',
  '/usr/bin/x11-ssh-askpass'
];

async function pathExists(candidate) {
  try {
    await fs.access(candidate);
    return true;
  } catch {
    return false;
  }
}

export class SensitiveAuthSession {
  constructor() {
    this.askpassPath = undefined; // undefined = not probed, null = none found
  }

  async getAskpassPath() {
    if (this.askpassPath === undefined) {
      this.askpassPath = null;
      for (const candidate of ASKPASS_CANDIDATES) {
        if (await pathExists(candidate)) {
          this.askpassPath = candidate;
          break;
        }
      }
    }
    return this.askpassPath;
  }

  async execSudo(args, env) {
    return execFileAsync('sudo', args, env ? { env: { ...process.env, ...env } } : undefined);
  }

  async execPkexec(args) {
    return execFileAsync('pkexec', args);
  }

  // Forces a fresh authentication — invalidates any cached sudo credential
  // first, so gate 1 and gate 2 are each a real, distinct authentication,
  // never a cached pass-through.
  async authenticateFresh() {
    const askpass = await this.getAskpassPath();
    if (askpass) {
      try {
        await this.execSudo(['-k']);
        await this.execSudo(['-A', '-v'], { SUDO_ASKPASS: askpass });
        return { ok: true, mechanism: 'sudo' };
      } catch (error) {
        return { ok: false, mechanism: 'sudo', error: error?.message || String(error) };
      }
    }
    try {
      await this.execPkexec(['/usr/bin/true']);
      return { ok: true, mechanism: 'pkexec' };
    } catch (error) {
      return { ok: false, mechanism: 'pkexec', error: error?.message || String(error) };
    }
  }

  // Runs the real privileged command. Reuses gate 2's still-valid sudo
  // cache when an askpass helper is available (no further prompt); falls
  // back to pkexec (one more native prompt) otherwise.
  async runPrivileged(command, args) {
    const askpass = await this.getAskpassPath();
    try {
      const { stdout, stderr } = askpass
        ? await this.execSudo([command, ...args])
        : await this.execPkexec([command, ...args]);
      return { success: true, stdout, stderr };
    } catch (error) {
      return {
        success: false,
        stdout: error?.stdout ?? '',
        stderr: error?.stderr ?? error?.message ?? String(error)
      };
    }
  }
}

export const sensitiveAuth = new SensitiveAuthSession();
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `node --test tests/sensitive-auth.test.js`
Expected: PASS (7 tests)

- [ ] **Step 5: Run lint**

Run: `npm run lint`
Expected: no errors.

- [ ] **Step 6: Commit**

```bash
git add branches/shared/tuning/sensitive-auth.js tests/sensitive-auth.test.js
git commit -m "feat: add SensitiveAuthSession (dual sudo+askpass auth, pkexec fallback)"
```

---

## Task 2: `kernel-cmdline-service.js` (grubby-based, BLS-aware)

**Files:**
- Modify: `branches/shared/safe-path.js`
- Create: `branches/shared/tuning/kernel-cmdline-service.js`
- Test: `tests/kernel-cmdline-service.test.js`
- Modify: `tests/safe-path.test.js`

**Interfaces:**
- Produces: `KNOWN_KERNEL_PARAMS`, `findKnownParam(key)`, `readCurrentCmdline() => {booted, pending}`, `parseCmdlineValue(cmdline, key)`, `buildGrubbyArgs(paramKey, value) => string[]|null`, `applyKernelParam(paramKey, value, authSession) => {success, stdout, stderr}`. Consumed by Task 5 (GUI IPC), Task 6 (GUI view), Task 9 (TUI screen).

- [ ] **Step 1: Extend `safe-path.js`'s read allow-list**

In `branches/shared/safe-path.js`, change:

```js
const READ_ROOTS = Object.freeze([
  '/proc/',
  '/sys/',
  '/etc/os-release'
]);
```

to:

```js
const READ_ROOTS = Object.freeze([
  '/proc/',
  '/sys/',
  '/etc/os-release',
  '/etc/kernel/cmdline'
]);
```

Add one assertion to the existing test in `tests/safe-path.test.js` — find:

```js
  assert.equal(resolveSafeSystemPath('/etc/os-release'), '/etc/os-release');
```

Add right after it:

```js
  assert.equal(resolveSafeSystemPath('/etc/os-release'), '/etc/os-release');
  assert.equal(resolveSafeSystemPath('/etc/kernel/cmdline'), '/etc/kernel/cmdline');
```

- [ ] **Step 2: Run the safe-path test to confirm the new path is allowed**

Run: `node --test tests/safe-path.test.js`
Expected: PASS

- [ ] **Step 3: Write the failing tests for the new service**

Create `tests/kernel-cmdline-service.test.js`:

```js
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  KNOWN_KERNEL_PARAMS, findKnownParam, buildGrubbyArgs, parseCmdlineValue, readCurrentCmdline
} from '../branches/shared/tuning/kernel-cmdline-service.js';

test('KNOWN_KERNEL_PARAMS includes the parameters called out by name in the design', () => {
  const keys = KNOWN_KERNEL_PARAMS.map(p => p.key);
  assert.ok(keys.includes('i2c_designware.disable_runtime_pm'));
  assert.ok(keys.includes('amdgpu.dcdebugmask'));
  assert.ok(keys.includes('amdgpu.abmlevel'));
});

test('findKnownParam returns null for an unrecognized key', () => {
  assert.equal(findKnownParam('rm -rf /'), null);
});

test('buildGrubbyArgs rejects a parameter key that is not in the known list', () => {
  assert.equal(buildGrubbyArgs('evil.param', '1'), null);
});

test('buildGrubbyArgs rejects a value with shell metacharacters', () => {
  assert.equal(buildGrubbyArgs('amdgpu.dcdebugmask', '0x10; rm -rf /'), null);
  assert.equal(buildGrubbyArgs('amdgpu.dcdebugmask', '$(whoami)'), null);
});

test('buildGrubbyArgs accepts a known key and a safe value', () => {
  assert.deepEqual(
    buildGrubbyArgs('amdgpu.dcdebugmask', '0x10'),
    ['--update-kernel=ALL', '--args=amdgpu.dcdebugmask=0x10']
  );
});

test('buildGrubbyArgs builds a remove-args call when value is null', () => {
  assert.deepEqual(
    buildGrubbyArgs('amdgpu.abmlevel', null),
    ['--update-kernel=ALL', '--remove-args=amdgpu.abmlevel']
  );
});

test('parseCmdlineValue extracts a value from a raw cmdline string', () => {
  const cmdline = 'root=UUID=abc ro amdgpu.dcdebugmask=0x10 reboot=acpi,pci';
  assert.equal(parseCmdlineValue(cmdline, 'amdgpu.dcdebugmask'), '0x10');
  assert.equal(parseCmdlineValue(cmdline, 'amdgpu.abmlevel'), null);
});

test('readCurrentCmdline reads real /proc/cmdline without throwing', async () => {
  const result = await readCurrentCmdline();
  assert.equal(typeof result.booted, 'string');
  assert.ok(result.booted.length > 0);
  assert.equal(typeof result.pending, 'string');
});
```

- [ ] **Step 4: Run the tests to verify they fail**

Run: `node --test tests/kernel-cmdline-service.test.js`
Expected: FAIL — module not found

- [ ] **Step 5: Write the implementation**

Create `branches/shared/tuning/kernel-cmdline-service.js`:

```js
// Curated, validated kernel command-line parameter management via `grubby`
// — the correct, BLS-aware tool on this Fedora system (confirmed during
// design: /etc/default/grub's GRUB_CMDLINE_LINUX is empty and inert here;
// /etc/kernel/cmdline is the real source, matching the booted /proc/cmdline
// exactly). Every write goes through grubby, never a hand-edited config
// file, and only ever for a parameter key present in KNOWN_KERNEL_PARAMS.
import fs from 'fs/promises';
import { assertSafeSystemPath } from '../safe-path.js';

async function readSysFile(filePath) {
  const safePath = assertSafeSystemPath(filePath, { forWrite: false });
  return (await fs.readFile(safePath, 'utf8')).trim();
}

export const KNOWN_KERNEL_PARAMS = Object.freeze([
  {
    key: 'i2c_designware.disable_runtime_pm',
    label: 'Disable I2C runtime power management',
    valueHint: '0 or 1',
    description: 'Prevents the i2c_designware controller from entering runtime power-save states.',
    effect: 'Works around timeout/cascade-failure bugs on some Lenovo/AMD laptops where the controller ' +
      'wakes unreliably from a low-power state, at the cost of marginally higher idle power draw.',
    dangerLevel: 'medium',
    sideEffects: 'Slightly higher idle power consumption. No known boot-reliability risk.'
  },
  {
    key: 'i2c-designware.bus_freq_hz',
    label: 'I2C bus frequency (hyphenated driver variant)',
    valueHint: 'Hz, e.g. 400000',
    description: 'Sets the I2C bus clock frequency for the hyphenated i2c-designware module name used by ' +
      'some kernel versions.',
    effect: 'Lower frequencies can work around signal-integrity timeouts on some hardware.',
    dangerLevel: 'medium',
    sideEffects: 'Slower I2C-attached device communication (touchpad/keyboard controllers on many laptops).'
  },
  {
    key: 'amdgpu.dcdebugmask',
    label: 'AMDGPU Display Core debug mask',
    valueHint: 'hex bitmask, e.g. 0x10',
    description: 'Disables specific AMDGPU Display Core (DC) features/workarounds by bitmask.',
    effect: 'Can work around DMCUB/display-core faults by disabling the specific subsystem involved.',
    dangerLevel: 'high',
    sideEffects: 'Wrong bits can disable needed display features, causing blank screens or broken multi-monitor setups.'
  },
  {
    key: 'amdgpu.abmlevel',
    label: 'AMDGPU Adaptive Backlight Management level',
    valueHint: '0-4 (0 disables ABM)',
    description: 'Sets the aggressiveness of automatic backlight dimming based on displayed content.',
    effect: 'Lower/zero values disable ABM-related flicker some panels exhibit.',
    dangerLevel: 'medium',
    sideEffects: 'Reduced battery life if ABM is disabled; no boot-reliability risk.'
  },
  {
    key: 'preempt',
    label: 'Kernel preemption model',
    valueHint: 'none, voluntary, full',
    description: 'Selects the kernel preemption model.',
    effect: '"full" favors low-latency desktop responsiveness over raw throughput.',
    dangerLevel: 'medium',
    sideEffects: 'Rarely, some drivers behave differently under different preemption models. No boot-reliability risk.'
  },
  {
    key: 'ipv6.disable',
    label: 'Disable IPv6',
    valueHint: '0 or 1',
    description: 'Disables the IPv6 protocol stack entirely.',
    effect: 'Avoids IPv6-related connectivity flakiness on networks with broken IPv6.',
    dangerLevel: 'medium',
    sideEffects: 'Any IPv6-only service becomes unreachable. No boot-reliability risk.'
  }
]);

const KNOWN_PARAM_KEYS = new Set(KNOWN_KERNEL_PARAMS.map(p => p.key));
// Deliberately permissive but bounded: hex (0x...), plain integers, and
// short bare words (voluntary/full/none) — never shell metacharacters or
// arbitrary-length free text.
const SAFE_VALUE_PATTERN = /^[a-zA-Z0-9_.-]{1,64}$/;

export function findKnownParam(key) {
  return KNOWN_KERNEL_PARAMS.find(p => p.key === key) ?? null;
}

export async function readCurrentCmdline() {
  const [booted, pending] = await Promise.allSettled([
    readSysFile('/proc/cmdline'),
    readSysFile('/etc/kernel/cmdline')
  ]);
  return {
    booted: booted.status === 'fulfilled' ? booted.value : '',
    pending: pending.status === 'fulfilled' ? pending.value : ''
  };
}

export function parseCmdlineValue(cmdline, key) {
  const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(`(?:^|\\s)${escapedKey}=([^\\s]+)`).exec(cmdline ?? '');
  return match ? match[1] : null;
}

// Returns the exact grubby argv, or null if paramKey/value fail
// validation. Never string-concatenated — the caller passes this straight
// to execFile via SensitiveAuthSession.runPrivileged.
export function buildGrubbyArgs(paramKey, value) {
  if (!KNOWN_PARAM_KEYS.has(paramKey)) return null;
  if (value == null) {
    return ['--update-kernel=ALL', `--remove-args=${paramKey}`];
  }
  if (!SAFE_VALUE_PATTERN.test(String(value))) return null;
  return ['--update-kernel=ALL', `--args=${paramKey}=${value}`];
}

export async function applyKernelParam(paramKey, value, authSession) {
  const args = buildGrubbyArgs(paramKey, value);
  if (!args) {
    return { success: false, stdout: '', stderr: `Rejected: unknown parameter or invalid value for "${paramKey}"` };
  }
  return authSession.runPrivileged('grubby', args);
}
```

- [ ] **Step 6: Run the tests to verify they pass**

Run: `node --test tests/kernel-cmdline-service.test.js`
Expected: PASS (8 tests)

- [ ] **Step 7: Run the full suite and lint**

Run: `npm test && npm run lint`
Expected: all PASS (confirms the `safe-path.js` change didn't regress anything else that reads through it).

- [ ] **Step 8: Commit**

```bash
git add branches/shared/safe-path.js tests/safe-path.test.js \
  branches/shared/tuning/kernel-cmdline-service.js tests/kernel-cmdline-service.test.js
git commit -m "feat: add grubby-based kernel-cmdline-service with a curated, validated parameter list"
```

---

## Task 3: `dependency-service.js`

**Files:**
- Create: `branches/shared/tuning/dependency-service.js`
- Test: `tests/dependency-service.test.js`

**Interfaces:**
- Produces: `KNOWN_DEPENDENCIES`, `class DependencyService` with `isDnfAvailable()`, `checkDependency(id) => {installed, supported}`, `installDependency(id)`/`reinstallDependency(id)`/`removeDependency(id) => {success, stdout, stderr}`; singleton export `dependencyService`. Consumed by Task 5 (GUI IPC), Task 7 (GUI view), Task 10 (TUI screen).

- [ ] **Step 1: Write the failing tests**

Create `tests/dependency-service.test.js`:

```js
import assert from 'node:assert/strict';
import test from 'node:test';
import { DependencyService, KNOWN_DEPENDENCIES } from '../branches/shared/tuning/dependency-service.js';

test('KNOWN_DEPENDENCIES includes ksshaskpass', () => {
  assert.ok(KNOWN_DEPENDENCIES.some(d => d.id === 'ksshaskpass'));
});

test('checkDependency reports installed:false, supported:false for an unknown id', async () => {
  const service = new DependencyService();
  const result = await service.checkDependency('not-a-real-dependency');
  assert.deepEqual(result, { installed: false, supported: false });
});

test('checkDependency reflects real presence of ksshaskpass on this machine without throwing', async () => {
  const service = new DependencyService();
  const result = await service.checkDependency('ksshaskpass');
  assert.equal(typeof result.installed, 'boolean');
  assert.equal(typeof result.supported, 'boolean');
});

test('installDependency rejects an unknown dependency id without invoking pkexec', async () => {
  const service = new DependencyService();
  let called = false;
  service.execPkexec = async () => { called = true; return { stdout: '', stderr: '' }; };
  const result = await service.installDependency('not-a-real-dependency');
  assert.equal(result.success, false);
  assert.equal(called, false);
});

test('installDependency runs pkexec dnf install -y <package> for a known dependency', async () => {
  const service = new DependencyService();
  service.isDnfAvailable = async () => true;
  let calledArgs = null;
  service.execPkexec = async (args) => { calledArgs = args; return { stdout: 'installed', stderr: '' }; };
  const result = await service.installDependency('ksshaskpass');
  assert.equal(result.success, true);
  assert.deepEqual(calledArgs, ['dnf', 'install', '-y', 'ksshaskpass']);
});

test('reinstallDependency and removeDependency use the matching dnf subcommand', async () => {
  const service = new DependencyService();
  service.isDnfAvailable = async () => true;
  const calls = [];
  service.execPkexec = async (args) => { calls.push(args); return { stdout: '', stderr: '' }; };
  await service.reinstallDependency('ksshaskpass');
  await service.removeDependency('ksshaskpass');
  assert.deepEqual(calls[0], ['dnf', 'reinstall', '-y', 'ksshaskpass']);
  assert.deepEqual(calls[1], ['dnf', 'remove', '-y', 'ksshaskpass']);
});

test('runDnf reports unsupported when dnf is not available, without invoking pkexec', async () => {
  const service = new DependencyService();
  service.isDnfAvailable = async () => false;
  let called = false;
  service.execPkexec = async () => { called = true; return { stdout: '', stderr: '' }; };
  const result = await service.installDependency('ksshaskpass');
  assert.equal(result.success, false);
  assert.match(result.stderr, /dnf is not available/);
  assert.equal(called, false);
});

test('runDnf reports failure with stderr rather than throwing', async () => {
  const service = new DependencyService();
  service.isDnfAvailable = async () => true;
  service.execPkexec = async () => { const e = new Error('boom'); e.stderr = 'No match for argument'; throw e; };
  const result = await service.installDependency('ksshaskpass');
  assert.equal(result.success, false);
  assert.match(result.stderr, /No match for argument/);
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `node --test tests/dependency-service.test.js`
Expected: FAIL — module not found

- [ ] **Step 3: Write the implementation**

Create `branches/shared/tuning/dependency-service.js`:

```js
// Detect/install/reinstall/remove optional runtime dependencies this app
// prefers but doesn't strictly require (currently just ksshaskpass, the
// graphical askpass helper SensitiveAuthSession prefers). Every mutating
// call goes through pkexec, not sudo+askpass — ksshaskpass may not exist
// yet, so the mechanism that installs it can't depend on it being present.
import { execFile } from 'child_process';
import { promisify } from 'util';
import fs from 'fs/promises';

const execFileAsync = promisify(execFile);

export const KNOWN_DEPENDENCIES = Object.freeze([
  {
    id: 'ksshaskpass',
    label: 'ksshaskpass',
    packageName: 'ksshaskpass',
    binaryPath: '/usr/bin/ksshaskpass',
    description: 'Graphical password prompt used by the Sensitive Action confirmation flow. ' +
      "Without it, that flow falls back to pkexec, which still works but can't skip the final gate's prompt."
  }
]);

async function pathExists(candidate) {
  try {
    await fs.access(candidate);
    return true;
  } catch {
    return false;
  }
}

export class DependencyService {
  async isDnfAvailable() {
    try {
      await execFileAsync('dnf', ['--version']);
      return true;
    } catch {
      return false;
    }
  }

  async checkDependency(id) {
    const dependency = KNOWN_DEPENDENCIES.find(d => d.id === id);
    if (!dependency) return { installed: false, supported: false };
    const installed = await pathExists(dependency.binaryPath);
    const supported = await this.isDnfAvailable();
    return { installed, supported };
  }

  async execPkexec(args) {
    return execFileAsync('pkexec', args);
  }

  async installDependency(id) {
    return this.runDnf(id, 'install');
  }

  async reinstallDependency(id) {
    return this.runDnf(id, 'reinstall');
  }

  async removeDependency(id) {
    return this.runDnf(id, 'remove');
  }

  async runDnf(id, action) {
    const dependency = KNOWN_DEPENDENCIES.find(d => d.id === id);
    if (!dependency) return { success: false, stdout: '', stderr: `Unknown dependency: ${id}` };
    if (!(await this.isDnfAvailable())) {
      return { success: false, stdout: '', stderr: 'dnf is not available on this system.' };
    }
    try {
      const { stdout, stderr } = await this.execPkexec(['dnf', action, '-y', dependency.packageName]);
      return { success: true, stdout, stderr };
    } catch (error) {
      return {
        success: false,
        stdout: error?.stdout ?? '',
        stderr: error?.stderr ?? error?.message ?? String(error)
      };
    }
  }
}

export const dependencyService = new DependencyService();
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `node --test tests/dependency-service.test.js`
Expected: PASS (8 tests)

- [ ] **Step 5: Run the full suite and lint**

Run: `npm test && npm run lint`
Expected: all PASS.

- [ ] **Step 6: Commit**

```bash
git add branches/shared/tuning/dependency-service.js tests/dependency-service.test.js
git commit -m "feat: add DependencyService (install/reinstall/remove ksshaskpass via pkexec+dnf)"
```

---

## Task 4: GUI Sensitive Action confirmation flow component

**Files:**
- Create: `branches/gui/gui-sensitive-action.js`
- Modify: `branches/gui/locales/en.json`
- Modify: `branches/gui/locales/ar.json`

**Interfaces:**
- Produces: `class SensitiveActionFlow` with `constructor({ authSession })` and `async execute(descriptor, run) => {success, stdout?, stderr?, error?, cancelledByUser?}`, where `descriptor = { title, dryRunHtml, dangerHtml, actionLabel }`. Consumed by Task 6 (Kernel Params view).
- Reuses the existing `.confirm-overlay`/`.confirm-dialog`/`.confirm-actions`/`.confirm-btn`/`.confirm-btn-danger` CSS classes and the `trapFocus` helper already used by `confirmProfileApply()` in `gui-renderer.js` — no new CSS file.

- [ ] **Step 1: Add the new locale keys**

In `branches/gui/locales/en.json`, add:

```json
"sensitiveActionContinue": "Continue",
"sensitiveActionGate1": "I understand — Authenticate (1 of 2)",
"sensitiveActionGate2": "I understand — Authenticate (2 of 2)",
"sensitiveActionWait": "Please wait {seconds}s before continuing…",
"sensitiveActionReady": "Ready to continue.",
"sensitiveActionFinalCheckbox": "I understand the risks described above and want to proceed.",
"sensitiveActionExecuting": "Applying changes…"
```

In `branches/gui/locales/ar.json`, add:

```json
"sensitiveActionContinue": "متابعة",
"sensitiveActionGate1": "أفهم المخاطر — المصادقة (1 من 2)",
"sensitiveActionGate2": "أفهم المخاطر — المصادقة (2 من 2)",
"sensitiveActionWait": "الرجاء الانتظار {seconds} ثانية قبل المتابعة…",
"sensitiveActionReady": "جاهز للمتابعة.",
"sensitiveActionFinalCheckbox": "أفهم المخاطر الموضحة أعلاه وأرغب في المتابعة.",
"sensitiveActionExecuting": "جارٍ تطبيق التغييرات…"
```

- [ ] **Step 2: Create `gui-sensitive-action.js`**

Create `branches/gui/gui-sensitive-action.js`:

```js
// Reusable three-gate confirmation flow for boot/hardware-risk actions
// (currently: Kernel Parameter Manager). Reuses the existing
// .confirm-overlay/.confirm-dialog modal pattern and trapFocus already used
// by confirmProfileApply() in gui-renderer.js, rather than a new dialog
// system.
import { escapeHtml } from './gui-dom.js';
import { trapFocus } from './a11y.js';
import { t } from './i18n.js';

const GATE1_MS = 10_000;
const GATE2_MS = 10_000;
const GATE3_MS = 15_000;
const TICK_MS = 250;

export class SensitiveActionFlow {
  constructor({ authSession }) {
    this.authSession = authSession;
  }

  // descriptor: { title, dryRunHtml, dangerHtml, actionLabel }
  // run: async () => ({ success, stdout, stderr })
  async execute(descriptor, run) {
    const opener = document.activeElement;
    return new Promise((resolve) => {
      let releaseFocus = null;
      let overlay = null;
      let cancelled = false;

      const cleanup = (result) => {
        cancelled = true;
        releaseFocus?.();
        overlay?.remove();
        overlay = null;
        resolve(result);
      };

      const renderStage = (bodyHtml) => {
        overlay?.remove();
        overlay = document.createElement('div');
        overlay.className = 'confirm-overlay';
        overlay.innerHTML = `
          <div class="confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="sensitive-action-title" tabindex="-1">
            ${bodyHtml}
          </div>`;
        document.body.appendChild(overlay);
        overlay.addEventListener('click', (e) => {
          if (e.target === overlay) cleanup({ success: false, cancelledByUser: true });
        });
        const dialog = overlay.querySelector('.confirm-dialog');
        releaseFocus = trapFocus(dialog, () => cleanup({ success: false, cancelledByUser: true }), opener);
        return overlay;
      };

      const runDryRun = () => {
        renderStage(`
          <h3 id="sensitive-action-title">${escapeHtml(descriptor.title)}</h3>
          ${descriptor.dryRunHtml}
          <div class="confirm-actions">
            <button type="button" class="confirm-btn" data-sensitive-cancel>${escapeHtml(t('cancel'))}</button>
            <button type="button" class="confirm-btn confirm-btn-danger" data-sensitive-continue>${escapeHtml(t('sensitiveActionContinue'))}</button>
          </div>`);
        overlay.querySelector('[data-sensitive-cancel]').addEventListener('click', () => cleanup({ success: false, cancelledByUser: true }));
        overlay.querySelector('[data-sensitive-continue]').addEventListener('click', () => runGate(1));
        overlay.querySelector('[data-sensitive-continue]').focus();
      };

      const runGate = (gateNumber) => {
        const durationMs = gateNumber === 1 ? GATE1_MS : GATE2_MS;
        const startedAt = Date.now();
        renderStage(`
          <h3 id="sensitive-action-title">${escapeHtml(descriptor.title)}</h3>
          ${descriptor.dangerHtml}
          <p role="status" aria-live="polite" id="sensitive-gate-countdown"></p>
          <div class="confirm-actions">
            <button type="button" class="confirm-btn" data-sensitive-cancel>${escapeHtml(t('cancel'))}</button>
            <button type="button" class="confirm-btn confirm-btn-danger" data-sensitive-gate disabled>
              ${escapeHtml(t(gateNumber === 1 ? 'sensitiveActionGate1' : 'sensitiveActionGate2'))}
            </button>
          </div>`);
        overlay.querySelector('[data-sensitive-cancel]').addEventListener('click', () => cleanup({ success: false, cancelledByUser: true }));
        const gateButton = overlay.querySelector('[data-sensitive-gate]');
        const countdown = overlay.querySelector('#sensitive-gate-countdown');

        const tick = () => {
          if (cancelled) return;
          const remainingMs = Math.max(0, durationMs - (Date.now() - startedAt));
          countdown.textContent = remainingMs > 0
            ? t('sensitiveActionWait', { seconds: Math.ceil(remainingMs / 1000) })
            : t('sensitiveActionReady');
          if (remainingMs <= 0) {
            gateButton.disabled = false;
            return;
          }
          setTimeout(tick, TICK_MS);
        };
        tick();

        gateButton.addEventListener('click', async () => {
          gateButton.disabled = true;
          const auth = await this.authSession.authenticateFresh();
          if (cancelled) return;
          if (!auth.ok) {
            cleanup({ success: false, error: auth.error || 'Authentication failed or was cancelled.' });
            return;
          }
          if (gateNumber === 1) runGate(2);
          else runFinalGate();
        });
      };

      const runFinalGate = () => {
        const startedAt = Date.now();
        renderStage(`
          <h3 id="sensitive-action-title">${escapeHtml(descriptor.title)}</h3>
          ${descriptor.dangerHtml}
          <p role="status" aria-live="polite" id="sensitive-gate-countdown"></p>
          <label class="confirm-final-checkbox">
            <input type="checkbox" data-sensitive-checkbox disabled>
            ${escapeHtml(t('sensitiveActionFinalCheckbox'))}
          </label>
          <div class="confirm-actions">
            <button type="button" class="confirm-btn" data-sensitive-cancel>${escapeHtml(t('cancel'))}</button>
            <button type="button" class="confirm-btn confirm-btn-danger" data-sensitive-final disabled>
              ${escapeHtml(descriptor.actionLabel)}
            </button>
          </div>`);
        overlay.querySelector('[data-sensitive-cancel]').addEventListener('click', () => cleanup({ success: false, cancelledByUser: true }));
        const checkbox = overlay.querySelector('[data-sensitive-checkbox]');
        const finalButton = overlay.querySelector('[data-sensitive-final]');
        const countdown = overlay.querySelector('#sensitive-gate-countdown');

        const updateFinalButton = () => {
          finalButton.disabled = checkbox.disabled || !checkbox.checked;
        };

        const tick = () => {
          if (cancelled) return;
          const remainingMs = Math.max(0, GATE3_MS - (Date.now() - startedAt));
          countdown.textContent = remainingMs > 0
            ? t('sensitiveActionWait', { seconds: Math.ceil(remainingMs / 1000) })
            : t('sensitiveActionReady');
          if (remainingMs <= 0) {
            checkbox.disabled = false;
            updateFinalButton();
            return;
          }
          setTimeout(tick, TICK_MS);
        };
        tick();

        checkbox.addEventListener('change', updateFinalButton);
        finalButton.addEventListener('click', async () => {
          finalButton.disabled = true;
          renderStage(`
            <h3 id="sensitive-action-title">${escapeHtml(descriptor.title)}</h3>
            <p role="status" aria-live="assertive">${escapeHtml(t('sensitiveActionExecuting'))}</p>`);
          const result = await run();
          cleanup(result);
        });
      };

      runDryRun();
    });
  }
}
```

- [ ] **Step 3: Verify the sandboxed import graph and lint**

Run: `grep -n "^import" branches/gui/gui-sensitive-action.js`
Expected: every specifier is relative (`./gui-dom.js`, `./a11y.js`, `./i18n.js`).

Run: `npm run lint`
Expected: no errors.

Run: `python3 -c "import json; json.load(open('branches/gui/locales/en.json')); json.load(open('branches/gui/locales/ar.json')); print('ok')"`
Expected: `ok`

- [ ] **Step 4: Commit**

```bash
git add branches/gui/gui-sensitive-action.js branches/gui/locales/en.json branches/gui/locales/ar.json
git commit -m "feat: add GUI three-gate SensitiveActionFlow component"
```

---

## Task 5: GUI IPC wiring (auth, kernel params, dependencies)

**Files:**
- Modify: `branches/gui/main.js`
- Modify: `branches/gui/preload.cjs`

**Interfaces:**
- Consumes: `sensitiveAuth` (Task 1), `KNOWN_KERNEL_PARAMS`/`readCurrentCmdline`/`applyKernelParam` (Task 2), `dependencyService`/`KNOWN_DEPENDENCIES` (Task 3).
- Produces: `window.api.authenticateFresh()`, `.getKnownKernelParams()`, `.getCurrentCmdline()`, `.applyKernelParam(key, value)`, `.getKnownDependencies()`, `.checkDependency(id)`, `.installDependency(id)`, `.reinstallDependency(id)`, `.removeDependency(id)`. Consumed by Task 6, Task 7.

- [ ] **Step 1: Add the new imports to `main.js`**

Add near the other backend imports:

```js
import { powertop } from '../shared/monitoring/powertop-service.js';
import { sensitiveAuth } from '../shared/tuning/sensitive-auth.js';
import { KNOWN_KERNEL_PARAMS, readCurrentCmdline, applyKernelParam } from '../shared/tuning/kernel-cmdline-service.js';
import { dependencyService, KNOWN_DEPENDENCIES } from '../shared/tuning/dependency-service.js';
```

- [ ] **Step 2: Add the new IPC handlers**

Add after the existing `getPowertopEstimates` handler:

```js
ipcMain.handle('authenticateFresh', async () => {
  try {
    return await sensitiveAuth.authenticateFresh();
  } catch (error) {
    console.warn('IPC authenticateFresh failed:', sanitizeErrorMessage(error));
    return { ok: false, error: 'Authentication failed.' };
  }
});

ipcMain.handle('getKnownKernelParams', () => KNOWN_KERNEL_PARAMS);

ipcMain.handle('getCurrentCmdline', async () => {
  try {
    return await readCurrentCmdline();
  } catch (error) {
    console.warn('IPC getCurrentCmdline failed:', sanitizeErrorMessage(error));
    return { booted: '', pending: '' };
  }
});

ipcMain.handle('applyKernelParam', async (event, paramKey, value) => {
  try {
    return await applyKernelParam(String(paramKey ?? ''), value == null ? null : String(value), sensitiveAuth);
  } catch (error) {
    console.warn('IPC applyKernelParam failed:', sanitizeErrorMessage(error));
    return { success: false, stdout: '', stderr: 'Unexpected error applying kernel parameter.' };
  }
});

ipcMain.handle('getKnownDependencies', () => KNOWN_DEPENDENCIES);

ipcMain.handle('checkDependency', async (event, id) => {
  try {
    return await dependencyService.checkDependency(String(id ?? ''));
  } catch (error) {
    console.warn('IPC checkDependency failed:', sanitizeErrorMessage(error));
    return { installed: false, supported: false };
  }
});

ipcMain.handle('installDependency', async (event, id) => {
  try {
    return await dependencyService.installDependency(String(id ?? ''));
  } catch (error) {
    console.warn('IPC installDependency failed:', sanitizeErrorMessage(error));
    return { success: false, stdout: '', stderr: 'Unexpected error.' };
  }
});

ipcMain.handle('reinstallDependency', async (event, id) => {
  try {
    return await dependencyService.reinstallDependency(String(id ?? ''));
  } catch (error) {
    console.warn('IPC reinstallDependency failed:', sanitizeErrorMessage(error));
    return { success: false, stdout: '', stderr: 'Unexpected error.' };
  }
});

ipcMain.handle('removeDependency', async (event, id) => {
  try {
    return await dependencyService.removeDependency(String(id ?? ''));
  } catch (error) {
    console.warn('IPC removeDependency failed:', sanitizeErrorMessage(error));
    return { success: false, stdout: '', stderr: 'Unexpected error.' };
  }
});
```

- [ ] **Step 3: Expose the new channels in `preload.cjs`**

Change `ALLOWED_CHANNELS` to add:

```js
  'getTranslations', 'getProcessPower', 'getPowertopEstimates',
  'authenticateFresh', 'getKnownKernelParams', 'getCurrentCmdline', 'applyKernelParam',
  'getKnownDependencies', 'checkDependency', 'installDependency', 'reinstallDependency', 'removeDependency'
```

Add to the exposed `api` object, after `getPowertopEstimates`:

```js
  getPowertopEstimates: () => invoke('getPowertopEstimates'),
  authenticateFresh: () => invoke('authenticateFresh'),
  getKnownKernelParams: () => invoke('getKnownKernelParams'),
  getCurrentCmdline: () => invoke('getCurrentCmdline'),
  applyKernelParam: (key, value) => invoke('applyKernelParam', key, value),
  getKnownDependencies: () => invoke('getKnownDependencies'),
  checkDependency: (id) => invoke('checkDependency', id),
  installDependency: (id) => invoke('installDependency', id),
  reinstallDependency: (id) => invoke('reinstallDependency', id),
  removeDependency: (id) => invoke('removeDependency', id),
```

- [ ] **Step 4: Run the full test suite and lint**

Run: `npm test && npm run lint`
Expected: all PASS.

- [ ] **Step 5: Commit**

```bash
git add branches/gui/main.js branches/gui/preload.cjs
git commit -m "feat: wire kernel-params/dependency/auth IPC channels"
```

---

## Task 6: GUI Kernel Params tab

**Files:**
- Create: `branches/gui/gui-kernel-params.js`
- Modify: `branches/gui/enhanced-index.html`
- Modify: `branches/gui/gui-renderer.js`
- Modify: `branches/gui/locales/en.json`
- Modify: `branches/gui/locales/ar.json`

**Interfaces:**
- Consumes: `SensitiveActionFlow` (Task 4), IPC channels from Task 5.
- Produces: `class KernelParamsView` with `mount()`, `destroy()`, `refresh()`. Wired into `gui-renderer.js` the same way `PowerView`/`TimelineView` already are.

- [ ] **Step 1: Add locale keys**

In `branches/gui/locales/en.json`, add:

```json
"kernelParams": "Kernel Params",
"kernelParamsHint": "Toggle known kernel command-line parameters via grubby. Changes take effect after your next reboot.",
"kernelParamsLoading": "Loading kernel parameters…",
"kernelParamsFailed": "Failed to load kernel parameters.",
"kernelParamsEmpty": "No known kernel parameters configured.",
"kernelParamsCurrent": "Current",
"kernelParamsProposed": "Proposed",
"kernelParamsUnset": "unset",
"kernelParamsPendingReboot": "pending reboot",
"kernelParamsChange": "Change",
"kernelParamsChangeTitle": "Change {label}",
"kernelParamsValueHint": "Expected format",
"kernelParamsEnterValue": "Enter the new value (leave blank to remove this parameter):",
"kernelParamsRebootNote": "This change takes effect after your next reboot, not immediately.",
"kernelParamsApply": "Apply via grubby",
"kernelParamsSuccess": "Kernel parameter updated. It will take effect after your next reboot.",
"kernelParamsFailure": "Failed to update kernel parameter: {error}"
```

In `branches/gui/locales/ar.json`, add:

```json
"kernelParams": "معلمات النواة",
"kernelParamsHint": "التحكم في معلمات سطر أوامر النواة المعروفة عبر grubby. تسري التغييرات بعد إعادة التشغيل التالية.",
"kernelParamsLoading": "جارٍ تحميل معلمات النواة…",
"kernelParamsFailed": "فشل تحميل معلمات النواة.",
"kernelParamsEmpty": "لا توجد معلمات نواة معروفة مهيأة.",
"kernelParamsCurrent": "الحالي",
"kernelParamsProposed": "المقترح",
"kernelParamsUnset": "غير محدد",
"kernelParamsPendingReboot": "بانتظار إعادة التشغيل",
"kernelParamsChange": "تغيير",
"kernelParamsChangeTitle": "تغيير {label}",
"kernelParamsValueHint": "الصيغة المتوقعة",
"kernelParamsEnterValue": "أدخل القيمة الجديدة (اتركها فارغة لإزالة هذه المعلمة):",
"kernelParamsRebootNote": "يسري هذا التغيير بعد إعادة التشغيل التالية، وليس فوراً.",
"kernelParamsApply": "تطبيق عبر grubby",
"kernelParamsSuccess": "تم تحديث معلمة النواة. ستسري بعد إعادة التشغيل التالية.",
"kernelParamsFailure": "فشل تحديث معلمة النواة: {error}"
```

- [ ] **Step 2: Add the tab markup**

In `branches/gui/enhanced-index.html`, add the tab button right after the Power tab button (which itself follows Diagnostics):

```html
<button type="button" class="tab-btn" id="tab-power" data-tab="power" role="tab" aria-controls="power" aria-selected="false" tabindex="-1" data-i18n="power">Power</button>
<button type="button" class="tab-btn" id="tab-kernel-params" data-tab="kernel-params" role="tab" aria-controls="kernel-params" aria-selected="false" tabindex="-1" data-i18n="kernelParams">Kernel Params</button>
<button type="button" class="tab-btn" id="tab-info" data-tab="info" role="tab" aria-controls="info" aria-selected="false" tabindex="-1" data-i18n="info">Info</button>
```

Add the tab-content panel right after the Power tab-content `</div>` and before the Info tab-content:

```html
<!-- Kernel Params Tab -->
<div id="kernel-params" class="tab-content" role="tabpanel" aria-labelledby="tab-kernel-params" hidden>
  <h2 data-i18n="kernelParams">Kernel Params</h2>
  <p class="monitor-hint" data-i18n="kernelParamsHint">Toggle known kernel command-line parameters via grubby. Changes take effect after your next reboot.</p>
  <div id="kernel-params-content" role="list" aria-busy="true">
    <div class="loading">Loading kernel parameters…</div>
  </div>
</div>
```

- [ ] **Step 3: Create `gui-kernel-params.js`**

Create `branches/gui/gui-kernel-params.js`:

```js
// The GUI's Kernel Parameter Manager: lists KNOWN_KERNEL_PARAMS with
// current/pending values and routes every change through the three-gate
// SensitiveActionFlow, since these mutations are boot-risk-tier.
import { escapeHtml, loadingState, emptyState } from './gui-dom.js';
import { t } from './i18n.js';

function parseValue(cmdline, key) {
  const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(`(?:^|\\s)${escapedKey}=([^\\s]+)`).exec(cmdline ?? '');
  return match ? match[1] : null;
}

export class KernelParamsView {
  constructor({ getKnownParams, getCurrentCmdline, applyKernelParam, sensitiveActionFlow, notify }) {
    this.getKnownParams = getKnownParams;
    this.getCurrentCmdline = getCurrentCmdline;
    this.applyKernelParam = applyKernelParam;
    this.sensitiveActionFlow = sensitiveActionFlow;
    this.notify = notify;
    this.root = null;
    this.params = [];
    this.cmdline = { booted: '', pending: '' };
    this.listeners = null;
  }

  mount() {
    this.root = document.getElementById('kernel-params-content');
    if (!this.root) return;
    this.root.setAttribute('aria-busy', 'false');
    this.listeners = new AbortController();
    this.root.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-kernel-param-change]');
      if (btn) this.changeParam(btn.dataset.kernelParamChange);
    }, { signal: this.listeners.signal });
  }

  destroy() {
    this.listeners?.abort();
    this.listeners = null;
    this.root = null;
  }

  async refresh() {
    if (!this.root) return;
    this.root.setAttribute('aria-busy', 'true');
    this.root.innerHTML = loadingState(t('kernelParamsLoading'), { skeleton: true });
    try {
      const [params, cmdline] = await Promise.all([this.getKnownParams(), this.getCurrentCmdline()]);
      this.params = Array.isArray(params) ? params : [];
      this.cmdline = cmdline && typeof cmdline === 'object' ? cmdline : { booted: '', pending: '' };
    } catch (e) {
      console.warn('Kernel params fetch failed:', e);
      this.root.innerHTML = loadingState(t('kernelParamsFailed'), { error: true });
      this.root.setAttribute('aria-busy', 'false');
      return;
    }
    this.render();
  }

  render() {
    if (!this.root) return;
    if (this.params.length === 0) {
      this.root.innerHTML = emptyState(t('kernelParamsEmpty'), { icon: '⚙' });
      this.root.setAttribute('aria-busy', 'false');
      return;
    }
    const rows = this.params.map(param => {
      const bootedValue = parseValue(this.cmdline.booted, param.key);
      const pendingValue = parseValue(this.cmdline.pending, param.key);
      const pendingNote = pendingValue !== bootedValue
        ? `<span class="pill">${escapeHtml(t('kernelParamsPendingReboot'))}</span>`
        : '';
      return `
        <div class="service-item${param.dangerLevel === 'high' ? ' service-item-caution' : ''}" role="listitem">
          <div class="service-item-header">
            <div class="item-info">
              <span class="item-name">${escapeHtml(param.label)}
                <span class="impact-indicator impact-${param.dangerLevel === 'high' ? 'high' : 'medium'}">${escapeHtml(param.dangerLevel)}</span>
              </span>
              <span class="item-description">${escapeHtml(param.description)}</span>
              <span class="item-description">${escapeHtml(t('kernelParamsCurrent'))}: <code>${escapeHtml(bootedValue ?? t('kernelParamsUnset'))}</code> ${pendingNote}</span>
            </div>
            <div class="service-item-actions">
              <button type="button" class="action-btn" data-kernel-param-change="${escapeHtml(param.key)}">${escapeHtml(t('kernelParamsChange'))}</button>
            </div>
          </div>
        </div>`;
    }).join('');
    this.root.innerHTML = `<div class="services-list" role="list">${rows}</div>`;
    this.root.setAttribute('aria-busy', 'false');
  }

  async changeParam(key) {
    const param = this.params.find(p => p.key === key);
    if (!param) return;
    const bootedValue = parseValue(this.cmdline.booted, key);
    const newValue = window.prompt(
      `${param.label}\n${t('kernelParamsValueHint')}: ${param.valueHint}\n\n${t('kernelParamsEnterValue')}`,
      bootedValue ?? ''
    );
    if (newValue === null) return; // user cancelled the prompt
    const trimmed = newValue.trim();
    const nextValue = trimmed.length === 0 ? null : trimmed;

    const descriptor = {
      title: t('kernelParamsChangeTitle', { label: param.label }),
      dryRunHtml: `
        <p>${escapeHtml(param.effect)}</p>
        <p><strong>${escapeHtml(t('kernelParamsCurrent'))}:</strong> <code>${escapeHtml(bootedValue ?? t('kernelParamsUnset'))}</code></p>
        <p><strong>${escapeHtml(t('kernelParamsProposed'))}:</strong> <code>${escapeHtml(nextValue ?? t('kernelParamsUnset'))}</code></p>
        <p class="confirm-risks">${escapeHtml(t('kernelParamsRebootNote'))}</p>`,
      dangerHtml: `
        <p class="confirm-risks"><strong>${escapeHtml(t('pleaseNote'))}</strong></p>
        <p>${escapeHtml(param.sideEffects)}</p>`,
      actionLabel: t('kernelParamsApply')
    };

    const result = await this.sensitiveActionFlow.execute(descriptor, () => this.applyKernelParam(key, nextValue));
    if (result.cancelledByUser) return;
    if (result.success) {
      this.notify(t('kernelParamsSuccess'), 'success');
    } else {
      this.notify(t('kernelParamsFailure', { error: result.stderr || result.error || 'unknown error' }), 'error');
    }
    await this.refresh();
  }
}
```

- [ ] **Step 4: Wire it into `gui-renderer.js`**

Add the import after the `PowerView` import:

```js
import { PowerView } from './gui-power.js';
import { SensitiveActionFlow } from './gui-sensitive-action.js';
import { KernelParamsView } from './gui-kernel-params.js';
```

Find the constructor's `this.power = new PowerView({...});` block and add right after it:

```js
    this.sensitiveActionFlow = new SensitiveActionFlow({
      authSession: { authenticateFresh: () => window.api.authenticateFresh() }
    });
    this.kernelParams = new KernelParamsView({
      getKnownParams: () => recovery.run('kernel-params', () => window.api.getKnownKernelParams(), { retries: 1 }),
      getCurrentCmdline: () => recovery.run('cmdline', () => window.api.getCurrentCmdline(), { retries: 1 }),
      applyKernelParam: (key, value) => window.api.applyKernelParam(key, value),
      sensitiveActionFlow: this.sensitiveActionFlow,
      notify: (message, type) => this.showNotification(message, type)
    });
```

Find `this.power.mount();` and add right after it: `this.kernelParams.mount();`

Find `this.power?.destroy?.();` and add right after it: `this.kernelParams?.destroy?.();`

Find `refreshPower() { return this.power.refresh(); }` and add right after it:

```js
  refreshKernelParams() {
    return this.kernelParams.refresh();
  }
```

Find `if (tab === 'power') { ... }` in `switchTab` and add right after it:

```js
    if (tab === 'kernel-params') {
      this.refreshKernelParams()?.catch?.(err => console.warn('Kernel params lazy refresh failed:', err));
    }
```

- [ ] **Step 5: Verify the sandboxed import graph, run the full suite, and lint**

Run: `node --test tests/gui-import-graph.test.js`
Expected: PASS (`gui-kernel-params.js` and `gui-sensitive-action.js` only import `./gui-dom.js`, `./a11y.js`, `./i18n.js` — all relative/browser-safe).

Run: `npm test && npm run lint`
Expected: all PASS.

- [ ] **Step 6: Commit**

```bash
git add branches/gui/gui-kernel-params.js branches/gui/enhanced-index.html branches/gui/gui-renderer.js \
  branches/gui/locales/en.json branches/gui/locales/ar.json
git commit -m "feat: add GUI Kernel Params tab, gated by the three-gate SensitiveActionFlow"
```

---

## Task 7: GUI Dependencies tab

**Files:**
- Create: `branches/gui/gui-dependencies.js`
- Modify: `branches/gui/enhanced-index.html`
- Modify: `branches/gui/gui-renderer.js`
- Modify: `branches/gui/locales/en.json`
- Modify: `branches/gui/locales/ar.json`

**Interfaces:**
- Consumes: IPC channels from Task 5.
- Produces: `class DependenciesView` with `mount()`, `destroy()`, `refresh()`.

- [ ] **Step 1: Add locale keys**

In `branches/gui/locales/en.json`, add:

```json
"dependencies": "Dependencies",
"dependenciesHint": "Optional helpers this app can use for safer privileged actions.",
"dependenciesLoading": "Checking dependency status…",
"dependenciesInstalled": "Installed",
"dependenciesNotInstalled": "Not installed",
"dependenciesUnsupported": "dnf is not available on this system — install/remove is unsupported here.",
"dependenciesInstall": "Install",
"dependenciesReinstall": "Reinstall",
"dependenciesRemove": "Remove",
"dependenciesConfirmInstall": "Run: pkexec dnf install -y ksshaskpass?",
"dependenciesConfirmReinstall": "Run: pkexec dnf reinstall -y ksshaskpass?",
"dependenciesConfirmRemove": "Run: pkexec dnf remove -y ksshaskpass?",
"dependenciesSuccess": "Done.",
"dependenciesFailure": "Failed: {error}"
```

In `branches/gui/locales/ar.json`, add:

```json
"dependencies": "التبعيات",
"dependenciesHint": "أدوات مساعدة اختيارية يمكن للتطبيق استخدامها لإجراءات مميزة أكثر أماناً.",
"dependenciesLoading": "جارٍ التحقق من حالة التبعية…",
"dependenciesInstalled": "مثبت",
"dependenciesNotInstalled": "غير مثبت",
"dependenciesUnsupported": "dnf غير متاح على هذا النظام — التثبيت/الإزالة غير مدعومة هنا.",
"dependenciesInstall": "تثبيت",
"dependenciesReinstall": "إعادة تثبيت",
"dependenciesRemove": "إزالة",
"dependenciesConfirmInstall": "تشغيل: pkexec dnf install -y ksshaskpass؟",
"dependenciesConfirmReinstall": "تشغيل: pkexec dnf reinstall -y ksshaskpass؟",
"dependenciesConfirmRemove": "تشغيل: pkexec dnf remove -y ksshaskpass؟",
"dependenciesSuccess": "تم.",
"dependenciesFailure": "فشل: {error}"
```

- [ ] **Step 2: Add the tab markup**

In `branches/gui/enhanced-index.html`, add the tab button right after the Kernel Params tab button:

```html
<button type="button" class="tab-btn" id="tab-kernel-params" data-tab="kernel-params" role="tab" aria-controls="kernel-params" aria-selected="false" tabindex="-1" data-i18n="kernelParams">Kernel Params</button>
<button type="button" class="tab-btn" id="tab-dependencies" data-tab="dependencies" role="tab" aria-controls="dependencies" aria-selected="false" tabindex="-1" data-i18n="dependencies">Dependencies</button>
<button type="button" class="tab-btn" id="tab-info" data-tab="info" role="tab" aria-controls="info" aria-selected="false" tabindex="-1" data-i18n="info">Info</button>
```

Add the tab-content panel right after the Kernel Params tab-content `</div>` and before the Info tab-content:

```html
<!-- Dependencies Tab -->
<div id="dependencies" class="tab-content" role="tabpanel" aria-labelledby="tab-dependencies" hidden>
  <h2 data-i18n="dependencies">Dependencies</h2>
  <p class="monitor-hint" data-i18n="dependenciesHint">Optional helpers this app can use for safer privileged actions.</p>
  <div id="dependencies-content" role="list" aria-busy="true">
    <div class="loading">Checking dependency status…</div>
  </div>
</div>
```

- [ ] **Step 3: Create `gui-dependencies.js`**

Create `branches/gui/gui-dependencies.js`:

```js
// The GUI's Dependency Manager: install/reinstall/remove the optional
// ksshaskpass helper the SensitiveActionFlow prefers. Uses a single native
// confirm dialog (not the three-gate flow) — this is the lighter tier,
// reversible, no boot/hardware risk.
import { escapeHtml, loadingState } from './gui-dom.js';
import { t } from './i18n.js';

const CONFIRM_KEYS = {
  install: 'dependenciesConfirmInstall',
  reinstall: 'dependenciesConfirmReinstall',
  remove: 'dependenciesConfirmRemove'
};

export class DependenciesView {
  constructor({ checkDependency, installDependency, reinstallDependency, removeDependency, notify }) {
    this.checkDependency = checkDependency;
    this.installDependency = installDependency;
    this.reinstallDependency = reinstallDependency;
    this.removeDependency = removeDependency;
    this.notify = notify;
    this.root = null;
    this.status = { installed: false, supported: false };
    this.listeners = null;
  }

  mount() {
    this.root = document.getElementById('dependencies-content');
    if (!this.root) return;
    this.root.setAttribute('aria-busy', 'false');
    this.listeners = new AbortController();
    this.root.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-dependency-action]');
      if (btn) this.runAction(btn.dataset.dependencyAction);
    }, { signal: this.listeners.signal });
  }

  destroy() {
    this.listeners?.abort();
    this.listeners = null;
    this.root = null;
  }

  async refresh() {
    if (!this.root) return;
    this.root.setAttribute('aria-busy', 'true');
    this.root.innerHTML = loadingState(t('dependenciesLoading'), { skeleton: true });
    try {
      this.status = await this.checkDependency('ksshaskpass');
    } catch (e) {
      console.warn('Dependency check failed:', e);
      this.status = { installed: false, supported: false };
    }
    this.render();
  }

  async runAction(action) {
    if (!window.confirm(t(CONFIRM_KEYS[action]))) return;
    const method = { install: this.installDependency, reinstall: this.reinstallDependency, remove: this.removeDependency }[action];
    const result = await method('ksshaskpass');
    this.notify(result.success ? t('dependenciesSuccess') : t('dependenciesFailure', { error: result.stderr || 'unknown error' }), result.success ? 'success' : 'error');
    await this.refresh();
  }

  render() {
    if (!this.root) return;
    const { installed, supported } = this.status;
    const statusPill = installed
      ? `<span class="pill pill-on">${escapeHtml(t('dependenciesInstalled'))}</span>`
      : `<span class="pill pill-off">${escapeHtml(t('dependenciesNotInstalled'))}</span>`;
    const actions = !supported
      ? `<p class="empty-state-hint">${escapeHtml(t('dependenciesUnsupported'))}</p>`
      : installed
        ? `<button type="button" class="action-btn" data-dependency-action="reinstall">${escapeHtml(t('dependenciesReinstall'))}</button>
           <button type="button" class="action-btn" data-dependency-action="remove">${escapeHtml(t('dependenciesRemove'))}</button>`
        : `<button type="button" class="action-btn" data-dependency-action="install">${escapeHtml(t('dependenciesInstall'))}</button>`;

    this.root.innerHTML = `
      <div class="service-item" role="listitem">
        <div class="service-item-header">
          <div class="item-info">
            <span class="item-name">ksshaskpass ${statusPill}</span>
            <span class="item-description">${escapeHtml(t('dependenciesHint'))}</span>
          </div>
          <div class="service-item-actions">${actions}</div>
        </div>
      </div>`;
    this.root.setAttribute('aria-busy', 'false');
  }
}
```

- [ ] **Step 4: Wire it into `gui-renderer.js`**

Add the import after the `KernelParamsView` import:

```js
import { KernelParamsView } from './gui-kernel-params.js';
import { DependenciesView } from './gui-dependencies.js';
```

Find the `this.kernelParams = new KernelParamsView({...});` block and add right after it:

```js
    this.dependencies = new DependenciesView({
      checkDependency: (id) => window.api.checkDependency(id),
      installDependency: (id) => window.api.installDependency(id),
      reinstallDependency: (id) => window.api.reinstallDependency(id),
      removeDependency: (id) => window.api.removeDependency(id),
      notify: (message, type) => this.showNotification(message, type)
    });
```

Find `this.kernelParams.mount();` and add right after it: `this.dependencies.mount();`

Find `this.kernelParams?.destroy?.();` and add right after it: `this.dependencies?.destroy?.();`

Find `refreshKernelParams() { return this.kernelParams.refresh(); }` and add right after it:

```js
  refreshDependencies() {
    return this.dependencies.refresh();
  }
```

Find the `if (tab === 'kernel-params') { ... }` block in `switchTab` and add right after it:

```js
    if (tab === 'dependencies') {
      this.refreshDependencies()?.catch?.(err => console.warn('Dependencies lazy refresh failed:', err));
    }
```

- [ ] **Step 5: Verify the sandboxed import graph, run the full suite, and lint**

Run: `node --test tests/gui-import-graph.test.js`
Expected: PASS.

Run: `npm test && npm run lint`
Expected: all PASS.

- [ ] **Step 6: Commit**

```bash
git add branches/gui/gui-dependencies.js branches/gui/enhanced-index.html branches/gui/gui-renderer.js \
  branches/gui/locales/en.json branches/gui/locales/ar.json
git commit -m "feat: add GUI Dependencies tab (install/reinstall/remove ksshaskpass)"
```

---

## Task 8: TUI Sensitive Action confirmation flow

**Files:**
- Create: `branches/tui/sensitive-action-flow.js`

**Interfaces:**
- Produces: `runSensitiveActionFlow(tui, authSession, descriptor, run) => {success, stdout?, stderr?, error?, cancelledByUser?}`, where `descriptor = { title, dryRunLines: string[], dangerLines: string[], actionLabel }`. Consumed by Task 9.
- Follows `showDiagnostics()`'s `this.ask()`-loop convention, not raw-mode — these are deliberately slow, text-heavy, sequential screens. The checkbox-equivalent for the final gate is "type the word `confirm`" rather than a checkbox widget, since a terminal has no native checkbox — this still forces a deliberate, non-accidental gesture (can't happen from a stray Enter/y keypress).

- [ ] **Step 1: Create `sensitive-action-flow.js`**

Create `branches/tui/sensitive-action-flow.js`:

```js
// Terminal rendering for the shared three-gate confirmation flow. Uses
// this.ask()-style line input (like showDiagnostics()), not raw-mode —
// these are deliberately slow, text-heavy screens, not a live chart.
const GATE1_MS = 10_000;
const GATE2_MS = 10_000;
const GATE3_MS = 15_000;

async function waitSeconds(tui, ms) {
  const seconds = Math.ceil(ms / 1000);
  for (let remaining = seconds; remaining > 0; remaining--) {
    process.stdout.write(`\r${tui.theme.dim}Please wait ${remaining}s...${tui.theme.reset}   `);
    await tui.delay(1000);
  }
  process.stdout.write(`\r${' '.repeat(40)}\r`);
}

// descriptor: { title, dryRunLines: string[], dangerLines: string[], actionLabel }
// run: async () => ({ success, stdout, stderr })
export async function runSensitiveActionFlow(tui, authSession, descriptor, run) {
  const { bold, dim, reset, danger } = tui.theme;

  tui.clear();
  tui.printHeader();
  console.log(`${bold}${descriptor.title}${reset}\n`);
  descriptor.dryRunLines.forEach(line => console.log(line));
  console.log(`\n${dim}Commands: y continue · Enter/n cancel${reset}`);
  const proceed = (await tui.ask(`${tui.theme.primary}> ${reset}`)).toLowerCase();
  if (proceed !== 'y') return { success: false, cancelledByUser: true };

  for (const gateNumber of [1, 2]) {
    tui.clear();
    tui.printHeader();
    console.log(`${danger}${bold}⚠ ${descriptor.title} — Gate ${gateNumber} of 2${reset}\n`);
    descriptor.dangerLines.forEach(line => console.log(line));
    console.log('');
    await waitSeconds(tui, gateNumber === 1 ? GATE1_MS : GATE2_MS);
    console.log(`${dim}Authenticating (${gateNumber} of 2)...${reset}`);
    const auth = await authSession.authenticateFresh();
    if (!auth.ok) {
      tui.showError(`Authentication failed: ${auth.error || 'cancelled'}`);
      await tui.pause();
      return { success: false, error: auth.error || 'Authentication failed or was cancelled.' };
    }
  }

  tui.clear();
  tui.printHeader();
  console.log(`${danger}${bold}⚠ ${descriptor.title} — Final confirmation${reset}\n`);
  descriptor.dangerLines.forEach(line => console.log(line));
  console.log('');
  await waitSeconds(tui, GATE3_MS);
  console.log(`${dim}Type the word "confirm" to proceed, anything else to cancel.${reset}`);
  const finalAnswer = (await tui.ask(`${tui.theme.primary}> ${reset}`)).toLowerCase();
  if (finalAnswer !== 'confirm') return { success: false, cancelledByUser: true };

  console.log(`\n${dim}${descriptor.actionLabel}...${reset}`);
  const result = await run();
  return result;
}
```

- [ ] **Step 2: Run lint**

Run: `npx eslint branches/tui/sensitive-action-flow.js`
Expected: no errors.

- [ ] **Step 3: Commit**

```bash
git add branches/tui/sensitive-action-flow.js
git commit -m "feat: add TUI three-gate SensitiveActionFlow"
```

---

## Task 9: TUI Kernel Params screen (`k` key)

**Files:**
- Modify: `branches/tui/tui-app.js`

**Interfaces:**
- Consumes: `runSensitiveActionFlow` (Task 8), `sensitiveAuth` (Task 1), `KNOWN_KERNEL_PARAMS`/`readCurrentCmdline`/`parseCmdlineValue`/`applyKernelParam` (Task 2).

- [ ] **Step 1: Add the imports**

Add near the other shared-monitoring/tuning imports:

```js
import { sensitiveAuth } from '../shared/tuning/sensitive-auth.js';
import {
  KNOWN_KERNEL_PARAMS, readCurrentCmdline, parseCmdlineValue, applyKernelParam
} from '../shared/tuning/kernel-cmdline-service.js';
import { runSensitiveActionFlow } from './sensitive-action-flow.js';
```

- [ ] **Step 2: Add the `'k'` main-menu shortcut**

Find:

```js
      case 'p': await this.showPower(); break;
```

Change to:

```js
      case 'p': await this.showPower(); break;
      case 'k': await this.showKernelParams(); break;
```

- [ ] **Step 3: Update the compact-menu, detailed-menu, and help-screen strings**

Find (compact menu):

```js
        `${dim}6 Custom · 7 Services · 8 Processes · 9 Themes · m Monitor · g Diagnostics · p Power · ` +
```

Change to:

```js
        `${dim}6 Custom · 7 Services · 8 Processes · 9 Themes · m Monitor · g Diagnostics · p Power · k Kernel Params · ` +
```

Find (detailed menu):

```js
    console.log(`│  p. 🔋 ${bold}Power${reset} ${dim}— estimated per-process CPU/GPU power draw${reset}`);
```

Add right after:

```js
    console.log(`│  k. ⚙️  ${bold}Kernel Params${reset} ${dim}— boot-time parameters via grubby (careful!)${reset}`);
```

Find (help screen):

```js
    console.log(`│   ${dim}p${reset}               ${dim}—${reset} Per-Process Power`);
```

Add right after:

```js
    console.log(`│   ${dim}k${reset}               ${dim}—${reset} Kernel Parameter Manager`);
```

- [ ] **Step 4: Add the `showKernelParams()` method**

Add this new method right after `showPower()`:

```js
  async showKernelParams() {
    while (this.running) {
      this.clear();
      this.printHeader();
      const { bold, dim, reset } = this.theme;
      console.log(`${bold}⚙ Kernel Parameter Manager${reset}`);
      console.log(`${dim}Manage known kernel command-line parameters via grubby. Changes take effect after reboot.${reset}\n`);

      const cmdline = await readCurrentCmdline();
      KNOWN_KERNEL_PARAMS.forEach((param, idx) => {
        const value = parseCmdlineValue(cmdline.booted, param.key);
        console.log(`${String(idx + 1).padStart(2)}. ${param.label.padEnd(45)} ${dim}=${reset} ${value ?? dim + 'unset' + reset}`);
      });

      console.log(`\n${dim}Commands: <number> change · Enter back${reset}`);
      const answer = (await this.ask(`${this.theme.primary}> ${reset}`)).toLowerCase();
      if (!this.running || answer === '') return;

      const index = parseInt(answer, 10) - 1;
      const param = KNOWN_KERNEL_PARAMS[index];
      if (!param) {
        this.showWarning(`Unknown option: ${answer}`);
        await this.delay(800);
        continue;
      }

      const cmdlineNow = await readCurrentCmdline();
      const currentValue = parseCmdlineValue(cmdlineNow.booted, param.key);
      const newValueInput = (await this.ask(
        `${param.label} (${param.valueHint})\nCurrent: ${currentValue ?? 'unset'}\nNew value (blank to remove): `
      )).trim();
      const nextValue = newValueInput.length === 0 ? null : newValueInput;

      const result = await runSensitiveActionFlow(
        this,
        sensitiveAuth,
        {
          title: `Change ${param.label}`,
          dryRunLines: [
            `${dim}${param.effect}${this.theme.reset}`,
            `Current: ${currentValue ?? 'unset'}`,
            `Proposed: ${nextValue ?? 'unset'}`,
            `${this.theme.warning}Changes take effect after your next reboot.${this.theme.reset}`
          ],
          dangerLines: [param.sideEffects, `${dim}This modifies your kernel boot configuration via grubby.${this.theme.reset}`],
          actionLabel: 'Applying change'
        },
        () => applyKernelParam(param.key, nextValue, sensitiveAuth)
      );

      if (result.cancelledByUser) continue;
      if (result.success) {
        this.reportResult(result, 'Kernel parameter updated (effective after reboot)');
      } else {
        this.showError(`Failed to update kernel parameter: ${result.error || result.stderr}`);
      }
      await this.pause();
    }
  }
```

- [ ] **Step 5: Run the full test suite and lint**

Run: `npm test && npm run lint`
Expected: all PASS.

- [ ] **Step 6: Manual smoke test (dry-run stage only — do not complete a real grubby mutation)**

Run: `npm run start:tui`
Expected: press `k`; the screen lists all `KNOWN_KERNEL_PARAMS` with their currently-booted values (matching `/proc/cmdline`). Pick one, enter a value, confirm through the dry-run screen (`y`), and observe gate 1's 10-second countdown and danger text render correctly. **Press `n`/Enter at the dry-run stage, or let the flow reach an authentication prompt and cancel it there, rather than completing a real `grubby` mutation during this smoke test** — verifying the UI/timing/copy is the goal here, not actually changing this machine's boot configuration as a side effect of testing.

- [ ] **Step 7: Commit**

```bash
git add branches/tui/tui-app.js
git commit -m "feat: add TUI Kernel Params screen (k key), gated by the three-gate flow"
```

---

## Task 10: TUI Dependencies screen (`s` key)

**Files:**
- Modify: `branches/tui/tui-app.js`

**Interfaces:**
- Consumes: `dependencyService`/`KNOWN_DEPENDENCIES` (Task 3).

- [ ] **Step 1: Add the import**

Add near the other shared imports:

```js
import { dependencyService, KNOWN_DEPENDENCIES } from '../shared/tuning/dependency-service.js';
```

- [ ] **Step 2: Add the `'s'` main-menu shortcut**

Find:

```js
      case 'k': await this.showKernelParams(); break;
```

Change to:

```js
      case 'k': await this.showKernelParams(); break;
      case 's': await this.showDependencies(); break;
```

- [ ] **Step 3: Update the compact-menu, detailed-menu, and help-screen strings**

Find (compact menu):

```js
        `${dim}6 Custom · 7 Services · 8 Processes · 9 Themes · m Monitor · g Diagnostics · p Power · k Kernel Params · ` +
```

Change to:

```js
        `${dim}6 Custom · 7 Services · 8 Processes · 9 Themes · m Monitor · g Diagnostics · p Power · k Kernel Params · s Setup · ` +
```

Find (detailed menu):

```js
    console.log(`│  k. ⚙️  ${bold}Kernel Params${reset} ${dim}— boot-time parameters via grubby (careful!)${reset}`);
```

Add right after:

```js
    console.log(`│  s. 🧩 ${bold}Dependencies${reset} ${dim}— install/remove optional helpers (ksshaskpass)${reset}`);
```

Find (help screen):

```js
    console.log(`│   ${dim}k${reset}               ${dim}—${reset} Kernel Parameter Manager`);
```

Add right after:

```js
    console.log(`│   ${dim}s${reset}               ${dim}—${reset} Dependencies`);
```

- [ ] **Step 4: Add the `showDependencies()` method**

Add this new method right after `showKernelParams()`:

```js
  async showDependencies() {
    while (this.running) {
      this.clear();
      this.printHeader();
      const { bold, dim, reset, success, danger } = this.theme;
      console.log(`${bold}🧩 Dependencies${reset}`);
      console.log(`${dim}Optional helpers this app can use for safer privileged actions.${reset}\n`);

      for (const dep of KNOWN_DEPENDENCIES) {
        const status = await dependencyService.checkDependency(dep.id);
        const marker = status.installed ? `${success}[installed]${reset}` : `${dim}[not installed]${reset}`;
        console.log(`${marker} ${dep.label} ${dim}— ${dep.description}${reset}`);
      }

      const dnfAvailable = await dependencyService.isDnfAvailable();
      if (!dnfAvailable) {
        console.log(`\n${danger}dnf is not available on this system — install/remove is unsupported here.${reset}`);
      }

      console.log(`\n${dim}Commands: i install · r reinstall · x remove · Enter back${reset}`);
      const answer = (await this.ask(`${this.theme.primary}> ${reset}`)).toLowerCase();
      if (!this.running || answer === '') return;
      if (!['i', 'r', 'x'].includes(answer)) {
        this.showWarning(`Unknown option: ${answer}`);
        await this.delay(800);
        continue;
      }
      if (!dnfAvailable) {
        this.showWarning('dnf is not available on this system.');
        await this.delay(800);
        continue;
      }

      const actionLabel = { i: 'install', r: 'reinstall', x: 'remove' }[answer];
      console.log(`\n${dim}This will run: pkexec dnf ${actionLabel} -y ksshaskpass${reset}`);
      const confirmAnswer = (await this.ask('Proceed? (y/N) ')).toLowerCase();
      if (confirmAnswer !== 'y') continue;

      const method = { i: 'installDependency', r: 'reinstallDependency', x: 'removeDependency' }[answer];
      const result = await dependencyService[method]('ksshaskpass');
      this.reportResult(result, `ksshaskpass ${actionLabel} ${result.success ? 'succeeded' : 'failed'}`);
      await this.pause();
    }
  }
```

- [ ] **Step 5: Run the full test suite and lint**

Run: `npm test && npm run lint`
Expected: all PASS.

- [ ] **Step 6: Manual smoke test**

Run: `npm run start:tui`
Expected: press `s`; the screen shows `ksshaskpass`'s real installed/not-installed status on this machine (should show `[installed]` on this machine, per Task 3's design-time confirmation). Press Enter to go back without triggering install/reinstall/remove (those require a real `pkexec` password prompt — fine to test interactively yourself afterward if you want to confirm the full path, but not necessary for this smoke test since Task 3's unit tests already cover the dnf-argument-building logic).

- [ ] **Step 7: Commit**

```bash
git add branches/tui/tui-app.js
git commit -m "feat: add TUI Dependencies screen (s key)"
```

---

## Task 11: Packaging note (`electron-builder` RPM `depends`)

**Files:**
- Modify: `package.json`

**Interfaces:** none (packaging metadata only).

- [ ] **Step 1: Add a minimal `build` config**

In `package.json`, add a `"build"` key (electron-builder reads this automatically; it is separate from the existing `"scripts"` and `"dependencies"` keys). Insert it as a top-level key, e.g. right after `"keywords"`:

```json
  "build": {
    "appId": "com.performancemodemanager.app",
    "linux": {
      "target": ["rpm"],
      "category": "System",
      "depends": ["ksshaskpass"]
    }
  }
```

This declares `ksshaskpass` as an RPM dependency so a `dnf`-installed package pulls it in automatically. **This does not change how the app runs today** — the app never assumes the dependency landed (that's exactly what Task 3/Task 7/Task 10's Dependency Manager is for, and `SensitiveAuthSession` already falls back to `pkexec` if it's missing regardless of why). A full Flatpak manifest is out of scope for this pass — see the design doc's Non-goals for why (no existing Flatpak manifest in this repo, and host privilege escalation from inside a Flatpak sandbox is a separate, larger undertaking involving `flatpak-spawn --host` or a portal).

- [ ] **Step 2: Validate `package.json` is still valid JSON and existing scripts are untouched**

Run: `python3 -c "import json; json.load(open('package.json')); print('ok')"`
Expected: `ok`

Run: `npm test && npm run lint`
Expected: all PASS (this change doesn't touch any code path `npm test`/`npm run lint` execute).

- [ ] **Step 3: Commit**

```bash
git add package.json
git commit -m "chore: declare ksshaskpass as an electron-builder RPM dependency"
```

---

## Task 12: Final integration pass

**Files:**
- Modify: `AGENTS.md`

**Interfaces:** none (documentation + verification only).

- [ ] **Step 1: Run the full suite one more time**

Run: `npm test`
Expected: all tests PASS, including the 23 new unit tests added across Tasks 1–3 (7 + 8 + 8).

Run: `npm run lint`
Expected: no errors.

- [ ] **Step 2: Update `AGENTS.md` §3**

Add a new bullet to the "Already implemented" list:

```markdown
- ✅ Sensitive Action Confirmation Flow, Kernel Parameter Manager, Dependency Manager
  (uncommitted as of this writing — see the note above): `branches/shared/tuning/
  {sensitive-auth,kernel-cmdline-service,dependency-service}.js`. This app's first
  boot/hardware-risk-tier mutation: a three-gate human confirmation (dry-run → two
  fresh sudo+ksshaskpass/pkexec authentications → 15s+checkbox final gate, no further
  prompt) gates a curated, grubby-based kernel command-line parameter manager.
  **Important:** this system uses Fedora BLS — `/etc/default/grub`'s `GRUB_CMDLINE_LINUX`
  is empty and two leftover lines in it are inert; the real source is
  `/etc/kernel/cmdline`, and `grubby --update-kernel=ALL` is the correct write path, not
  hand-editing GRUB config. **Documented, unverified-in-this-session assumption:** gate 3
  skipping a third prompt relies on sudo's credential cache surviving across separate
  `execFile('sudo', ...)` calls without a controlling TTY — confirmed to work in principle
  (ksshaskpass present, sudo confirmed to require an askpass helper here) but never run
  through end-to-end with a real password, since doing that automatically would defeat the
  human-in-the-loop point of the feature. If gate 3 does prompt in practice, that's a safe
  degradation, not a bug. GUI tabs: "Kernel Params", "Dependencies". TUI screens: `k`, `s`.
```

Update the `Last updated:` line near the top of `AGENTS.md` to reflect this addition (keep the existing note that work may be uncommitted — check `git status`).

- [ ] **Step 3: Commit**

```bash
git add AGENTS.md
git commit -m "docs: record Sensitive Action Flow / Kernel Parameter Manager / Dependency Manager in AGENTS.md"
```
