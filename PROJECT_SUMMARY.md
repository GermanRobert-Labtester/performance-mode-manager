# Project Summary

## Overview

**Performance Mode Manager v2.0** is a dual-interface Fedora system tuner:

- **GUI** — Electron app with 25 themes, notifications, i18n (EN/AR), accessibility
- **TUI** — Full-featured terminal UI with monitor, diagnostics, power, kernel params
- **Shared backend** — One `branches/shared/` codebase; no duplicated system logic

## Profiles

| Profile | Typical use |
|---------|-------------|
| Balanced | No changes |
| Power Saver | Light battery savings |
| Performance | Gaming / heavy workloads |
| Extreme Power Saver | Maximum battery |
| Extreme Performance | Maximum throughput |
| Custom | Pick services + processes manually |

## Security model

- Renderer sandboxed (`contextIsolation`, `sandbox`, no `nodeIntegration`)
- IPC channel allowlist + input validation (`ipc-validate.js`)
- Privileged commands via `execFile` + binary allowlist
- Process kill: same-UID + killable allowlist + protected denylist
- Sensitive kernel/dependency mutations: multi-gate human confirmation

## Status

- **Tests:** 113 (`npm test`)
- **Legacy `src/`:** removed 2026-07-15
- **Logging:** production-quiet by default; `PMM_DEBUG=1` for verbose warns

## Where to read more

- [ARCHITECTURE.md](ARCHITECTURE.md)
- [BRANCHED_FEATURES.md](BRANCHED_FEATURES.md)
- [AGENTS.md](AGENTS.md)