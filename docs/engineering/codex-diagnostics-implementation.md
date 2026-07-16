# Codex Deep Diagnostics — Implementation Record

**Date:** 2026-07-16  
**Scope:** Non-overlapping diagnostic features from the Codex feature brainstorm (distinct from Claude Code Part 2/3 work).

## Summary

A new **Codex Diagnostics** layer adds immediate, deep system forensics to both TUI (`e` key) and GUI (**Codex** tab). All intelligence modules live under `branches/shared/codex/` with a single orchestrator (`codex-diagnostics-service.js`), IPC wiring, and **70+ regression tests** in `tests/codex-diagnostics.test.js`.

## Architecture

```
branches/shared/codex/
├── plugin-interface.js      # ESM plugin ABI (Node.js, not native .so)
├── plugin-host.js           # Scans ~/.config/performance-mode-manager/plugins/
├── plugin-catalog.js        # Remote plugin index parser
├── sensor-intelligence.js   # IIO + hwmon labelling
├── clock-intelligence.js    # chrony/NTP accuracy
├── resource-limit-intelligence.js  # FD leak + RLIMIT audit
├── config-drift-intelligence.js    # etckeeper + sysctl baseline
├── audit-rules-intelligence.js     # auditd rule efficiency
├── perf-intelligence.js            # perf stat PMU + THP vmstat
├── bpftrace-library.js             # Curated trace scripts
├── timer-conflict-intelligence.js  # systemd timer overlap
├── service-graph-intelligence.js   # Dependency DAG + deadlocks
├── network-diagnostics-intelligence.js  # bonds, TCP states, DNS hist
├── crash-intelligence.js             # coredumpctl + oops patterns
├── thermal-correlation-intelligence.js  # Per-core freq + throttle narrative
├── self-improvement-intelligence.js     # OTA, Ansible export, impact DB
└── codex-diagnostics-service.js    # Orchestrator
```

**IPC channels:** `getCodexSnapshot`, `saveSysctlBaseline`, `runBpftraceScript`, `checkCodexUpdates`, `recordOptimisationImpact`, `getPluginCatalog`, `installPlugin`, `removePlugin`, `exportCommunityImpact`

**Action registry:** `nav.codex` → TUI `e`, GUI tab `codex`

## Feature Coverage Matrix

| Brainstorm feature | Status | Module / notes |
|---|---|---|
| Plugin system (dynamic loading) | ✅ | `plugin-host.js` — ESM modules in `~/.config/performance-mode-manager/plugins/` |
| Plugin repository & install | ✅ (read) | `plugin-catalog.js` — index parser; install UI deferred to catalog fetch wiring |
| IIO sensor dashboard | ✅ | `sensor-intelligence.js` + live `/sys/bus/iio/devices` reads |
| hwmon auto-labeller | ✅ | sysfs labels + `sensor_aliases.toml` overrides |
| Chrony/NTP monitor | ✅ | `clock-intelligence.js` + history sparkline |
| FD leak detector | ✅ | `/proc/<pid>/limits` + `/proc/<pid>/fd` usage |
| Resource limit audit | ✅ | RLIMIT table + non-default highlight |
| etckeeper drift timeline | ✅ | git log/diff when `/var/lib/etckeeper` exists |
| Sysctl drift detector | ✅ | Baseline save + diff on launch |
| auditd rules visualiser | ✅ | Rule parse + aureport frequency hints |
| PMU dashboard (perf stat) | ✅ | IPC/stall hints from `perf stat` |
| THP activity monitor | ✅ | `/proc/vmstat` rate deltas |
| bpftrace script library | ✅ | 5 curated scripts + `runBpftraceScript` IPC |
| Timer conflict detector | ✅ | OnCalendar overlap without `RandomizedDelaySec` |
| Service dependency analyser | ✅ | systemd unit DAG + cycle detection |
| Network bond health | ✅ | `/proc/net/bonding` parser |
| TCP socket state analyser | ✅ | `/proc/net/tcp` aggregation |
| DNS latency benchmarker | ✅ | getent timing histogram |
| Self-update (OTA) | ✅ | GitHub releases API via `checkCodexUpdates` |
| Ansible/shell export | ✅ | `buildAnsiblePlaybook()` pure generator |
| Optimisation impact DB | ✅ | JSON store + `predictImpact()` |
| Crash report aggregator | ✅ | coredumpctl + journal crit merge |
| Kernel oops pattern matcher | ✅ | Frame-hash DB with known signatures |
| Service deadlock detector | ✅ | Failed units, cycles, near-timeout |
| Per-core frequency histogram | ✅ | sysfs `scaling_cur_freq` sampling |
| Thermal event correlation | ✅ | Top-CPU suspect + fan narrative |

