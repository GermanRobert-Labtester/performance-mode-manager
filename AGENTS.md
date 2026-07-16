# AGENTS.md — read this before touching this repo

This project is actively developed by multiple AI coding tools (Claude Code, Mistral
"vibe", Antigravity, Grok, Codex, and possibly others) across different sessions, often
without shared memory of each other's work. **This file is the single source of truth for
"what's already done" — check it and the actual source before re-implementing anything.**
If you finish notable work, update this file so the next agent doesn't redo it.

Last updated: 2026-07-16. Suite **2229** green. Partial TS: TUI + tests; GUI/shared remain JS.

**Developer settings + sudo soft-cache policy (2026-07-16):** Do not re-implement.
- **Persist only** `developerModeEnabled` in `~/.config/performance-mode-manager/developer-settings.json`.
  Sudo cache duration + scope are **session-only** and always reset to **15s / per-tab** on every app start.
- **Enable developer mode:** two force password auths (`authenticateForceSteps(2)`). Disabling snaps
  cache policy back to 15s/per-tab and clears soft caches. If left enabled on exit, stays enabled on
  relaunch; cache slider still resets to 15s and needs re-auth to raise.
- **Sudo cache slider (dev settings only):** 15s (yellow, recommended) → 30s (orange) → 45s (red, 1 force
  auth) → 1m (red, 2 force auths from 15/30, or +1 from 45s). Danger copy explains why 45s/1m are risky.
- **Scope:** default **per-tab** (one password does not cover other tabs). **App-wide** needs two force
  auths; only 15s/30s allowed app-wide — 45s/1m grayed out / rejected.
- **Medium-risk actions** (service stop/kill/pause, system management): soft `authenticate()` reuses
  cache within the current tab (or app-wide if enabled). High-risk dual gates still force gate 1.
- **Modules:** `branches/shared/qol/developer-settings.js`, `branches/shared/tuning/sensitive-auth.js`
  (`setAuthPolicy`, `tabCaches`, `setCurrentTab`), GUI IPC `developerSettings.js` + preload channels,
  GUI Settings → Developer panel (`gui-renderer.js` slider/app-wide), TUI settings `d`/`c`/`w`.
- **Tests:** `tests/sensitive-auth.test.ts`, `tests/developer-settings.test.ts`.

**Deep matrix test architecture (2026-07-16):** ~900 named invariant tests under
`tests/*-matrix.test.js` + `tests/silent-failure-shape-guards.test.js` +
`tests/helpers/feature-shape.js`. Layers: (1) per-feature catalog shape for V5×240 and
V4×110, (2) per-subsystem collector envelopes for all 24 V5 modules, (3) snapshot status
string contracts (blocks boolean-status bugs), (4) pure parser edge tables, (5) IPC
validator matrices, (6) wiring/dead-code guards (GUI tabs, TUI handlers, preload, i18n
parity), (7) security allowlists (MOTD, plugins, privileged cmds, safe-path), (8) per-action
registry surface checks. Goal: low-severity drift is hard to miss in CI.

**Linux V5 — 240 Net-New Features (2026-07-16):** `branches/shared/linux-v5/` orchestrates
**240 features across 24 subsystems** with zero overlap vs V1–V4: LVM/DM (1–10), netfs (11–20),
D-Bus/polkit (21–30), keyrings (31–40), smartcard/FIDO2 (41–50), Bluetooth (51–60), USB (61–70),
HID (71–80), camera/V4L2 (81–90), graphics (91–100), desktop XDG (101–110), fonts/a11y (111–120),
gaming/Proton (121–130), remote desktop (131–140), PCIe/CXL (141–150), RAS/EDAC (151–160),
crypto policy (161–170), supply chain (171–180), kernel lifecycle (181–190), process IPC (191–200),
firewall/overlay (201–210), removable media (211–220), FUSE/mounts (221–230), Android/mobile
(231–240). **Do not re-implement.**

- **Catalog:** `feature-catalog.js` — 240 entries.
- **Collectors:** 24 `*-intelligence.js` modules + `cross-subsystem-v5-intelligence.js`.
- **Orchestrator:** `index.js` → `getLinuxV5Snapshot` / `LinuxV5Service`.
- **UI:** GUI **Linux V5** tab (`gui-linux-v5.js`, `nav.linuxV5`, key `Y`), TUI screen,
  IPC `getLinuxV5Snapshot`/`explainLinuxV5`, search category `Linux V5`, diagnosis
  `linux-v5-risk.js`, headless `/linux-v5`, Codex section `linuxV5`.
- **Tests:** `tests/linux-v5.test.js`.
- High-complexity mutators return structured guidance only.

**Five-sweep deep audit + hardening pass (2026-07-16):** Confirmed fixes include:
safe-path allows `/proc/*/attr`+`ns` (still blocks fd/mem/root/cwd); root mutability
classifies root line only; apply-fix requires explicit `success===true` + surfaces
snapshot/audit flags; diagnosis never returns empty list on total failure; plugin remote
install **requires SHA-256**; headless socket bounds pending buffer + umask; diagnosis
optional collectors timeout; Linux V4 GUI a11y; V4 parser fixes.
**Hardening (follow-up):** `SensitiveAuthSession.runPrivileged` is basename-allowlisted
(+ constrained `bash/sh -c`); MOTD IPC only accepts PMM-generated printf scripts;
system-health + app-optimization privileged IPC use `authenticateFresh` (`withAuth`);
systemd drop-in unit validator blocks sshd/gdm/systemd-*/dbus/etc.; OOM adj privileged
path uses `writePrivilegedFile` not shell redirect. Residual: plugins still `import()`
in-process after hash verify (integrity ≠ sandbox); other IPC surfaces may still pass
shared `sensitiveAuth` without fresh gate. Tests: `tests/audit-five-sweep-regressions.test.js`,
`tests/sensitive-auth.test.js`.

**Linux V4 — Emerging Subsystems, Security Depth & Advanced Infrastructure (2026-07-16):**
`branches/shared/linux-v4/` orchestrates **110 net-new V4 features** (zero overlap with
V1/V2 linux-deep or V3): Landlock/island sandboxing (1–12), seccomp-BPF (13–22), immutable
OS/composefs/sysext (23–32), PTP/linuxptp (33–42), TLS certificate lifecycle (43–52),
systemd-networkd topology (53–64), NVMe-oF/iSCSI/multipath fabrics (65–74), NIC hardware
offloads (75–82), LSM stacking/Yama/IMA/lockdown (83–90), advanced eBPF platform (91–100),
application behaviour profiling (101–110). **Do not re-implement.**

- **Catalog:** `feature-catalog.js` — all 110 features with subsystem + complexity.
- **Collectors:** `landlock-intelligence.js`, `seccomp-intelligence.js`,
  `immutable-os-intelligence.js`, `ptp-intelligence.js`, `tls-lifecycle-intelligence.js`,
  `networkd-intelligence.js`, `storage-fabrics-intelligence.js`, `nic-offload-intelligence.js`,
  `lsm-stacking-intelligence.js`, `ebpf-platform-intelligence.js`,
  `app-behaviour-intelligence.js`, plus `cross-subsystem-v4-intelligence.js` (sandbox/TLS/PTP
  posture + health score).
- **Orchestrator:** `index.js` → `getLinuxV4Snapshot({ query })` / `LinuxV4Service`.
- **UI:** GUI **Linux V4** tab (`gui-linux-v4.js`, `nav.linuxV4`, TUI `4`), IPC
  `getLinuxV4Snapshot` / `explainLinuxV4`, global search category `Linux V4`, Codex snapshot
  section `linuxV4`, diagnosis rule `linux-v4-risk.js`, headless API `/linux-v4` +
  `/linux-v4/feature/:id`.
- **Tests:** `tests/linux-v4.test.js`.
- High-complexity mutating items (policy recorder, live multipath failover, seccomp notify
  supervisor, IMA policy load) return structured guidance rather than mutating the system
  outside the existing sensitive-auth pipeline.

**Linux V7 — Developer Tools Diagnostics (2026-07-16):** `branches/shared/linux-v7/`
orchestrates **200 Linux-native developer tools** across 20 subsystems (process/syscall, perf,
eBPF/BCC, ftrace/tracefs, systemd unit dev, journald/coredump, debuggers, memory/alloc, cgroups,
namespaces, security controls, sandboxing, networking, advanced net/XDP, storage/block, LVM/crypto/DM,
filesystems, boot/kernel, hardware/device, containers/packaging). **Do not re-implement.**

