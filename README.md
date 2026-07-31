# Performance Mode Manager v2.0

A Fedora-focused system performance manager with **Electron GUI** and **terminal UI**, sharing one hardened backend under `branches/`.

## Quick start

```bash
cd branched-performance-mode-manager
npm install
npm run start:gui   # Electron desktop app (default)
npm run start:tui   # Terminal UI
```

## What it does

- Apply performance profiles (Balanced, Power Saver, Performance, Extreme modes, Custom)
- Stop/start allow-listed systemd services (Bluetooth, CUPS, Avahi, …)
- Terminate allow-listed desktop apps (Firefox, Chrome, Steam, …) — same-UID only
- Monitor CPU, RAM, GPU, power, temperature, disks, and processes
- Diagnose conflicts, profile drift, thermal pressure, swap pressure
- Estimate per-process CPU/GPU power draw
- Manage kernel cmdline parameters and optional dependencies (gated sensitive flows)

## Architecture

```
branches/
├── shared/   # typed monitoring, tuning, diagnosis, and fix orchestration
├── gui/      # Electron TypeScript (main.ts, preload.cts, gui-renderer.ts) + static HTML/CSS
└── tui/      # Terminal UI (TypeScript: tui-app.ts via tsx)
```

Legacy v1 `src/` was removed 2026-07-15. See [ARCHITECTURE.md](ARCHITECTURE.md) and [AGENTS.md](AGENTS.md) for the full map.

## Documentation

| Doc | Purpose |
|-----|---------|
| [START_HERE.md](START_HERE.md) | First-run walkthrough |
| [BRANCHED_QUICKSTART.md](BRANCHED_QUICKSTART.md) | Examples by use case |
| [BRANCHED_FEATURES.md](BRANCHED_FEATURES.md) | Feature tables |
| [BRANCHED_VERSION_README.md](BRANCHED_VERSION_README.md) | Multi-version overview |
| [ARCHITECTURE.md](ARCHITECTURE.md) | Technical architecture |
| [AGENTS.md](AGENTS.md) | Maintainer / AI agent checklist |

## Development

```bash
npm test        # 113 tests (node --test)
npm run lint    # ESLint
PMM_DEBUG=1 npm run start:gui   # Verbose warn/debug logging
```

## Requirements

- Fedora 44+ (developed on KDE Plasma; backend is distro-generic where possible)
- Node.js 18+
- `pkexec` / `sudo` + `ksshaskpass` for privileged operations
