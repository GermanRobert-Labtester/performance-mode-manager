# AGENTS.md — read this before touching this repo

This project is actively developed by multiple AI coding tools (Claude Code, Mistral
"vibe", Antigravity, Grok, Codex, and possibly others) across different sessions, often
without shared memory of each other's work. **This file is the single source of truth for
"what's already done" — check it and the actual source before re-implementing anything.**
If you finish notable work, update this file so the next agent doesn't redo it.

Last updated: 2026-07-16. HEAD is `7cc87ae` — the **command & discoverability layer**
(Part 1 of a three-part UI/UX programme). Suite is now **403 `node:test` cases**, green.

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

Design + remaining plan (Parts 2 and 3 are **written but not built**):
- `docs/superpowers/specs/2026-07-16-command-discoverability-design.md`
- `docs/superpowers/plans/2026-07-16-part2-theming-completion-and-qol-state.md`
- `docs/superpowers/plans/2026-07-16-part3-layout-a11y-and-test-synthesis.md`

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
  `npm run start:gui`) and `branches/tui/tui-app.js` (TUI, `npm run start:tui`).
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
│   │                                  # descriptor into a real tuning call. Diagnosis must
│   │                                  # never import Tuning directly — this is the boundary.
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
    ├── tui-app.js, themes.js, monitor-fields.js, monitor-input.js, monitor-layouts.js,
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
  tab (`branches/gui/gui-power.js`), TUI Power screen (`p` key in `tui-app.js` — manually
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

## 7. Before you start work

1. Run `git log --oneline -20` in this directory to see what's changed recently.
2. Re-read §3 and §4 above so you don't redo finished work or re-report known issues.
3. Run `npm test` and `npm run lint` — both should be clean; if they aren't, that's a
   real regression, not stale docs.
4. When you finish something non-trivial, add it to §3 (or remove it from §4 if you
   actually fixed a tracked issue) so the next agent sees it.