- **Catalog / collectors / orchestrator:** `feature-catalog.js`, 20 `*-intelligence.js` modules,
  `cross-subsystem-v7-intelligence.js`, `getLinuxV7Snapshot` / `LinuxV7Service`.
- **UI / IPC:** GUI tab `linux-v7` (`gui-linux-v7.js`, `nav.linuxV7` key **D**), TUI screen,
  IPC `getLinuxV7Snapshot`/`explainLinuxV7`, search category `Linux V7`, Codex `linuxV7`,
  diagnosis `linux-v7-risk.js`, headless `/linux-v7`.
- **Tests:** `tests/linux-v7.test.js`, `tests/linux-v7-catalog-matrix.test.js`,
  `tests/linux-v7-collectors-matrix.test.js`.
- Mutating items (probes, unit writers, cgroup editors, XDP attach, cryptsetup) are **guidance-only**.

**Linux V6 — Desktop & Peripheral Diagnostics (2026-07-16):** `branches/shared/linux-v6/`
orchestrates **200 features across 20 subsystems** matching the product surface brainstorm
(USB device management, Thunderbolt/USB4, Bluetooth, libinput input, graphics tablets, webcam,
sensors/IIO, udev rules, removable media, logind/seats, XDG portals, clipboard, MIME/defaults,
notifications, accessibility, FIDO2/tokens, secret services, game controllers, desktop search,
kiosk/classroom). **Do not re-implement.**

- **Catalog:** `feature-catalog.js` — 200 features, 10 per subsystem, complexity + interfaces.
- **Collectors:** 20 modules (`usb-mgmt-intelligence.js`, `thunderbolt-intelligence.js`,
  `bluetooth-desktop-intelligence.js`, `libinput-intelligence.js`, `tablet-intelligence.js`,
  `webcam-intelligence.js`, `sensors-env-intelligence.js`, `udev-rules-intelligence.js`,
  `media-automount-intelligence.js`, `logind-seats-intelligence.js`, `xdg-portals-intelligence.js`,
  `clipboard-intelligence.js`, `mime-defaults-intelligence.js`, `notifications-intelligence.js`,
  `a11y-desktop-intelligence.js`, `tokens-fido-intelligence.js`, `secret-services-intelligence.js`,
  `game-controllers-intelligence.js`, `desktop-search-intelligence.js`,
  `kiosk-classroom-intelligence.js`) + `cross-subsystem-v6-intelligence.js`.
- **Orchestrator:** `index.js` → `getLinuxV6Snapshot` / `LinuxV6Service`.
- **UI:** GUI **Linux V6** tab (`gui-linux-v6.js`, `nav.linuxV6`, TUI `O`), IPC
  `getLinuxV6Snapshot` / `explainLinuxV6`, global search category `Linux V6`, Codex section
  `linuxV6`, diagnosis rule `linux-v6-risk.js`, headless `/linux-v6` + `/linux-v6/feature/:id`.
- **Tests:** `tests/linux-v6.test.js`, `tests/linux-v6-catalog-matrix.test.js`,
  `tests/linux-v6-collectors-matrix.test.js`.

High-complexity mutators (driver rebind, udev write, kiosk lockdown, keyring migration, portal
permission reset, etc.) return **guidance-only** feature rows; live probes use lsusb, boltctl,
bluetoothctl, libinput, v4l2-ctl, udevadm, loginctl, busctl, xdg-mime, baloo/tracker, etc.

**Correlated Event Timeline + Platform Health (2026-07-16):** journalctl→dmesg kernel log
ingestion (`kernel-events-service.js`), metric ring buffer + spike/event correlation
(`metric-history.js`, `timeline-correlation.js`), GUI **Timeline** tab (`gui-timeline.js`,
`nav.timeline`), TUI screen via palette (`screens/timeline.js`). Platform health stack:
I2C bus monitor (`i2c-health-*`), KWin compositor journal parsing (`kwin-compositor-intelligence.js`
wired into Stability), pattern-based log analyzer with confidence-ranked remediation
(`log-pattern-analyzer.js`), storage bloat scanner (`storage-cleanup-*`), RPM integrity
(`rpm-health-*`), Docker container stats/pause (`docker-*`), Electron/Wayland telemetry
(`electron-telemetry-intelligence.js`), unified `platform-health-service.js`. Diagnosis
rules: `i2c-timeout.js`, `kernel-log-patterns.js`; `applyKernelParam` fix type in
`apply-fix.js`. IPC: `getKernelEvents`, `getPlatformHealthSnapshot`, `getStorageCleanupPlan`,
`executeStorageCleanup`, `getDockerSnapshot`, `pauseDockerContainer`, `getRpmHealthSnapshot`.
Tests: `tests/correlated-timeline.test.js`, `tests/platform-health.test.js`.

**Linux Surface / Codex subsystem expansion (2026-07-16):** `linux-surface-service.js`
orchestrates cross-subsystem diagnostics — SELinux repair suite (`selinux-repair-intelligence.js`:
denial timeline, context mismatch, safe-fix ranking preferring restorecon/setsebool before
audit2allow), AppArmor operations (`apparmor-intelligence.js`), MAC abstraction
(`mac-framework-intelligence.js`), nftables + WireGuard MTU/MSS (`nftables-intelligence.js`,
`wireguard-intelligence.js`), KVM/libvirt VM grading (`kvm-libvirt-intelligence.js`),
PipeWire latency/xruns (`pipewire-intelligence.js`), storage integrity risk score
(`storage-health-intelligence.js`), boot/Secure Boot (`boot-security-intelligence.js`),
USB autosuspend policies (`usb-autosuspend-intelligence.js`), systemd resilience
(`systemd-resilience-intelligence.js`), fan/thermal anomaly (`fan-thermal-intelligence.js`),
sleep/hibernate validator (`sleep-state-intelligence.js`), fwupd readiness
(`firmware-readiness-intelligence.js`), Bluetooth codec explainer (`bluetooth-audio-intelligence.js`),
printing/ipp-usb conflicts (`printing-intelligence.js`), battery governance
(`battery-governance-intelligence.js`), scheduled jobs audit (`scheduled-jobs-intelligence.js`),
multipath health (`multipath-intelligence.js`), hardware policy engine
(`hardware-policy-intelligence.js`). Wired into Codex snapshot (`linuxSurface` section in
`getCodexSnapshot`), GUI Codex tab sections, TUI Codex screen, diagnosis rules
(`sleep-state`, `storage-health-risk`, `selinux-repair`, `pipewire-audio`,
`systemd-resilience`, `firmware-readiness`). IPC: `getLinuxSurfaceSnapshot`. Tests:
`tests/linux-surface.test.js` (20 cases).

**Four-layer QOL + Verification + Recovery + Agent Audit stack (2026-07-16):** fully
implemented under `branches/shared/` — persistence via JSON tables in
`~/.config/performance-mode-manager/codex-db/` (`storage/json-db.js`, SQLite-shaped schema
without a native SQLite dep). **Do not re-implement these modules.**

| Layer | Path | Highlights |
| ----- | ---- | ----------- |
| QOL | `qol/`, `snapshots/` | TF-IDF NL parser (`nl-command-parser.js`); forensic snapshot diff (`snapshot-diff-service.js` + `system-snapshot-service.js`); persistent action history + undo (`audit/action-log-service.js`, `qol/undo-service.js`); named profiles Battery/Gaming/Audio/Compile/Presentation (`named-profiles.js`, Ctrl+P / `profile.quickSwitch`); first-run wizard (`first-run-wizard.js`); session export MD/JSON/HTML (`session-export.js`); kernel glossary 12+ entries (`glossary.js`); hardware similarity (`hardware-similarity.js` + `codex/impact-database.js`) |
| Verification | `verification/` | `VerificationSpec` contracts (`verification-contracts.js`); pre-action snapshots (`pre-action-snapshot.js`); post-runner (`verification-runner.js`); side-effect watchdog (`side-effect-watchdog.js`); deferred post-reboot queue (`deferred-verification.js`, optional `startup-deferred.js`); trust badges (`verification-badges.js`); full pipeline (`action-pipeline.js`) |
| Recovery | `recovery/` | Failure classifier (`failure-classifier.js`); guided rollback (`guided-rollback.js`); 15+ playbooks (`playbook-library.js`); safe-mode stress harness (`safe-mode-harness.js`); emergency console (`emergency-recover.js`, `npm run recover`); Snapper wrapper (`snapper-service.js`) |
| Agent audit | `audit/`, `testing/` (also legacy `agent-audit/` if present) | Session boundaries (`agent-session-tracker.js`); static analysis gate; property-test harness; golden snapshots; invariant monitor; privilege audit trail; bug report generator; `KernelInterface` + `MockKernelInterface` (`testing/kernel-interface.js`) |

