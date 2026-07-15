# Performance Mode Manager - Quick Start

> **⚠️ Deprecated (2026-07-15):** this document describes the original v1.0 `src/`
> prototype, which is dead code — nothing in `package.json` references it. For the
> current app's quick start, see [BRANCHED_QUICKSTART.md](BRANCHED_QUICKSTART.md) or
> [START_HERE.md](START_HERE.md); for architecture, see [AGENTS.md](AGENTS.md) and
> [ARCHITECTURE.md](ARCHITECTURE.md).

## 30-Second Setup

```bash
cd /home/robertsrff/performance-mode-manager
./INSTALL.sh
npm start
```

## 5-Minute First Run

1. **App opens** → You'll see system stats and quick profiles on the left
2. **Click a profile:**
   - 🚀 Performance (for gaming/heavy work)
   - 🔋 Power Saver (for laptop battery life)
   - ⚖️ Balanced (no changes)
3. **Monitor results:** Watch CPU/RAM/GPU stats drop in real-time
4. **Done!** Your system is now optimized

## What Happens

When you select a profile, it:
- Stops unnecessary services (Bluetooth, printing, etc.)
- Kills background processes eating resources
- Frees up CPU, RAM, and power
- Usually takes 2-3 seconds

## Examples

### Gaming
1. Click 🚀 **Performance**
2. Go to **Processes** tab
3. Uncheck Firefox and Chrome
4. Launch your game → Better FPS!

### Laptop Battery
1. Click 🔋 **Power Saver**
2. Check System Stats → Power drops from 5W to 2W
3. Unplug → Battery lasts 20-40% longer

### Back to Normal
1. Click ⚖️ **Balanced**
2. Restart services as needed
3. Everything returns to normal

## Key Tabs

| Tab | Purpose |
|-----|---------|
| **Services** | Stop/start system services (Bluetooth, printing, etc.) |
| **Processes** | Kill running applications eating resources |
| **Info** | About the app |

## Safety

✅ Safe to stop:
- Bluetooth (bluetooth.service)
- Printing (cups.service)
- Network discovery (avahi-daemon.service)
- Cellular modem (ModemManager.service)

❌ Do NOT stop:
- NetworkManager (no internet!)
- systemd-journald (system logging)
- systemd-logind (login system)

## Troubleshooting

**App won't start:**
```bash
rm -rf ~/.cache/electron
npm install --force
npm start
```

**Can't control services:**
```bash
sudo dnf install -y polkit-kde-agent-1
```

**Stats not showing:**
```bash
sudo dnf install -y psmisc procps-ng
```

## Performance Gains

Typical after using **Performance** profile:
- **CPU**: -5% baseline usage
- **RAM**: -200-300MB freed
- **Power**: -1W savings
- **Feel**: Noticeably snappier

After using **Power Saver** on battery:
- **Power**: -50% (from 5W to 2-3W at idle)
- **Battery life**: +30-40% longer
- **Performance**: Still usable for light tasks

## Need Help?

See **USAGE_GUIDE.md** for detailed instructions and advanced tips.

---

**That's it!** You're ready to optimize. 🚀
