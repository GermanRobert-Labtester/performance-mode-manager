# Performance Mode Manager

> **⚠️ Deprecated (2026-07-15):** this document describes the original v1.0 `src/`
> prototype, which is dead code — nothing in `package.json` references it. The current
> app lives under `branches/` (GUI + TUI + shared backend). For accurate current docs,
> see [AGENTS.md](AGENTS.md), [ARCHITECTURE.md](ARCHITECTURE.md), and
> [BRANCHED_VERSION_README.md](BRANCHED_VERSION_README.md).

A lightweight Electron GUI for Fedora KDE Plasma that helps you optimize system performance by selectively stopping services and processes.

## Features

✨ **Key Features:**
- 📊 Real-time system monitoring (CPU, RAM, GPU, Power usage)
- 🛑 Stop/start system services with a single click
- 💾 Terminate resource-hungry processes
- ⚡ Quick performance profiles (Balanced, Performance, Power Saver)
- ⚙️ Custom configuration for fine-tuned control
- 🔍 Search and filter services/processes
- 📈 Sort processes by CPU, Memory, or Name

## Installation

### Prerequisites
- Fedora 44+ with KDE Plasma
- Node.js and npm
- pkexec (for sudo access to systemctl)

### Setup

1. **Clone/Navigate to the project:**
```bash
cd /home/robertsrff/performance-mode-manager
```

2. **Install dependencies:**
```bash
npm install
```

3. **Start the application:**
```bash
npm start
```

## Usage

### Quick Profiles
Click one of the quick profile buttons in the sidebar:
- **Balanced** - No changes (baseline)
- **Performance** - Stops non-essential services (Bluetooth, CUPS, Avahi)
- **Power Saver** - Aggressive optimization for battery life
- **Custom** - Manually select what to stop

### Manual Control
1. Go to the **Services** tab to stop/start system services
2. Go to the **Processes** tab to terminate running applications
3. Use checkboxes to select what to disable
4. Monitor impact in real-time via system stats

### System Stats
The sidebar displays live metrics:
- **CPU** - Processor utilization
- **RAM** - Memory usage
- **GPU** - Graphics processor usage
- **Power** - Current power consumption (Watts)

## Services You Can Stop

Common candidates for disabling:
- **bluetooth.service** - Bluetooth adapter (saves power)
- **cups.service** - Printing service
- **avahi-daemon.service** - Service discovery
- **ModemManager.service** - Cellular modem manager
- **irqbalance.service** - IRQ balancing daemon

⚠️ **Warning:** Do not stop critical services like:
- NetworkManager.service
- systemd-journald.service
- systemd-logind.service

## Performance Impact

Disabling unnecessary services typically provides:
- **CPU reduction**: 2-5% lower baseline
- **RAM savings**: 100-500 MB freed
- **Power savings**: 0.5-2W lower draw
- **Responsiveness**: Noticeably faster system feel

## Architecture

```
performance-mode-manager/
├── src/
│   ├── main.js           # Electron main process
│   ├── preload.js        # Preload script for IPC
│   ├── renderer.js       # Frontend logic
│   ├── ipc-handler.js    # IPC event handlers
│   ├── index.html        # UI markup
│   └── styles.css        # Styling
├── package.json
└── README.md
```

## System Requirements

- **OS**: Fedora 44 with KDE Plasma
- **RAM**: 2GB minimum
- **Disk**: 100MB
- **Permissions**: Needs sudo access via pkexec

## Troubleshooting

### "Command not found" errors
- Install missing system utilities: `dnf install -y psmisc procps-ng`

### pkexec password prompts
- Install: `dnf install -y polkit-kde-agent-1`

### GPU stats showing 0%
- Install: `dnf install -y nvidia-utils` (for NVIDIA GPUs)

### Application won't start
- Clear cache: `rm -rf ~/.cache/electron`
- Reinstall: `npm install --force`

## Building for Distribution

To create a standalone executable:
```bash
npm run build
```

This creates a desktop package under `dist/`.

## License

MIT

## Contributing

Bug reports and feature requests welcome! Please test thoroughly before stopping critical services.

## Version

**v1.0.0** - Initial release