**Pipeline opt-in:** `applyFixDescriptor(fix, { usePipeline: true })` or `CODEX_VERIFY=1`
runs pre-snapshot → execute → verify → log → watchdog. Default remains plain apply +
lightweight action-log breadcrumb so existing callers/tests stay stable.

**Registry actions added:** `history.open`, `undo.last`, `diff.open`, `wizard.open`,
`export.session`, `profile.quickSwitch`, `glossary.open`, `similarity.open`,
`playbooks.open` — handlers in TUI `actionHandlers()` and GUI `runAction`.

**Tests (44 new):** `tests/action-verification.test.js`, `tests/qol-features.test.js`,
`tests/recovery-helpers.test.js`, `tests/audit-framework.test.js`. Suite **883/883** green.
`npm run test:verification` runs just this stack.

**Codex Deep Diagnostics (2026-07-16):** `branches/shared/codex/` orchestrator + 16
intelligence modules. **Session 2 wiring (5 hardest + 5 easiest):** service graph now
uses `systemd-analyze blame/critical-chain`, `buildServiceTree` + ASCII render,
socket activation + stalled jobs; crash aggregator uses `oops-pattern-database.js` +
ABRT/`/var/crash`/journal/dmesg via `collectCrashSources`; thermal correlation runs
12×100ms freq sampling + hwmon fan/temp + journal correlation; impact predictions use
`impact-database.js` (community seed + hardware fingerprint); plugin repo via
`plugin-service.js` with IPC `getPluginCatalog`/`installPlugin`/`removePlugin`.
Easiest five: chrony `makestepHint`, bond failover journal timeline, TCP inode→PID
listeners, multi-resolver + DoT comparison. **Session 3 (next five):** etckeeper
uncommitted detection, GUI PMU/THP + thermal narrative, plugin install/remove UI,
impact/Ansible export, short-iso thermal journal correlation. TUI `e` / GUI **Codex**
tab via `nav.codex`. Tests: `tests/codex-diagnostics.test.js` (50 cases), suite **560/560** green.
See `docs/engineering/codex-diagnostics-implementation.md`.

**Per-application optimisation foundation (2026-07-16):** `branches/shared/app-optimization/
app-optimization-service.js` provides persisted, declarative executable profiles (allocator
selection, CPU affinity, NUMA intent, OOM adjustment, and bounded tmpfs configuration), safe
live affinity/OOM application, `/proc/<pid>/maps` verification of preload allocators, managed
systemd drop-in generation, and an opt-in `/proc` launch watcher. GUI IPC is registered in
`branches/gui/ipc/appOptimization.js`; all payloads are constrained by
`ipc-validators/appOptimization.js`. The service intentionally does not accept arbitrary
commands or unit-file content from the renderer. Coverage: `tests/app-optimization.test.js`.

**Vol. 3 foundations (2026-07-16):** Headless local NDJSON API (`headless-api-service.js`,
`npm run start:headless`), safe declarative `.codexscript` parser/executor, action-log
regression-bisect planner, thermal-budget modelling, ccache stat advisor, THP/fadvise
educational profiler, and IRQ grouping are present with focused tests. Advanced tuning now
includes per-core frequency, autogroup guidance, readahead telemetry/apply, and IRQ groups.

### The action registry is the key thing to know before touching TUI/GUI keys

`branches/shared/ui/action-registry.js` is now the **single source of truth for every
user-invokable action** in both frontends. The command palette, help overlay, hotkey
hints and keybinding config are all projections of it.

**Do not add a menu key or screen by editing a key handler.** Previously the TUI's key
map was maintained by hand in three places at once (`printMenu`, `showHelp`, the
`handleMenuChoice` switch), and a miss showed up as a menu entry that silently did
nothing. All three now derive from the registry. To add a screen: add one registry entry,
then add its handler to `actionHandlers()` (TUI) / the `runAction` dispatch (GUI).

Tests enforce this — they will fail if you skip a step:
- every registered TUI action has a handler behind it (`ui-audit-regressions.test.js`)
- every GUI `guiTab` resolves to a real button AND panel
- every non-navigation GUI action has a handler
- the palette CSS block contains no literal colours (must use `var(--token)`)

Other Part 1 notes:
- Actions are **data, not closures** — same boundary as `diagnosis/finding.js` +
  `apply-fix.js`. Each frontend owns its own `id -> handler` map.
- `branches/shared/ui/clipboard.js` encodes base64 via `TextEncoder`/`btoa` when `Buffer`
  is absent, because the renderer is sandboxed and has no `Buffer`. Do not "simplify" it
  back to `Buffer.from` — `gui-import-graph.test.js` guards the import graph, but a bare
  `Buffer` reference would only fail at runtime.
- `monitor-input.js` now emits `ctrl-*` chords, `backspace` and `tab`. Enter/Tab/Backspace
  deliberately keep their own names rather than decoding as ctrl-m/i/h.
- Keybinding overrides: `~/.config/performance-mode-manager/keybindings.json` (TUI) and
  the `keybindings` localStorage key (GUI, which is sandboxed and has no fs). Validation
  is **non-fatal by design**: a typo warns and falls back to the default.
- **Much of the theming the specs ask for already exists** — 32 GUI themes, 23 TUI
  themes, semantic tokens, reduced motion, colour intensity, font scale. Audit before
  building; see the spec below.

Design + remaining plan (**Parts 2 and 3 are built** — see below):
- `docs/superpowers/specs/2026-07-16-command-discoverability-design.md`
- `docs/superpowers/plans/2026-07-16-part2-theming-completion-and-qol-state.md`
- `docs/superpowers/plans/2026-07-16-part3-layout-a11y-and-test-synthesis.md`

### Part 2 (2026-07-16): theming completion, undo/redo, global search

Built to the plan above; suite is at **984 `node:test` cases, lint clean**. What is worth
knowing before touching any of it:

- **`branches/shared/ui/search-index.js` + `search-providers.js` — global search.** The
  index does **no I/O**; every source is an injected provider. That is deliberate and load-
  bearing: it keeps `/proc`-reading code out of a module the sandboxed renderer could
  import. `search-providers.js` is the privileged half and must never reach the renderer —
  the GUI goes through the `globalSearch` IPC channel instead.
  - **Providers have a 250ms deadline.** `getFwupdDevices()` runs `fwupdmgr refresh` with a
    45-second timeout, and `getSecurityAudit()` shells out to `systemd-analyze security`.
    Without the deadline a keystroke blocks on them. A slow provider costs that one
    category, exactly like one that throws.
  - **A row's `keywords` field replaces what is matched, and processes must set it.** The
    matcher is a plain subsequence matcher, so a long string matches almost anything: a
    process title is its full command line, and `i-2-c` is a subsequence of nearly any
    firefox invocation. Running it for real turned up `grok`, `konsole` and three firefox
    tabs as "i2c" hits, ranked level with a genuine `i2c i2c-3: SMBus Timeout!`. Do not
    "simplify" `searchText()` back to title+subtitle.
  - Non-action rows carry `data.navActionId` — the screen that owns the answer. That is the
    feature: search says where a thing lives instead of expecting you to know.

- **`branches/shared/qol/undo-service.js` — undo/redo.** Extends the existing service rather
  than adding a second snapshot mechanism; it wraps the action log + pre-action snapshots.
  - `postSnapshot` was declared on every log entry and populated by nothing, which is why
    redo was impossible. Undo now captures the live values before restoring.
  - **Undo refuses when the value drifted underneath it** rather than clobbering it
    (`restoreFromPreSnapshot` swallows write errors as best-effort, so a silent discard was
    the old behaviour). Overridable with `{ force: true }`.
  - **Redo is cleared by a newer action, decided by log position, not timestamps.** An
    earlier attempt compared `entry.timestamp` against a `Date.now()` taken at undo time;
    that only agrees by convention and breaks the moment a caller backdates an entry.
  - The TUI's "Undo Last Action" previously opened the history screen and undid nothing —
    `undo.last` dispatches `this.undoLastAction?.() ?? this.showActionHistory()` and the
    mixin defined no such method. Both `undoLastAction`/`redoLastAction` now exist in
    `screens/qol-stack.js`; a test asserts they do.

