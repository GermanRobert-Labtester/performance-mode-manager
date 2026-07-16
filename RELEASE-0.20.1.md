# Performance Mode Manager — Product release 0.20.1

**Date:** 2026-07-16  
**Source:** `branched-performance-mode-manager` (pre–TypeScript migration freeze)  
**Language/stack:** JavaScript (Node ESM) + Electron GUI + Node TUI  

## Summary

Major product expansion beyond 0.10.x: multi-edition Linux diagnostics (Deep through V7), platform health, QOL/verification/recovery, Codex, headless API, global search, theming/a11y completion, and security hardening. This snapshot is the last full JavaScript line before the planned TypeScript integration.

## Highlights

### Diagnostics editions
- **Linux Deep** — 160 cross-subsystem features  
- **Linux V3** — 204 features (containers, DNS, modules, cgroups, LUKS, …)  
- **Linux V4** — Landlock, seccomp, immutable OS, PTP/TLS, networkd, LSM, eBPF, …  
- **Linux V5** — 240 features (LVM, netfs, D-Bus/polkit, keyrings, FIDO, Bluetooth, USB, HID, camera, gaming, PCIe, RAS, Android, …)  
- **Linux V6** — 200 desktop/peripheral features (USB, Thunderbolt/USB4, Bluetooth, libinput, tablets, webcam, sensors, udev, media, logind, portals, clipboard, MIME, notifications, a11y, tokens, secrets, controllers, search, kiosk)  
- **Linux V7** — 200 developer-tools features (strace/perf/eBPF/ftrace, systemd, journal/coredump, debuggers, cgroups, namespaces, security, sandbox, net, storage, LVM/crypto, fs, boot, hardware, containers)

### Platform & ops
- Correlated event timeline (journalctl/dmesg), metric history, GUI/TUI Timeline  
- Platform health: I2C, KWin, log patterns, storage cleanup, RPM, Docker, Electron/Wayland telemetry  
- Linux Surface stack (SELinux, AppArmor, nftables, WireGuard, KVM, PipeWire, boot/USB, …)  
- Linux-wide Memory/Security panels  

### QOL / verification / recovery / audit
- NL command parser, snapshot diff, undo/redo, named profiles, wizard, session export, glossary  
- Verification contracts, pipeline (`CODEX_VERIFY` / `usePipeline`), deferred post-reboot checks  
- Recovery playbooks, safe-mode harness, emergency recover, Snapper wrapper  
- Agent session audit, property/golden/invariant testing, KernelInterface mocks  

### Codex & headless
- Codex deep diagnostics + plugin host IPC  
- Headless NDJSON API (`npm run start:headless`)  
- `.codexscript`, regression bisect planner, thermal budget, advanced tuning  

### UI / a11y / search
- Unified action registry (TUI + GUI)  
- Global search with deadline-bounded providers  
- System tray, responsive TUI/GUI, progress/ETA, comparison panels  
- 32 GUI / 23 TUI themes, risk vocabulary, desktop notifications  

### Security
- Sensitive auth allowlists, privileged file writes (no shell heredocs)  
- IPC validators, safe-path, process policy  
- Plugin SHA-256 mandatory; MOTD/systemd unit hardening  

## Navigation (selected)

| Surface | Key / tab |
|---------|-----------|
| Linux Deep | `L` / GUI tab |
| Linux V3 | `V` |
| Linux V4 | `Z` |
| Linux V5 | `Y` |
| Linux V6 | `O` |
| Linux V7 | `D` |

## Tests

- Full suite: **2215** `node:test` cases (green at freeze)  
- Lint: clean  

## Install / run

```bash
npm install
npm test
npm run start:gui    # Electron
npm run start:tui    # Terminal
npm run start:headless
```

## Next planned work (not in this freeze)

- Full TypeScript migration (source of truth → `.ts`, emit to `dist/`) — deferred intentionally after this release snapshot.