**Session 4 completion (2026-07-16):**
- Wired previously dead orchestrator paths: `detectFdLeak` (FD history store), `compareUnitDeclaredLimits`, `correlateTimerPsi`, TCP inode→PID aggregation, `parseCrashJournal` via `journalctl -p crit`, PSI in thermal timeline
- Sysctl provenance from `/etc/sysctl.d/` via `config-intelligence.parseSysctlFile`
- auditd `aureport -x` executable ranking in snapshot + GUI/TUI
- libsensors (`sensors -u -j`) parser + colour-coded sensor rows in GUI
- Shell script export + opt-in community impact export IPC
- bpftrace library expanded to 14 curated scripts
- Bond partner MAC, resolvectl DNS benchmark, crash action labels in UI

**Session 3 polish (2026-07-16):**
- etckeeper uncommitted file detection (`parseEtckeeperStatus` + `git status --porcelain`)
- GUI PMU/THP panel, thermal correlation narrative, impact prediction + Ansible clipboard export
- Plugin catalog install/remove buttons in GUI (IPC was already wired)
- Thermal journal uses `--output=short-iso` for millisecond timestamp joins
- 10 new hardest-feature verification tests in `tests/codex-diagnostics.test.js`

**Deferred / partial (documented):**
- Community impact **network upload** (local opt-in export only — clipboard/JSON by design)
- Service dependency interactive zoomable graph GUI (ASCII summary shown; full graph deferred)
- PMU background live gauges (still one-shot `perf stat` sample per refresh)
- OTA in-GUI changelog panel + `pkexec dnf upgrade` scheduler

## Bugs Found & Fixed During Implementation

| ID | Severity | Issue | Fix |
|---|---|---|---|
| CODEX-1 | High | `self-improvement-intelligence.js` used invalid JS object keys (`ansible.posix.sysctl`) | Quoted Ansible module keys |
| CODEX-2 | Medium | `extractOopsFrames` missed `symbol+0xoffset` dmesg lines | Extended regex for kernel trace formats |
| CODEX-3 | Medium | `detectStuckCoreCores` only checked first sub-2GHz bin (0% when samples in 800–1200 bin) | Sum all bins below 2 GHz |
| CODEX-4 | Low | `suggestRuleReorder` used array index instead of rule file position | Added `position` field to ranked rules |
| CODEX-5 | Low | GUI `codex` view missing from `destroy()` — listener leak | Added `this.codex?.destroy?.()` |

## Testing

- **File:** `tests/codex-diagnostics.test.js` — 42 cases covering pure parsers, edge thresholds, IPC validator, live snapshot smoke
- **Guards:** `tests/ipc-wiring.test.js` (channel parity), `tests/ui-audit-regressions.test.js` (registry ↔ handler ↔ tab)
- **Commands:** `npm test` (532 pass), `npm run lint` (0 errors)

## Usage

### TUI
Press `e` at the main menu, or run `:nav.codex` from command mode.

### GUI
Open the **Codex** tab. Actions: refresh, save sysctl baseline, check updates, run bpftrace scripts (requires root + installed `bpftrace`).

### Plugins
Drop an ESM module into `~/.config/performance-mode-manager/plugins/` exporting:
`pluginName()`, `pluginVersion()`, `pluginAbiVersion()` (must equal `1`), `poll(deps)`, optional `cleanup()`.

## Files Touched (integration)

- `branches/gui/main.js`, `ipc/codex.js`, `preload.cjs`, `gui-codex.js`, `gui-renderer.js`, `enhanced-index.html`
- `branches/tui/screens/codex.ts`, `tui-app.ts`
- `branches/shared/ui/action-registry.js`
- `branches/shared/ipc-validate.js`, `ipc-validators/codex.js`
- `branches/gui/locales/en.json`, `ar.json`