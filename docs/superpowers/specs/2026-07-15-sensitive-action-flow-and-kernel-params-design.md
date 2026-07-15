# Sensitive Action Confirmation Flow, Kernel Parameter Manager, Dependency Manager — Design

## Context

This adds the first *mutating*, boot/hardware-risk-tier capability to an app whose every existing mutation (governor changes, service start/stop, swappiness) is deliberately runtime-only and reversible. A bad kernel command-line parameter, or a hasty click on "delete this kernel image," can leave the machine unbootable — a categorically different failure mode than anything `TuningService` has ever risked. This spec covers three pieces, built together because the second and third exist to support the first's actual use case:

1. **Sensitive Action Confirmation Flow** — a reusable, three-gate human-confirmation component (GUI + TUI) for actions in this risk tier.
2. **Kernel Parameter Manager** — the first real feature that uses it: a curated GUI/TUI panel for toggling known-safe(ish) kernel command-line parameters via `grubby`.
3. **Dependency Manager** — a GUI tab / TUI screen to install, reinstall, or remove the optional `ksshaskpass` helper the confirmation flow prefers, with `pkexec` always available as a fallback if it's missing.

**Scope:** `branches/shared/tuning/`, `branches/gui/`, `branches/tui/`, `tests/`, plus a small `electron-builder` packaging note. No changes to Monitoring or Diagnosis.

## Research findings that shape this design (all read-only, verified on the actual target machine)

- **This system is Fedora with BLS (Boot Loader Specification) enabled** (`GRUB_ENABLE_BLSCFG=true` in `/etc/default/grub`). Its `GRUB_CMDLINE_LINUX=""` is empty, and two bare lines below it (`i2c_designware.disable_runtime_pm=1`, `designware.bus_freq_hz=400000`) sit outside any variable assignment — **they are inert**; a previous hand-edit assumed classic GRUB cmdline editing, which doesn't work on a BLS system. The real, authoritative source is `/etc/kernel/cmdline`, confirmed to match the actual booted `/proc/cmdline` exactly. **Conclusion: the Kernel Parameter Manager targets `grubby --update-kernel=ALL --args=...` / `--remove-args=...`, never hand-edits `/etc/default/grub` or runs `grub2-mkconfig` directly.** `grubby` is present and is the Fedora-native tool for exactly this.
- **`pkexec` is present, and a live KDE PolicyKit authentication agent is running** (`polkit-kde-authentication-agent-1`), so `pkexec <cmd>` shows a native graphical password dialog today, with no app-side setup.
- **`ksshaskpass` (KDE's graphical sudo/ssh askpass helper) is already installed** on this machine. `sudo` itself confirmed it requires a terminal or an askpass helper when run non-interactively (verified by trying `sudo -l` outside a TTY — it correctly refused and named the two supported alternatives).
- **`sudo`'s credential cache is the mechanism that satisfies "gate 3 requires no sudo prompt"** without inventing anything new: `sudo -k` (invalidate) then `SUDO_ASKPASS=<helper> sudo -A -v` forces a fresh graphical prompt (used for gates 1 and 2); a later plain `sudo <command>` within the default ~5-minute `timestamp_timeout` reuses gate 2's authentication silently. This needed no custom PolicyKit `.policy` file (which would have required new system-level packaging this app has never done) — it only needed a graphical askpass helper, which `ksshaskpass` already provides. If no askpass helper is found, everything falls back to `pkexec`, which still works but can't skip gate 3's prompt (documented, graceful degradation, not a broken feature).
- **`dnf`, `flatpak`, and `rpmbuild` are all present**, but this repo currently has **no RPM spec, no Flatpak manifest, and no `electron-builder` build config at all** (`package.json` only lists it as a devDependency with a bare `electron-builder` CLI call). A fully-working, testable Flatpak package with host privilege escalation (which needs `flatpak-spawn --host` or a portal, since Flatpak sandboxes have no direct `pkexec`/D-Bus PolicyKit access by default) is a substantially larger, separate packaging undertaking than anything else in this spec, and isn't something that can be verified end-to-end in this environment. **This spec adds a minimal, real `electron-builder` Linux/RPM `depends` entry for `ksshaskpass`; it documents the Flatpak gap explicitly rather than half-building an unverifiable manifest.**

## Goals

1. `SensitiveAuthSession` (shared, Node): forces two distinct fresh authentications, then runs the real privileged command using the second authentication's still-valid cache — no custom system packaging required.
2. A reusable three-gate confirmation flow on both frontends: dry-run preview (always shown, never skippable) → Gate 1 (danger explanation, 10s-disabled button, fresh auth) → Gate 2 (danger explanation, 10s-disabled button, fresh auth) → Gate 3 (15s-disabled checkbox + button, both gated by the timer, no further prompt) → execute → report result.
3. Kernel Parameter Manager: a curated database of known parameters (including `amdgpu.dcdebugmask`, `i2c_designware.disable_runtime_pm`, `amdgpu.abmlevel`) with description/effect/danger-level/side-effects, a read side showing currently-booted vs. currently-configured values, and a write side that runs `grubby` through the full three-gate flow.
4. Dependency Manager: detect/install/reinstall/remove `ksshaskpass` via `dnf`, gated by a single lighter dry-run+confirm dialog (not the full three-gate flow — removing an askpass helper isn't boot/hardware-risk-tier), with `pkexec` used for the install/remove/reinstall calls themselves (since `ksshaskpass` may not exist yet, `sudo`+askpass isn't circularly usable to install itself).
5. A minimal, real `electron-builder` packaging addition declaring `ksshaskpass` as an RPM dependency, so a `dnf`-installed package pulls it in automatically; the app never assumes it's present regardless (the Dependency Manager panel and the `pkexec` fallback both exist specifically because packaging-level dependencies aren't guaranteed to land, e.g. on a manually-copied build or a distro whose package name differs).

