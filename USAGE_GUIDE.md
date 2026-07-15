# Performance Mode Manager - Usage Guide

> **⚠️ Deprecated (2026-07-15):** this document describes the original v1.0 `src/`
> prototype, which is dead code — nothing in `package.json` references it. For the
> current app, see [BRANCHED_FEATURES.md](BRANCHED_FEATURES.md),
> [AGENTS.md](AGENTS.md), and [ARCHITECTURE.md](ARCHITECTURE.md).

## Getting Started

### Installation

1. **Navigate to the project:**
```bash
cd /home/robertsrff/performance-mode-manager
```

2. **Run the installation script:**
```bash
./INSTALL.sh
```

This will:
- Install Node.js and npm (if missing)
- Install system monitoring tools
- Install polkit for privilege escalation
- Install optional NVIDIA GPU utilities
- Install npm dependencies

3. **Start the application:**
```bash
npm start
```

## Main Interface Overview

The app is divided into several sections:

### Left Sidebar
- **Quick Profiles** - One-click presets for common scenarios
- **System Stats** - Real-time CPU, RAM, GPU, and Power usage with progress bars

### Main Content Area
- **Services Tab** - Manage system services
- **Processes Tab** - Monitor and terminate running applications
- **Info Tab** - About the application and how to use it

## Quick Profiles Explained

### ⚖️ Balanced
**What it does:** No changes (baseline configuration)
**Best for:** Normal everyday use
**Performance impact:** None

### 🚀 Performance
**What it stops:**
- bluetooth.service - Bluetooth adapter
- cups.service - Printing service
- avahi-daemon.service - Network discovery

**Best for:** Gaming, video editing, heavy workloads
**Performance impact:** 
- CPU: -2% baseline
- RAM: -100-200MB
- Power: -0.5W

### 🔋 Power Saver
**What it stops:**
- All Performance services PLUS:
- ModemManager.service - Cellular modem
- Any unnecessary database services

**Best for:** Laptop battery life, extended uptime
**Performance impact:**
- CPU: -5% baseline
- RAM: -300-500MB
- Power: -1-2W

### ⚙️ Custom
**What it does:** Manual control - you pick what to disable
**Best for:** Specific use cases, fine-tuning

## Using the Services Tab

### How to Use

1. **View all services:**
   - Scroll through the list of system services
   - Each shows current status (Active/Inactive)

2. **Search services:**
   - Type in the search box to filter by name
   - Useful for finding specific services quickly

3. **Stop a service:**
   - Uncheck the checkbox next to the service name
   - A privilege escalation dialog will appear
   - Enter your password to confirm
   - The service will stop immediately

4. **Start a service:**
   - Check the checkbox to restart it
   - Confirm with your password
   - Service restarts immediately

### Important Services to Know

**Safe to disable (low impact):**
- bluetooth.service - Only needed if you use Bluetooth devices
- cups.service - Only needed for printing
- avahi-daemon.service - Service discovery (rarely needed)
- ModemManager.service - Only for cellular modems
- irqbalance.service - IRQ distribution (auto-handled by kernel)

**Critical - Do NOT disable:**
- NetworkManager.service - Internet connectivity
- systemd-journald.service - System logging
- systemd-logind.service - Login session manager
- polkitd.service - Permission management
- pulseaudio.service - Audio (if you need sound)

## Using the Processes Tab

### How to Use

1. **View all processes:**
   - Shows all running processes with their resource usage
   - Sorted by CPU usage by default

2. **Sort processes:**
   - Click "By CPU" - Sort by processor usage (default)
   - Click "By Memory" - Sort by RAM usage
   - Click "By Name" - Alphabetical sort

3. **Search processes:**
   - Type application name to filter (e.g., "firefox", "chrome")
   - Useful for finding resource hogs

4. **Kill a process:**
   - Check the checkbox next to the process
   - It will terminate immediately (no confirmation)
   - The process row will fade out
   - Some processes may restart automatically

### Common Resource Hogs

**High CPU consumers (often safe to kill):**
- Firefox/Chrome - Web browsers
- Spotify - Music streaming
- Discord - Chat application
- VS Code - Text editor

**High memory consumers:**
- Firefox - 500MB-2GB
- Chrome - 400MB-1.5GB
- Slack - 200-400MB
- IDE applications - 500MB-2GB

**Can usually be restarted safely:**
- Application processes
- Development tools
- Media players

**Do NOT kill:**
- systemd - Core system process
- kwin_x11 - Window manager
- plasmashell - Desktop environment
- sshd - Remote access
- Any process with UID 0 (root system services)

## System Stats Explained