- **`branches/shared/ui/risk-levels.js` — one risk vocabulary.** Both confirmations read the
  level and label from here so they cannot drift. **The label is text (`[HIGH RISK]`), not
  a colour** — the app ships monochrome/no-color/colour-blind-safe themes. Note the two
  token vocabularies really do differ: GUI `--danger` vs TUI `error` (`theme.danger` exists
  only as an alias of `theme.error`), so each level names the real key on each side.

- **`branches/shared/monitoring/notify-service.js` — desktop notifications.** Routing is
  decided up front from the environment, because posting to `org.freedesktop.Notifications`
  with no session bus **fails silently** rather than throwing. Transports are injected;
  `branches/gui/desktop-notify.js` is the Electron half. Two things to know:
  - Electron's notification `actions` are **macOS-only**, so the spec's "View Details"
    button is not achievable on Linux without raw D-Bus. The whole toast is clickable.
  - `systemd-cat` reads stdin, and `execFile` cannot write stdin — so the journald
    transport runs `systemd-cat … echo <message>`. The message is an argv element, never a
    shell word.
  - DND lives in the renderer's `notifications.js` (localStorage, which main cannot read).
    It is **pushed to main over `setDoNotDisturb`** from `save()`, so main holds a cache of
    the one preference rather than a second copy of the decision. DND suppresses the toast
    but never the journald record; `critical` pierces it.

**Not yet verified:** Task 6 Step 4 (undo reverting a *live* sysctl, confirmed with
`sysctl <key>` rather than the UI) needs root and has not been run. Script is written and
self-restoring; the drift refusal *was* driven against the real live `vm.swappiness`.

### Part 3 (2026-07-16): layout, charts, accessibility, test synthesis

Built to `docs/superpowers/plans/2026-07-16-part3-layout-a11y-and-test-synthesis.md`;
suite **1148/1148** green, lint clean. Do not re-implement:

- **`branches/tui/responsive.js` — TUI breakpoint reflow.** `pickLayout({ columns, rows })`
  is pure arithmetic (80/120 width, 24/40 height boundaries). Wired in `tui-app.ts` with
  debounced `stdout` resize redraw. Tests: `tests/responsive.test.js`.

- **`branches/shared/ui/progress.js` — long-operation progress.** ETA never returns
  `Infinity`; indeterminate mode drops ETA. GUI firmware tab (`gui-firmware.js` progress
  banner) and TUI firmware screen consume it. Tests: `tests/progress.test.js`.

- **`branches/shared/monitoring/correlate.js` — hover correlation.** Monitor tab fetches
  kernel events over IPC on refresh and ranks journal/dmesg events near metric spikes.
  `gui-monitor.js` checks `shouldAnimateMonitor()` before `requestAnimationFrame` tweens.
  Tests: `tests/correlate.test.js`, reduced-motion guard in `ui-audit-regressions.test.js`.

- **`branches/shared/reporting/comparison-service.js` — before/after split.** Profile apply
  in `gui-renderer.js` renders `comparison-panel` with honest regression markers. Tests:
  `tests/comparison-service.test.js`.

- **`branches/shared/tuning/slider-metadata.js` + `gui-amd.js` — live-preview sliders.**
  Bounds come from `TUNABLE_SETTINGS.validate()`, not hardcoded UI limits. GPU power limit
  slider has Apply/Revert + `is-preview` styling. `gui-power.js` is read-only attribution
  (no tunables there by design). Tests: `tests/slider-ranges.test.js`.

- **`branches/gui/tray.js` + `main.js` — system tray.** `aggregateTrayHealth()` is pure;
  critical beats warning; empty → neutral (not green). Left-click pops a menu with top-3
  alert lines + profile quick-switch; right-click uses the same context menu. Tests:
  `tests/tray.test.js`.

- **Responsive GUI grid + a11y:** `dashboard-grid` container queries in `gui-themes.css`;
  `chartAccessibleSummary()` in `a11y.js` for monitor cards. Tests extended in
  `tests/accessibility.test.js`, `tests/part3-synthesis.test.js`,
  `tests/command-palette-synthesis.test.js`.

**Not yet verified (manual):** real terminal resize through all TUI breakpoints; GUI window
resize 1600→600px; Orca screen-reader pass; KDE reduced-motion live toggle without restart;
live `fwupdmgr`/benchmark progress smoke.

### Linux Deep — Second 150+ feature brainstorm (2026-07-16)

`branches/shared/linux-deep/` orchestrates **160 cross-subsystem diagnostics** from the
Grok Composer brainstorm (scheduling, tracing, PAM/SSH, quotas, coredumps, QoS, logging,
NUMA, virt, io_uring, locale, inotify, network diag, packages, hardening, wireless, shell
env, plus cross-subsystem synthesis 151–160). **Do not re-implement.**

- **Catalog:** `feature-catalog.js` — all 160 features with subsystem, complexity, collector key.
- **Collectors:** eight module files (`scheduling-intelligence.js`, `pam-ssh-intelligence.js`,
  `quota-coredump-intelligence.js`, `qos-logging-intelligence.js`, `numa-io-intelligence.js`,
  `network-package-intelligence.js`, `hardening-shell-intelligence.js`, `tracing-intelligence.js`)
  plus `cross-subsystem-intelligence.js` (risk dashboard, NL explainer, workload classifier).
- **Orchestrator:** `index.js` → `getLinuxDeepSnapshot({ query, regressionWindow, change })`.
- **bpftrace library expanded to 54 scripts** in `branches/shared/codex/bpftrace-library.js`.
- **UI:** GUI **Linux Deep** tab (`gui-linux-deep.js`, `nav.linuxDeep`, TUI `L`), IPC
  `getLinuxDeepSnapshot` / `explainLinuxDeep`, global search category `Linux Deep`, Codex
  snapshot section `linuxDeep`, diagnosis rule `linux-deep-risk.js`.
- **Tests:** `tests/linux-deep.test.js`.

High-complexity items (live kprobe installer, fanotify permission gate, CIS full scanner,
realtime profile applier) return structured guidance + recommendations rather than mutating
the system without the existing sensitive-auth pipeline.

### Linux V3 — 204-feature brainstorm (2026-07-16)

`branches/shared/linux-v3/` orchestrates **204 net-new V3 features** (zero overlap with V1/V2
linux-deep): Part 1 architecture engine (1–20), container/OCI (21–38), DNS (39–48), kernel
modules (49–58), memory compression (59–68), cgroup governance (69–78), power deep (79–90),
LUKS/TPM (91–98), homed/users (99–106), XDP/eBPF (107–116), filesystem deep (117–126),
hardware/drivers (127–136), backup/recovery (137–144), developer toolchain (145–158), QOL
enhancements (159–174), emerging forward (175–194), cross-subsystem synthesis (195–204).
**Do not re-implement.**

- **Foundation:** `feature-manifest.js`, `poll-manager.js`, `data-bus.js`, `distro-abstraction.js`,
  `health-score-aggregator.js` — declarative manifests, coalesced polling, pub/sub, DAL, health API.
- **Collectors:** 16 intelligence modules under `linux-v3/*-intelligence.js` plus
  `cross-subsystem-v3-intelligence.js`.
- **Orchestrator:** `index.js` → `getLinuxV3Snapshot({ query, etcQuery })`.
- **UI:** GUI **Linux V3** tab (`gui-linux-v3.js`, `nav.linuxV3`, TUI `V`), IPC
  `getLinuxV3Snapshot` / `explainLinuxV3`, global search category `Linux V3`, Codex snapshot
  section `linuxV3`, diagnosis rule `linux-v3-risk.js`, headless API `/linux-v3` +
  `/linux-v3/feature/:id`.
- **Tests:** `tests/linux-v3.test.js` (14 cases).