## Non-goals

- No Flatpak manifest, no `flatpak-spawn`/portal-based host escalation — documented as a real, separate future undertaking, not attempted here.
- No support for non-Fedora package managers (apt/pacman) in the Dependency Manager — this app is Fedora-targeted throughout; unsupported systems get a clear "not supported, use pkexec fallback" message, not a broken button.
- No generic "arbitrary privileged command runner" — every privileged call in this feature set is one of a small, fixed set of validated operations (`grubby --update-kernel=ALL --args="<validated-known-param>"`, `dnf install/reinstall/remove -y ksshaskpass`), never a free-text command built from user input.
- The three-gate flow is reserved for boot/hardware-risk actions only (kernel parameter changes, and — per the earlier design conversation — future kernel-image deletion and I2C bus reset work, not built in this pass). Dependency Manager's remove/reinstall actions use the lighter single-confirm tier already established for non-boot/hardware mutations.
- No attempt to *auto-detect* which kernel parameters are "safe" — the curated database's danger levels are authored, static data, not inferred.

## Architecture

### `branches/shared/tuning/sensitive-auth.js` (new, Node)

```js
export class SensitiveAuthSession {
  async getAskpassPath()      // probes ksshaskpass, ssh-askpass, lxqt-openssh-askpass, x11-ssh-askpass; caches the result
  async authenticateFresh()   // sudo -k; SUDO_ASKPASS=<helper> sudo -A -v  (or pkexec /usr/bin/true if no helper found)
  async runPrivileged(cmd, args) // plain `sudo <cmd> <args>` if an askpass helper exists (reuses the still-valid cache from
                                  // the most recent authenticateFresh()); `pkexec <cmd> <args>` otherwise
}
```

Every `execFile` call here uses a fixed argv array — never a shell string — consistent with every other privileged call in this codebase.

### `branches/shared/tuning/kernel-cmdline-service.js` (new, Node)

