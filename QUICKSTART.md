# Quick Start

## 30-second setup

```bash
cd branched-performance-mode-manager
npm install
npm run start:gui
```

Or the terminal UI:

```bash
npm run start:tui
```

## First run (GUI)

1. App opens → sidebar shows live CPU/RAM/GPU/power/temp
2. Pick a profile: Balanced, Power Saver, Performance, or an Extreme mode
3. Open tabs for Services, Processes, Monitor, Diagnostics, Power, Kernel Params, Dependencies
4. Changes apply via the shared backend (`branches/shared/tuning/`)

## First run (TUI)

1. `npm run start:tui`
2. Press `1`–`5` + Enter for profiles, `m` for monitor, `g` diagnostics, `p` power
3. `?` for help, `q` or `0` to exit

## Privileged operations

Some actions need root (service control, sysctl, kernel params). The app uses `pkexec` or `sudo` with `ksshaskpass` when available. Install the helper from the Dependencies screen/tab if prompted.

## More detail

- [START_HERE.md](START_HERE.md) — fuller onboarding
- [BRANCHED_QUICKSTART.md](BRANCHED_QUICKSTART.md) — gaming, battery, custom examples
- [ARCHITECTURE.md](ARCHITECTURE.md) — how the pieces fit together