High-complexity mutating items (TPM enroll, module signing, kdump setup, Landlock designer)
return structured guidance; existing QOL/undo/headless/plugin-host stacks are audited by
Part 1 collectors rather than duplicated.

### Linux-wide Memory + Security panels (2026-07-16)

`linux-wide-service.js` / `linux-wide-tuning-service.js` orchestrate OOM scoring, min-free
kbytes, SELinux/MAC repair hints, and related apply-fix types. GUI **Memory** / **Security**
tabs (`gui-memory.js`, `gui-security.js`), TUI `W`/`X` screens (`screens/memory.js`,
`screens/security.js`), IPC `branches/gui/ipc/linuxWide.js`, global search categories
`Memory`/`Security`/`Linux-wide`. Tests: `tests/linux-wide.test.js`.

---

Previously (2026-07-15), `9e2fba1` (release 0.10.8) plus review fixes:
- Fixed a Debian kernel command-line parameter duplication bug in buildDebianGrubScript.
- Migrated all remaining privileged write services (amd-gpu-tuning, desktop-stability-tuning, psi-tuning, system-health-tuning) onto the non-shell `writePrivilegedFile` helper.
- Added unit testing for Debian GRUB config updates; the current working tree has 308
  `node:test` cases. The in-progress GUI/TUI split still has lint warnings (no errors).
- Fixed UI/UX stale data issue: tabs for processes and services now trigger backend refresh/reloads on subsequent navigations.
- Cleaned up dead slider listener code in `gui-amd.js`.
- Fixed UI/UX cgroup selected process exit bug: resets focus to the top active process if the previously selected PID exits.



## 1. What's live vs. dead code

- **`package.json`'s real entry points:** `branches/gui/main.js` (GUI, `npm start` /
  `npm run start:gui`) and `branches/tui/tui-app.ts` (TUI, `npm run start:tui`).
- **Legacy `src/` was removed 2026-07-15** (6 files, ~42KB). It was an unreachable v1
  prototype with weaker IPC (`exec` + string interpolation). All live code is under
  `branches/`.
- **Top-level docs `README.md`, `QUICKSTART.md`, `USAGE_GUIDE.md`, `PROJECT_SUMMARY.md`,
  `INDEX.md`** still describe that removed v1 app for historical reference. They carry
  deprecation banners pointing here. Don't treat their architecture claims as current.

## 2. Current architecture

```
branches/
├── shared/                          # Backend, used by both GUI and TUI
│   ├── monitoring/monitor-service.js   # Read-only system stats (CPU/RAM/GPU/power/...)
│   ├── monitoring/{memory,boot,storage,process-governance,security-performance,amd}-intelligence.js
│   ├── monitoring/{system-intelligence,governance,amd}-service.js  # Live read orchestrators
│   ├── reporting/{health-report,benchmark}-service.js  # Markdown reports, stress-ng harness
│   ├── tuning/
│   │   ├── tuning-service.js            # Mutating actions: kill process, apply profile,
│   │   │                                # sysctl-style tuning. Privileged-command allowlist,
│   │   │                                # rate limiting, same-uid enforcement on killProcess.
│   │   ├── core-profiles.js             # Profile/service metadata (Balanced/Performance/...)
│   │   ├── tunable-settings.js          # TUNABLE_SETTINGS registry + per-setting validate()
│   │   ├── cgroup-limits-service.js     # cgroup v2 user.slice limits + persistence
│   │   ├── config-snapshot-service.js   # Timestamped config snapshots + rollback
│   │   ├── ryzenadj-service.js          # RyzenAdj profiles + systemd units
│   │   ├── amd-gpu-tuning-service.js    # AMDGPU DPM level writes
│   │   └── process-policy.js            # Protected/killable process allow-deny lists
│   ├── diagnosis/
│   │   ├── diagnosis-service.js         # getFindings() ONLY — strictly read-only, no applyFix
│   │   ├── finding.js                   # Finding shape (suggestedFix is plain data, not a closure)
│   │   └── rules/*.js                   # One rule file per check (thermal, swap-pressure, ...)
│   ├── apply-fix.js                  # The ONE place that turns a Finding.suggestedFix
│   │                                  # descriptor into a real tuning call. Runs the
│   │                                  # verification pipeline when a contract exists.
│   ├── qol/                          # NL palette, profiles, wizard, export, glossary
│   ├── verification/                 # Contracts, runner, watchdog, deferred verify
│   ├── recovery/                     # Classifier, playbooks, safe-mode, emergency recover
│   ├── agent-audit/                  # Session boundaries, property/fuzz/golden/invariants
│   ├── audit/action-log-service.js   # Persistent action_log (undo + trust ledger)
│   ├── snapshots/                    # Full system snapshots + forensic diff
│   ├── storage/json-db.js            # JSON-backed tables (action_log, pending_verifications, …)
│   ├── testing/kernel-interface.js   # Real + mock kernel for integration tests
│   ├── safe-path.js                  # Path traversal/symlink guards for proc/sys reads+writes
│   ├── safe-json.js / safe-iter.js   # Safe JSON parsing / iteration helpers
│   ├── ipc-validate.js               # IPC-boundary input validation (allowlists, arity, shape)
│   ├── error-recovery.js             # Retry/backoff/timeout wrapper for transient failures
│   ├── perf/                         # LRU cache, memoize, topK, binary search, debounce/
│   │                                  # throttle, string interning, cache registry
│   ├── process-views.js, format.js, monitor-config.js, monitor-styles.js
│
├── gui/                              # Electron frontend
│   ├── main.js, preload.cjs             # Main process + contextBridge (contextIsolation,
│   │                                    # sandbox, nodeIntegration:false, IPC channel allowlist)
│   ├── gui-renderer.js, gui-dom.js, gui-monitor.js, gui-processes.js, gui-diagnostics.js,
│   │   gui-intelligence.js, gui-governance.js, gui-amd.js, gui-power.js, gui-kernel-params.js,
│   │   gui-dependencies.js,
│   │   appearance.js, enhanced-index.html, gui-themes.css (25 themes), gui-monitor.css
│   ├── a11y.js                          # Accessibility helpers (WCAG AA contrast, focus states)
│   ├── i18n.js + locales/{en,ar}.json   # i18n with RTL fallback
│   ├── notifications.js                 # Grouped/queued/DND-aware notification center
│   ├── app-state.js                     # Batched, selector-subscribed state with allow-listed
│   │                                    # persistence
│   └── storage.js                       # Persistence layer backing app-state.js
│
└── tui/                              # Terminal frontend
    ├── tui-app.ts, themes.ts, monitor-fields.ts, monitor-input.ts, monitor-layouts.ts,
    │   monitor-render.js, monitor-mouse.js
```

`bin/performance-mode-manager` is a thin launcher script (`npm --prefix <repo> start`).
`.eslintrc.cjs` configures ESLint (`npm run lint`); `tests/` holds the `node --test` suite
(`npm test`, 176 tests as of this writing).

## 3. Already implemented — do not re-implement

These were added in a single batch (working-repo commit `644ec5e`, reviewed by a
security-reviewer agent with no CRITICAL/HIGH findings before commit). If you're about to
add one of these from scratch, **stop and read the existing file first**:

- ✅ Accessibility: `branches/gui/a11y.js`, `:focus-visible` states, WCAG AA contrast
  coverage for every GUI/TUI theme (`tests/accessibility.test.js`).
- ✅ i18n: `branches/gui/i18n.js` + `locales/en.json` + `locales/ar.json`, RTL fallback.
- ✅ Notifications: `branches/gui/notifications.js` — grouping, bounded queue, DND, capped
  history (not the old plain "toast" system described in `BRANCHED_FEATURES.md`).
- ✅ Persistent GUI state: `branches/gui/app-state.js` (batched updates, selector
  subscriptions) + `branches/gui/storage.js`.
- ✅ Error recovery: `branches/shared/error-recovery.js` — retry, exponential backoff with
  bound, timeout, per-key serialization, metrics.
- ✅ Sandboxed GUI module graph: browser-safe utilities live outside Node-only modules;
  `tests/gui-import-graph.test.js` prevents renderer imports from pulling in Node built-ins
  and leaving the visible GUI inert before event handlers mount.