- `KNOWN_KERNEL_PARAMS` — curated array of `{ key, label, valueHint, description, effect, dangerLevel: 'medium'|'high', sideEffects }`, seeded with `i2c_designware.disable_runtime_pm`, `i2c_designware.bus_freq_hz` (note the machine's actual hyphenated variant, `i2c-designware.bus_freq_hz`, is also in the real `/proc/cmdline` — both spellings appear across kernel versions, so the database records both), `amdgpu.dcdebugmask`, `amdgpu.abmlevel`, `preempt`, `ipv6.disable`. Every entry the write path accepts must come from this list — free-text parameter injection is never allowed.
- `readCurrentCmdline()` — reads `/proc/cmdline` (currently booted) and `/etc/kernel/cmdline` (will apply after next reboot on this BLS system) via the existing `readSysFile`/`assertSafeSystemPath` helpers, extended with `/etc/kernel/cmdline` added to `safe-path.js`'s `READ_ROOTS` (a narrow, specific addition, not a broad `/etc/` allow).
- `buildGrubbyArgs(paramKey, value)` — validates `paramKey` against `KNOWN_KERNEL_PARAMS`, validates `value` against that entry's expected shape (e.g. a hex mask, a boolean-like `0`/`1`, or an enum), and returns the exact `grubby` argv (`['--update-kernel=ALL', '--args=key=value']` or `['--update-kernel=ALL', `--remove-args=${key}`]`) — never string-concatenated, always an array of already-validated tokens.
- `applyKernelParam(paramKey, value, authSession)` — orchestrates: dry-run diff (current → proposed `/etc/kernel/cmdline`), then delegates the actual `grubby` invocation to `authSession.runPrivileged('grubby', args)`.

### Confirmation flow UI

**GUI** — `branches/gui/gui-sensitive-action.js`: reuses the existing `.confirm-dialog`/`trapFocus` modal pattern already in `gui-renderer.js` (same markup/CSS family, not a new dialog system). `class SensitiveActionFlow` takes a descriptor (`{ title, dryRunHtml, dangerHtml, actionLabel }`) and a `run()` callback, and walks dry-run → gate1 → gate2 → gate3 → executing → done/failed, rendering the 10s/10s/15s countdowns and the gate-3 checkbox, calling `SensitiveAuthSession` at the appropriate points.

**TUI** — `branches/tui/sensitive-action-flow.js`: the same four-stage sequence rendered as text screens with a visible countdown (`this.delay()`-based ticking, matching existing TUI conventions), a lightweight y/n-style checkbox-equivalent prompt at gate 3.

### Kernel Parameter Manager UI

- GUI: new "Kernel Params" tab, listing `KNOWN_KERNEL_PARAMS` with current/pending values and a "Change" button per row that launches the confirmation flow with that parameter's specific danger copy.
- TUI: new screen bound to `k` (free at the top-level menu — `1`-`9`, `m`, `g`, `p`, `d`, `l`, `a`, `r`, `0`, `q` are already taken).

### Dependency Manager UI

- GUI: new "Dependencies" tab listing `ksshaskpass` (extensible list, currently one entry) with status (installed/not installed). When not installed: a single "Install" button. Once installed: "Install" is replaced by "Reinstall" and "Remove" buttons side by side. Each action (install, reinstall, remove) is behind a single dry-run+confirm dialog (not the three-gate flow).
- TUI: new screen bound to `s` (also free), same actions.
- Backing service: `branches/shared/tuning/dependency-service.js` — `checkDependency('ksshaskpass')` (existence probe), `installDependency`/`reinstallDependency`/`removeDependency` — each runs `pkexec dnf <install|reinstall|remove> -y ksshaskpass` (fixed argv, `-y` because the confirmation already happened in-app; `dnf`'s own transaction summary is shown to the user as the dry-run preview before that confirm). If `dnf` isn't present, returns `{ supported: false }` and the UI shows a clear "not supported on this system" state instead of a broken button.

### Packaging

Add a minimal `build` key to `package.json` (or a new `electron-builder.yml`) with a `linux`/`rpm` target block including `depends: ['ksshaskpass']`, so a `dnf`-installed RPM pulls it in. This is additive packaging metadata only — it does not change how the app runs today, and the app never assumes the dependency landed (see Dependency Manager above). The Flatpak side is explicitly out of scope (see Non-goals).

## Error handling

- Every privileged call degrades to a clear failure state with the actual `grubby`/`dnf`/`sudo`/`pkexec` stderr shown to the user — never a silent failure, given the stakes.
- If a gate's authentication fails (wrong password, user cancels the graphical prompt), the flow halts at that gate and nothing is executed — there is no "partial" mutation state.
- `grubby` failures (e.g., malformed BLS entries) are surfaced verbatim; this app never attempts automatic rollback of a `grubby` failure — `grubby` itself is the trusted, well-tested primitive here, and its own error reporting is the source of truth.

## Accessibility

- The GUI confirmation dialog reuses the existing `.confirm-dialog`/`trapFocus` pattern, so it inherits the same focus-trap and keyboard-navigability already relied on elsewhere.
- Countdown timers are announced via `aria-live="polite"` text (not conveyed by disabled-button state alone), and the gate-3 checkbox has a real, associated `<label>` — no information is color-only.
- TUI gates render the countdown as plain text and use `this.ask()`-style line input (matching `showDiagnostics()`'s convention), so screen-reader users get the same information as sighted terminal users automatically.

## Testing

- `tests/sensitive-auth.test.js` — `SensitiveAuthSession` tested via the same overridable-method pattern used for `MonitorService`/`KernelEventsService` (override `execFile`-wrapping methods, no real `sudo`/`pkexec` invocation in CI).
- `tests/kernel-cmdline-service.test.js` — `buildGrubbyArgs` validation (rejects unknown param keys, rejects malformed values, accepts known-good ones), `readCurrentCmdline` parsing.
- `tests/dependency-service.test.js` — same overridable-method pattern for install/reinstall/remove/check, plus the `dnf`-not-present degraded path.
- GUI/TUI gate-sequencing logic (timers, checkbox-gating) tested as pure functions where possible (duration constants, `canAdvance`-style predicates), consistent with how the Timeline/Power features separated pure logic from rendering.
