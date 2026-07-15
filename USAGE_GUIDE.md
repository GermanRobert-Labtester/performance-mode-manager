# Usage Guide

## Launch

```bash
npm run start:gui    # Desktop
npm run start:tui    # Terminal
```

## GUI workflow

### Profiles

Use the sidebar profile cards. Extreme and Custom modes show a confirmation dialog describing services/processes affected.

### Services tab

Toggle individual allow-listed services. Tooltips explain Fedora-specific impact (Bluetooth, CUPS, ModemManager, …).

### Processes tab

View top consumers; kill only allow-listed desktop apps. System processes and other users' processes are blocked.

### Monitor tab

Extended stats: disks, network, thermals, load, uptime. Field picker and layout styles match the TUI monitor.

### Diagnostics tab

Read-only findings with optional one-click fixes (routed through `apply-fix.js`, not direct mutation from diagnosis).

### Power tab

Ranked per-process CPU/GPU wattage estimates. Sort by combined, CPU, or GPU.

### Kernel Params / Dependencies

High-risk kernel cmdline edits use the three-gate sensitive flow. Dependencies installs `ksshaskpass` via `pkexec dnf`.

## TUI workflow

| Key | Action |
|-----|--------|
| 1–5 | Apply profile |
| 6 | Custom mode |
| 7–8 | Services / processes |
| m | System monitor |
| g | Diagnostics |
| p | Per-process power |
| k | Kernel parameters |
| s | Dependencies |
| ? | Help |
| q / 0 | Exit |

## Custom profiles

In GUI Custom mode or TUI option 6, select services to stop and processes to kill. Only allow-listed targets appear.

## Troubleshooting

- **Permission denied:** run with `pkexec` available or install `ksshaskpass` (Dependencies tab)
- **Fonts not loading:** header CSP allows Google Fonts (see `security-policy.js`)
- **Verbose logs:** `PMM_DEBUG=1 npm run start:gui`

## Reference

- Service allowlist: `branches/shared/tuning/core-profiles.js` (`SAFE_SERVICES`)
- Process policy: `branches/shared/tuning/process-policy.js`
- Feature matrix: [BRANCHED_FEATURES.md](BRANCHED_FEATURES.md)