- ✅ Input-safety hardening:
  - `branches/shared/safe-path.js` — proc/sys path allowlists, traversal/symlink/null-byte
    guards, separate (narrower) write-root allowlist.
  - `branches/shared/safe-json.js`, `branches/shared/safe-iter.js`
  - `branches/shared/ipc-validate.js` — IPC-boundary shape/allowlist validation
  - `branches/shared/tuning/process-policy.js` — process allow/deny lists, shell-metachar
    rejection
- ✅ Perf utilities: `branches/shared/perf/` (LRU cache, memoize, topK, binary search,
  debounce/throttle, string interning, cache registry).
- ✅ Per-Process Power Attribution (uncommitted as of this writing — see the note above):
  `branches/shared/monitoring/{process-power-estimate,powertop-service}.js` +
  `MonitorService.{findGpuPowerPath,readGpuPowerWatts,sampleGpuEngineTimes,getProcessPower}`.
  Real per-process GPU engine busy% from `/proc/<pid>/fdinfo` (`drm-engine-gfx`/
  `-compute` deltas — confirmed working against real `chrome`/`kwin_wayland` DRM
  clients on this machine), proportional CPU/GPU wattage estimates (`estGpuPowerW` is
  `null`, not `0`, when no GPU power sensor exists — that distinction matters, don't
  collapse it), and an optional sudo-mode `powertop` CSV cross-check whose column-name
  assumptions are **unverified against a live `sudo powertop` run** (no root password
  was available in the session that wrote it) — it degrades to `unavailable` rather than
  showing wrong numbers, but if you have root, it's worth a real `sudo powertop --csv`
  run to confirm the parser actually finds the right columns on this machine. GUI "Power"
  tab (`branches/gui/gui-power.js`), TUI Power screen (`p` key in `tui-app.ts` — manually
  smoke-tested against real processes on this machine, ranked list and refresh both work).