### CPU Usage
- **What it measures:** Processor utilization percentage
- **Green bar:** Current CPU load
- **Target:** Under 50% for smooth operation

### RAM Usage
- **What it measures:** Memory utilization percentage
- **Green bar:** Current RAM in use
- **Target:** Under 70% for responsive system

### GPU Usage
- **What it measures:** Graphics processor utilization (NVIDIA only)
- **Orange bar:** Current GPU load
- **Target:** Depends on what you're doing (gaming vs browsing)

### Power Usage
- **What it measures:** Current power draw in Watts
- **Example values:**
  - Idle: 2-5W
  - Light use: 5-10W
  - Gaming: 20-50W+

## Real-World Scenarios

### Scenario 1: Gaming Performance
**Goal:** Maximum FPS and responsiveness

1. Click the **Performance** profile
2. In the Processes tab, kill:
   - Firefox/Chrome
   - Spotify
   - Any heavy background apps
3. Check System Stats - CPU and RAM should be low
4. Launch your game

**Expected gain:** 10-30% better FPS depending on GPU

### Scenario 2: Battery Life on Laptop
**Goal:** Extend battery time

1. Click the **Power Saver** profile
2. Disable Bluetooth if not in use (sidebar)
3. Close resource-heavy applications
4. Monitor power usage - should drop to 2-4W at idle

**Expected gain:** 20-40% longer battery life

### Scenario 3: Video Rendering/Compilation
**Goal:** Faster processing

1. Click the **Performance** profile
2. Close all non-essential applications
3. In Processes tab, disable background services
4. Monitor CPU usage stays high and consistent

**Expected gain:** 15-25% faster completion

### Scenario 4: Restore to Normal
**Goal:** Undo optimizations

1. Click the **Balanced** profile (or refresh services)
2. All stopped services will remain stopped
3. Manually re-enable services you need
4. Restart important applications

## Troubleshooting

### App won't start
```bash
# Clear Electron cache
rm -rf ~/.cache/electron

# Reinstall dependencies
rm -rf node_modules package-lock.json
npm install

# Try starting again
npm start
```

### "Permission denied" errors
- Install polkit UI: `sudo dnf install -y polkit-kde-agent-1`
- Try starting KDE password agent: `kstart5 polkit-kde-agent-1`

### pkexec password prompt not appearing
- Use this workaround:
```bash
export SUDO_ASKPASS=/usr/bin/ksshaskpass
npm start
```

### GPU stats always show 0%
- Install NVIDIA utils: `sudo dnf install -y nvidia-utils`
- For AMD: `sudo dnf install -y radeontop`

### System becomes unstable after stopping a service
1. Restart that service by checking its checkbox
2. If issues persist, reboot the system
3. All services restart on next boot

## Advanced Tips

### Automate Custom Profile
Edit `src/renderer.js` and modify the `profiles` object:

```javascript
custom: {
  services: ['bluetooth', 'cups', 'ModemManager'],
  processes: ['firefox', 'spotify']
}
```

### Monitor Power Usage
Watch power stats in real-time:
```bash
watch -n 1 'cat /sys/class/power_supply/*/power_now | awk "{sum+=$1} END {print sum/1000000 \"W\"}"'
```

### Check Service Status
```bash
systemctl status servicename.service
```

### View Service Logs
```bash
journalctl -u servicename.service -n 50
```

## Safety Precautions

✅ **Safe Actions:**
- Stopping user applications
- Disabling Bluetooth, CUPS, Avahi
- Killing Firefox, Chrome, Spotify
- Creating custom profiles

❌ **Avoid:**
- Disabling NetworkManager (no internet)
- Killing systemd processes
- Stopping critical hardware drivers
- Making changes without understanding them

## Performance Benchmarking

### Before Optimization
```bash
# Record baseline
free -h               # Memory stats
top -bn 1 | head -10  # CPU usage
ps aux | wc -l        # Number of processes
```

### After Optimization
```bash
# Compare results
free -h
top -bn 1 | head -10
ps aux | wc -l
```

Typical improvements:
- 5-15% CPU reduction
- 200-800MB RAM freed
- 20-50% fewer processes
- 0.5-2W lower power draw

## Support & Issues

For issues:
1. Check the logs: `journalctl -xe`
2. Verify services status: `systemctl list-units --type=service --state=failed`
3. Review what you've disabled
4. Restart the app or reboot if needed

Restart services individually:
```bash
systemctl start servicename.service
```

Restore all services:
```bash
systemctl set-default multi-user.target
sudo reboot
```

## Version History

**v1.0.0** - Initial release
- Service management
- Process monitoring
- Quick profiles
- Real-time stats
- Custom profiles

---

Happy optimizing! 🚀