- ✅ Sensitive Action Confirmation Flow, Kernel Parameter Manager, Dependency Manager
  (uncommitted as of this writing — see the note above): `branches/shared/tuning/
  {sensitive-auth,kernel-cmdline-service,dependency-service}.js`. This app's first
  boot/hardware-risk-tier mutation: a three-gate human confirmation (dry-run → two
  fresh sudo+ksshaskpass/pkexec authentications → 15s+checkbox final gate, no further
  prompt) gates a curated, `grubby`-based kernel command-line parameter manager.
  **Important:** this system uses Fedora BLS — `/etc/default/grub`'s `GRUB_CMDLINE_LINUX`
  is empty and two leftover lines in it are inert; the real source is
  `/etc/kernel/cmdline`, and `grubby --update-kernel=ALL` is the correct write path, not
  hand-editing GRUB config (confirmed by reading this exact machine's config). **Documented,
  unverified-in-session assumption:** gate 3 skipping a third prompt relies on `sudo`'s
  credential cache surviving across separate `execFile('sudo', ...)` calls without a
  controlling TTY — confirmed in principle (`ksshaskpass` present, `sudo` confirmed to
  require an askpass helper here) but never run through end-to-end with a real password,
  since doing that automatically would defeat the human-in-the-loop point of the feature.
  If gate 3 does prompt in practice, that's a safe degradation, not a bug — worth
  confirming on first real use. Dry-run stage of the TUI Kernel Params screen (`k` key)
  was smoke-tested live on this machine (parameter selection → value entry → dry-run
  diff → safe cancel, never reaching a real `grubby` call); the TUI Dependencies screen
  (`s` key) was smoke-tested against `ksshaskpass`'s real installed status here. GUI tabs:
  "Kernel Params" (`branches/gui/gui-kernel-params.js`), "Dependencies"
  (`branches/gui/gui-dependencies.js`) — GUI launch was smoke-tested for startup errors
  only, not visually confirmed (no screenshot tooling in that session).
- ✅ Privileged Web API hardening: `branches/gui/security-policy.js` — Chromium
  `disable-blink-features`, expanded `Permissions-Policy`, and Electron session
  permission guards for WebBluetooth/WebUSB/WebSerial/WebHID/WebGPU/etc. (uncommitted).
- ✅ Legacy `src/` removal + CSP/font alignment: header CSP in `security-policy.js` now
  matches `enhanced-index.html` Google Fonts allowances (uncommitted).
- ✅ Debug-gated logging: `branches/shared/log.js` + `branches/gui/log.js` — production
  paths stay quiet; set `PMM_DEBUG=1` (or `NODE_ENV=development`) for verbose warns.
- ✅ Top-level docs (`README.md`, `QUICKSTART.md`, `USAGE_GUIDE.md`, `PROJECT_SUMMARY.md`,
  `INDEX.md`, `GETTING_STARTED.md`) rewritten for `branches/` (2026-07-15).
- ✅ System Intelligence (Memory/Boot/Storage — uncommitted as of this writing):
  `branches/shared/monitoring/{memory-intelligence,boot-intelligence,storage-intelligence,
  system-intelligence-service}.js` — live zramctl compression analytics, PSI memory-pressure
  early warning, zswap/zram conflict detection, zram-optimal VM tuning
  (`swappiness=180`, `page-cluster=0`), systemd-analyze boot timeline snapshots/diffs with
  SVG plot capture (`~/.config/performance-mode-manager/boot-plot.svg`), service optimization
  hints, initrd size/module hints, block-device I/O scheduler recommendations, diskstats-based
  I/O latency sampling, fstrim.timer health, optional `filefrag` fragmentation on `$HOME`.
  Six diagnosis rules wire findings into `apply-fix.js` (`disableZswap`, `applyZramVmTuning`,
  `applyIoScheduler`, `maskService`, `enableTimer`). GUI Intelligence tab
  (`branches/gui/gui-intelligence.js`, `i` key / Intelligence tab), TUI `i` screen. One-click
  actions from Intelligence tab via `applyIntelligenceFix` IPC. **Not implemented (by design
  or scope):** zram-generator algorithm writes (recommendations only), full initrd
  lspci/lsusb module stripping workflow, eBPF `biolatency` histograms, in-GUI SVG boot diff
  overlay (path + inline preview only).
- ✅ CPU/Thermal & Network Intelligence (uncommitted as of this writing):
  `branches/shared/monitoring/{cpu-thermal-intelligence,network-intelligence}.js` extended
  through `system-intelligence-service.js` — thermal zone + optional `lm_sensors` reads,
  frequency-based throttle detection with persistent thermal history
  (`~/.config/performance-mode-manager/thermal-history.json`), sparkline + load correlation,
  context-aware governor/EPP recommendations, one-click `applyContextGovernor` /
  `setEnergyPerformancePreference`. Network: DNS latency probes (system/1.1.1.1/8.8.8.8),
  gateway ping RTT, Wi-Fi signal (`iw`/`/proc/net/wireless`), `/proc/net/dev` throughput
  sampling, optional loopback `iperf3`, sysctl profiling + runtime `applyNetworkSysctl`,
  suggested `/etc/sysctl.d/` drop-in text. Four diagnosis rules (`thermal-throttle`,
  `governor-mismatch`, `dns-slow`, `network-sysctl-suboptimal`). GUI Intelligence tab
  sections + TUI `i` screen. **Not implemented:** persistent auto-governor daemon loop,
  writing `/etc/sysctl.d/` files (runtime sysctl only), full iperf3 gateway tests without a
  server.
- ✅ AMD CPU/APU/GPU Management (uncommitted as of this writing):
  `branches/shared/monitoring/{amd-intelligence,amd-service}.js`, `branches/shared/tuning/
  {ryzenadj-service,amd-gpu-tuning-service}.js` — RyzenAdj `--info` parsing + gaming/battery/
  compile APU profiles with systemd unit generation, per-scenario profile recommendation
  (Lutris/compile/browser+battery), amd_pstate mode manager (GRUB via grubby), unified AMDGPU
  sysfs telemetry (util/VRAM/clocks/temps/power/DPM), firmware blob tracker (journalctl/dmesg vs
  `/lib/firmware/amdgpu`), VBIOS version, rocm-smi health, AGESA/DMI issue hints, Infinity
  Fabric summary from RyzenAdj, Curve Optimizer/amdctl availability gates. GUI **AMD** tab
  (`gui-amd.js`), TUI `y` screen. AMD kernel params merged into `KNOWN_KERNEL_PARAMS`
  (`amd_pstate`, `iomem`, `amdgpu.ppfeaturemask`, `amdgpu.runpm`). **Not implemented (by design
  or scope):** live Curve Optimizer/PBO2 MSR writes, amdctl P-state voltage apply + systemd,
  automatic scenario daemon loop, radeontop/amdgpu_top live merge, grub2-mkconfig (uses grubby
  BLS path), OEM VBIOS update workflow, full ECC page-retirement on APUs.
- ✅ Process & Resource Governance, Security-Performance Analysis, Data/Export (uncommitted
  as of this writing): `branches/shared/monitoring/{process-governance-intelligence,
  security-performance-intelligence,governance-service}.js`, `branches/shared/tuning/
  {cgroup-limits-service,config-snapshot-service}.js`, `branches/shared/reporting/
  {health-report-service,benchmark-service}.js` — composite process impact ranker (CPU + I/O
  + memory + context-switch weighting, `hiddenTax` flag for low-CPU/high-overhead processes),
  cgroup v2 limits under `user.slice` with persistence to `cgroup-limits.json`, Flatpak
  sandbox cgroup aggregation (`flatpak ps` + `/sys/fs/cgroup` reads), auditd CPU overhead +
  SELinux denial-rate profiling with policy-tuning suggestions (not disable-SELinux). Three
  diagnosis rules (`hidden-tax-processes`, `audit-overhead`, `selinux-denial-rate`) wired via
  `context.governance`. Auto-snapshot before mutating fixes (`apply-fix.js`, profile apply,
  cgroup limits). Markdown health report (`generateHealthReport` IPC), optional `stress-ng`
  quick benchmark with before/after delta in `benchmark-history.json`. GUI Governance tab
  (`gui-governance.js`), TUI `v` screen. **Not implemented (by design or scope):** PDF export
  (Markdown/clipboard only), Flatpak portal per-app limit writes, phoronix/geekbench orchestration,
  cgroup limit re-apply daemon on process restart, inline per-row drag sliders (select process +
  slider panel instead).
- ✅ Automated Firmware Update System & Platform (uncommitted as of this writing):
  `branches/shared/monitoring/{firmware-intelligence,firmware-service,firmware-validation-service,
  platform-service}.js`, `branches/shared/tuning/{firmware-policy-service,firmware-staging-service}.js`
  — unified fwupd/LVFS dashboard (devices + updates + `fwupd-refresh.timer` status), per-category
  policy engine (`~/.config/performance-mode-manager/firmware-policies.json`), staging queue with
  AC/battery gates and category ordering (`firmware-staging.json`), pre/post validation snapshots
  with benchmark/diagnostic regression diff (`firmware-validation.json`), OEM channel monitor
  (Lenovo IdeaPad Slim 3 15ABR8 support URL + Linux-relevant release-note hints), NVIDIA GSP/VBIOS
  via `nvidia-smi -q`, dock/peripheral fwupd candidates, battery charge threshold +
  `ideapad_laptop` conservation mode, adaptive thermal recommendations (RyzenAdj profile hints),
  PCIe GPU topology + lane-degradation detection (`lspci -vvv`), PSU load estimator, read-only fan
  hwmon sensors, hybrid AMD+NVIDIA status. GUI **Firmware** tab (`gui-firmware.js`), TUI `f`
  screen. IPC: `getFirmwareSnapshot`, `setFirmwarePolicy`, `stageFirmwareUpdates`,
  `clearFirmwareStaging`, `enableFwupdRefresh`, `captureFirmwareValidation`,
  `setBatteryChargeThreshold`, `applyFirmwareUpdate`. **Not implemented (by design or scope):**
  live OEM page scraping (support URLs only), scheduled maintenance-window daemon, fan-curve PWM
  writes, PRIME mode switching mutations, Timeshift/btrfs backup orchestration (disk-free check
  only), GSP regression database, automatic batched `fwupdmgr install` during off-hours.
- ✅ System Administration & systemd tooling (uncommitted as of this writing):
  `branches/shared/monitoring/{systemd-intelligence,systemd-admin-service,package-upgrade-intelligence,
  package-upgrade-service,config-intelligence,desktop-session-service,system-ops-service}.js`,
  `branches/shared/tuning/{systemd-hardening-service,cron-migration-service,etc-config-service}.js`
  — package upgrade boot-impact predictor (`dnf check-update` / `apt-get -s upgrade`), extended
  kernel parameter manager with distro detection (Fedora `grubby` + `/etc/kernel/cmdline` vs Debian
  `update-grub` + `/etc/default/grub`) and per-param categories/sources, `systemd-analyze security`
  audit + per-unit drill-down/isolation view, auto-hardening drop-in generator (`pmm-hardening.conf`),
  SELinux/AppArmor MAC awareness, timer collision analysis + journal timer health, cron→timer
  migration assistant, `/etc/` config git mirror (`~/.config/performance-mode-manager/etc-config-repo/`),
  sysctl/modprobe unified view, dracut/initramfs-tools advisor, KDE/GNOME autostart aggregation,
  Wayland/KWin tunable reference, Flatpak background monitor. GUI **System** tab (`gui-systemd.js`),
  TUI `u` screen. IPC: `getSystemOpsSnapshot`, `getServiceSecurityDetail`, `applyHardeningOverride`,
  `migrateCronEntry`, `commitEtcConfigSnapshot`. **Not implemented (by design or scope):** live OEM
  scraping, timer Gantt chart UI, full drop-in visual editor (preview via inspect), inotify auto-commit
  daemon, socket activation converter, PRIME GPU switching, AppArmor profile writes.
- ✅ Boot Image & Deep Kernel Optimization (uncommitted as of this writing):
  `branches/shared/monitoring/{boot-optimization-intelligence,boot-optimization-service,
  kernel-tuning-intelligence,kernel-tuning-service}.js`, `branches/shared/tuning/dracut-tuning-service.js`
  — hardware-aware dracut module pruning (`lspci`/`lsusb`/`/proc/mounts`), generates
  `/etc/dracut.conf.d/pmm-optimized.conf`, compression Pareto model (lz4/zstd/xz/gzip), hostonly
  advisor with fallback GRUB note, AMD microcode early-load checks, initrd size + `systemd-analyze`
  metrics, `/proc/config.gz` preemption detection + custom-kernel `.config` diff hints, compiler
  flag guide, simplified KconfigTune benchmark loop (`kconfig-tune-history.json`), CFS/EEVDF
  `sched_*` tunables panel with runtime writes. Integrated into System tab / TUI `u` screen via
  `system-ops-service`. IPC: `applyDracutOptimizedConf`, `regenerateInitramfs`,
  `applySchedulerTunable`, `runKconfigTuneStep`. **Not implemented (by design or scope):** live
  multi-compression dracut rebuild benchmark harness (Pareto uses modeled tradeoffs), full Bayesian
  KconfigTune (simplified round-robin + stress-ng), custom kernel compile orchestration, GRUB
  fallback entry writer.
- ✅ Desktop Stability & Responsiveness (uncommitted as of this writing):
  `branches/shared/monitoring/{desktop-stability-intelligence,desktop-stability-service}.js`,
  `branches/shared/tuning/desktop-stability-tuning-service.js` — kernel watchdog sysctls
  (`watchdog`, `softlockup_panic`, `nmi_watchdog`, `watchdog_thresh`, `hung_task_timeout_secs`)
  with desktop vs VM recommendations, hardware WDT detection (`/dev/watchdog`, sp5100_tco hints),
  systemd `RuntimeWatchdogSec`/`RebootWatchdogSec` drop-in writes, OOM kill journal timeline +
  PSI memory-pressure correlation, panic/kdump status (`kernel.panic*`, `kdumpctl`), hung-task
  journal parsing, CFS/EEVDF scheduler presets (`balanced`, `zen-desktop`, `server-throughput`),
  Ananicy-style priority rule DB + mismatch highlighting, `nice`/`ionice`/`cpulimit` apply,
  C-state residency from cpuidle sysfs, wakeup/IRQ ranking from `/proc/interrupts`, TLP/
  auto-cpufreq/PPD conflict detector. GUI **Stability** tab (`gui-stability.js`), TUI `b`
  screen (`z` zen preset, `w` softlockup_panic, `s` systemd watchdog). IPC:
  `getDesktopStabilitySnapshot`, `applyWatchdogSysctl`, `applyPanicSysctl`,
  `applySchedulerPreset`, `applyProcessNice`, `applyProcessIonice`, `applyCpulimit`,
  `setSystemdWatchdog`. **Not implemented (by design or scope):** live KWin frame histogram /
  D-Bus compositor lag, evdev↔KWin input-latency correlation, Ananicy launch-hook daemon,
  full `/etc/kdump.conf` editor, scheduler per-tunable sliders (presets + list only),
  wakeup-source delta sampling (static IRQ counts).
- ✅ PSI / Pressure Stall Information (uncommitted as of this writing):
  `branches/shared/monitoring/{psi-intelligence,psi-service,psi-trigger-service}.js`,
  `branches/shared/tuning/psi-tuning-service.js` — live `/proc/pressure/{cpu,memory,io}`
  dashboard with sparklines + JSON history (`psi-history.json`), systemd slice aggregator,
  Flatpak cgroup PSI, top cgroup tree walk, baseline/anomaly detection (`psi-baseline.json`),
  adaptive trigger threshold advisor, 1s threshold trigger monitor with snapshots
  (`psi-snapshots.json`), kernel journal correlation, oomd-style proactive kill candidate,
  remediation (renice/ionice/drop_caches/zram hint). GUI **Pressure** tab (`gui-psi.js`),
  TUI `j` screen. IPC: `getPsiSnapshot`, `savePsiTriggers`, `updatePsiBaseline`,
  `applyPsiRemediation`. MOTD + health report PSI sections. **Not implemented (by design or
  scope):** SQLite history, kernel poll() epoll FD loop (uses avg10 sampling), full cgroup
  tree UI editor, PSI-aware automatic profile switching daemon, live statistical correlation
  engine.
- ✅ Full test suite: `tests/*.test.js` (308 named `node:test` cases in the current working
  tree, `npm test`), `.eslintrc.cjs` (`npm run lint`).
- ✅ Three-layer backend split (monitoring/tuning/diagnosis) and `apply-fix.js` bridge —
  completed 2026-07-14, predates the above but still commonly rediscovered as "missing"
  by agents reading the legacy docs. `system-controller.js` (the old god-class) **no
  longer exists** — if a doc still references it, that doc is stale (see §5).
- ✅ Quality / security hardening pass (uncommitted as of this writing — check `git status`):
  `branches/shared/tuning/privileged-file-write.js` replaces heredoc-based privileged
  writes in cron-migration / systemd-hardening / dracut-tuning (delimiter-injection fix);
  cron user-spool parse + OnCalendar weekday/monthly fixes in `systemd-intelligence.js`;
  PSI `renice_background` nice-gate inversion + oomd `memoryMb` from `rss`; PSI auto-
  remediation now threads `sensitiveAuth`; Stability nice/ionice/cpulimit auth; GUI XSS
  escapes in firmware/AMD tabs; `asDependencyId` + snapshot-before-validate in apply-fix;
  ionice class error-string correction.
- ✅ Audit regression hardening (uncommitted as of this writing):
  `privileged-file-write.js` now rejects traversal/non-canonical/non-system paths;
  desktop sysctl, USB autosuspend, and THP fallbacks use it instead of `bash -c`; cgroup,
  nice/ionice/cpulimit, and realtime operations reject partial PIDs and cgroup persistence
  stores canonical numeric PIDs. Health parsing now honors logrotate `nocompress`, keeps
  locale and byte labels accurate, and emits POSIX-quoted MOTD text. Regression coverage:
  `tests/audit-regressions.test.js` (19 cases). See `CHANGELOG.md`.

## 4. Known, tracked, deliberately-not-fixed issues

Don't re-flag these as new discoveries — they're known, low-severity, and left alone on
purpose:

- `PerformanceModeTUI.ask()` throws `ERR_USE_AFTER_CLOSE` under piped multi-line stdin
  that closes before all lines are consumed. Doesn't affect real interactive terminals.
- `npm audit` flags advisories in `node-tar` via the `electron-builder` devDependency —
  build-time only, not shipped in the runtime app.

## 5. Doc map — what's current vs. deprecated

| Doc | Status |
|---|---|
| `AGENTS.md` (this file) | **Current** — check first |
| `CHANGELOG.md` | **Current** — unreleased bug-fix and regression-test record |
| `ARCHITECTURE.md` | **Current** — rewritten 2026-07-15 to match `branches/` |
| `BRANCHED_FEATURES.md` | Current-ish, has a "Recently Added" addendum at the bottom for anything not yet folded into the main tables |
| `BRANCHED_VERSION_README.md`, `SUPERUSER_MODE.md` | Mostly current; still describe the pre-2026-07-14 single `system-controller.js` class in places — the file-location pointers were corrected, but treat AGENTS.md/ARCHITECTURE.md as authoritative over these for architecture |
| `START_HERE.md`, `BRANCHED_QUICKSTART.md` | Current — generic run/troubleshoot instructions, no stale architecture claims |
| `README.md`, `QUICKSTART.md`, `USAGE_GUIDE.md`, `PROJECT_SUMMARY.md`, `INDEX.md`, `GETTING_STARTED.md` | **Current** — rewritten 2026-07-15 for `branches/`; prefer these or `START_HERE.md` for human onboarding |
| `docs/superpowers/specs/*.md`, `docs/superpowers/plans/*.md` | Historical design specs/plans, dated — useful for "why," not "current state" |

## 6. Versioning

Development happens here, in `branched-performance-mode-manager/`. Separately,
`git/Product:Performance.manager.app:X.Y.Z/` (one level up) holds frozen,
independent-git-repo release snapshots taken via `git archive HEAD` — those are not
where you develop, and this file does not need to be duplicated into them.

## 6b. Partial TypeScript migration (2026-07-16)

**In TypeScript (source of truth for these surfaces):**
- `branches/tui/**/*.ts` — entire TUI; run with `tsx` (`npm run start:tui`)
- `tests/**/*.ts` — full test suite via `tsx --test` (`npm test`)
- Tooling: `tsconfig.json`, `types/js-backend-shims.d.ts` (ambient boundary for JS backends),
  ESLint `@typescript-eslint` for TUI/tests, Prettier (`.prettierrc.json`)

**Still JavaScript (unchanged):**
- `branches/gui/**` — Electron main, preload (`preload.cjs`), renderer
- `branches/shared/**` — all backend (monitoring, tuning, diagnosis, linux-v*, native
  `/proc`/`/sys` and shell-out collectors)

TUI/tests import shared/gui as **JS modules** (`.js` import specifiers). Ambient shims treat
those backends as untyped at the boundary. Migrated TS files may carry `// @ts-nocheck` for
incremental typing; remove as types are added.

**Fully typed TUI modules (nocheck removed):** `responsive.ts`, `detect-background.ts`,
`monitor-timeline.ts`, `monitor-mouse.ts`, `raw-session.ts`, `tui-constants.ts`.
`tsx` is a **production dependency**. Prefer `npm run start:tui` always.

Commands:
- `npm run typecheck` — `tsc --noEmit` for TUI + tests
- `npm run lint` — ESLint over TS (tui/tests) + remaining JS
- `npm run format` / `format:check` — Prettier
- `npm test` — `tsx --test 'tests/**/*.test.ts'`
- `npm run start:tui` — `tsx branches/tui/tui-app.ts`

Do **not** reintroduce `.js` under `branches/tui/` or `tests/` without converting back.

### Multilanguage ops (required)

- **Do not** run `npm run start:tui` — Node cannot resolve `.js` → `.ts` imports.
- **Always** use `npm run start:tui` / `npm run dev:tui` (runs `tsx`).
- `tsx` is a **runtime dependency** (in `dependencies`, not only `devDependencies`) so TUI works with a normal `npm install` even when dev tooling is omitted.
- GUI remains plain Node/Electron: `npm run start:gui`.
- Tests require `tsx`: `npm test`.
- `bin/performance-mode-manager` launches GUI via `npm start` (unchanged).



## 7. Before you start work

1. Run `git log --oneline -20` in this directory to see what's changed recently.
2. Re-read §3 and §4 above so you don't redo finished work or re-report known issues.
3. Run `npm test` and `npm run lint` — both should be clean; if they aren't, that's a
   real regression, not stale docs.
4. When you finish something non-trivial, add it to §3 (or remove it from §4 if you
   actually fixed a tracked issue) so the next agent sees it.
