// Tuning layer: everything that mutates system state (services, processes,
// CPU/power settings, caches) plus the pkexec auth cache. Read-only
// observation lives in ../monitoring/monitor-service.js.
import { execFile } from 'child_process';
import { promisify } from 'util';
import monitor from '../monitoring/monitor-service.js';
import { TUNABLE_SETTINGS } from './tunable-settings.js';

const execFileAsync = promisify(execFile);
const SERVICE_NAME_PATTERN = /^[a-zA-Z0-9_.@-]+$/;

// Background apps commonly safe to terminate in extreme performance mode.
const KILLABLE_PROCESS_PATTERNS = [
  'firefox', 'chrome', 'chromium', 'brave', 'spotify', 'slack', 'discord',
  'telegram', 'teams', 'zoom', 'evolution', 'thunderbird', 'rhythmbox',
  'vlc', 'libreoffice', 'dropbox', 'onedrive', 'obs', 'steam',
];

// Never terminate these — desktop session, init, or this app would break.
const PROTECTED_PROCESS_PATTERNS = [
  'systemd', 'kernel', 'kthreadd', 'plasmashell', 'kwin', 'Xorg', 'Xwayland',
  'wayland', 'pipewire', 'wireplumber', 'pulseaudio', 'NetworkManager',
  'dbus', 'sshd', 'performance-mode', 'electron', 'node', 'java',
  'qemu', 'virt', 'dockerd', 'containerd', 'sddm', 'gdm', 'login',
  'polkit', 'udisks', 'upower', 'kwallet', 'ksmserver',
];

export class TuningService {
  constructor() {
    // Authentication caching for sudo mode
    this.isRoot = process.getuid && process.getuid() === 0;
    this.authCache = new Map(); // Cache successful authentications
    this.lastAuthTime = 0;
    this.authCacheDuration = 5 * 60 * 1000; // 5 minutes
    // The key of the last profile applied via applyProfile(profile, profileKey).
    // Read by the Diagnosis layer's profile-drift rule; null until a profile
    // (other than an ad-hoc custom one) has been applied this run.
    this.currentProfileKey = null;
  }

  async stopService(name) {
    if (!SERVICE_NAME_PATTERN.test(name)) {
      return { success: false, error: `Invalid service name: ${name}` };
    }
    
    // Check if we're running as root or have cached auth
    const usePkexec = !this.isRoot && !this.checkAuthCache(name);
    
    try {
      if (usePkexec) {
        await execFileAsync('pkexec', ['systemctl', 'stop', `${name}.service`]);
        this.addToAuthCache(name); // Cache successful authentication
      } else {
        // Running as root or using cached auth - no pkexec needed
        await execFileAsync('systemctl', ['stop', `${name}.service`]);
      }
      return { success: true };
    } catch (e) {
      console.error(`Error stopping ${name}:`, e);
      return { success: false, error: e.message };
    }
  }

  async startService(name) {
    if (!SERVICE_NAME_PATTERN.test(name)) {
      return { success: false, error: `Invalid service name: ${name}` };
    }
    
    // Check if we're running as root or have cached auth
    const usePkexec = !this.isRoot && !this.checkAuthCache(name);
    
    try {
      if (usePkexec) {
        await execFileAsync('pkexec', ['systemctl', 'start', `${name}.service`]);
        this.addToAuthCache(name); // Cache successful authentication
      } else {
        // Running as root or using cached auth - no pkexec needed
        await execFileAsync('systemctl', ['start', `${name}.service`]);
      }
      return { success: true };
    } catch (e) {
      console.error(`Error starting ${name}:`, e);
      return { success: false, error: e.message };
    }
  }

  async killProcess(pid) {
    try {
      process.kill(parseInt(pid), 'SIGTERM');
      return { success: true };
    } catch (e) {
      console.error(`Error killing ${pid}:`, e);
      return { success: false, error: e.message };
    }
  }

  isProtectedProcess(name) {
    const lower = (name || '').toLowerCase();
    return PROTECTED_PROCESS_PATTERNS.some(p => lower.includes(p));
  }

  isKillableProcess(name) {
    const lower = (name || '').toLowerCase();
    if (this.isProtectedProcess(lower)) return false;
    return KILLABLE_PROCESS_PATTERNS.some(p => lower.includes(p));
  }

  async killProcessesByPattern(pattern) {
    try {
      await execFileAsync('pkill', ['-f', pattern]);
      return { success: true };
    } catch (e) {
      // pkill exits non-zero when no matching process is found
      return { success: true, skipped: true };
    }
  }

  async killHighResourceBackgroundProcesses(cpuThreshold = 3) {
    const warnings = [];
    let killed = 0;
    try {
      const processes = await monitor.getProcesses();
      const ownPid = process.pid;
      for (const proc of processes) {
        if (proc.pid === ownPid) continue;
        if (proc.cpu < cpuThreshold) continue;
        if (!this.isKillableProcess(proc.name)) continue;
        const result = await this.killProcess(proc.pid);
        if (result.success) killed++;
        else warnings.push(`PID ${proc.pid}: ${result.error}`);
      }
      return { success: warnings.length === 0, killed, warnings };
    } catch (e) {
      return { success: false, error: e.message, killed, warnings };
    }
  }

  async runPrivilegedShell(command) {
    if (this.isRoot) {
      await execFileAsync('sh', ['-c', command]);
    } else {
      await execFileAsync('pkexec', ['sh', '-c', command]);
    }
  }

  async clearSystemCaches() {
    try {
      await this.runPrivilegedShell('sync; echo 3 > /proc/sys/vm/drop_caches');
      return { success: true };
    } catch (e) {
      return { success: false, error: e.message };
    }
  }

  async clearUserCaches() {
    const warnings = [];
    const home = process.env.HOME || process.env.USERPROFILE;
    if (!home) return { success: false, error: 'HOME not set' };

    const cacheTargets = [
      `${home}/.cache/thumbnails`,
      `${home}/.cache/mozilla/firefox/*/cache2`,
      `${home}/.cache/google-chrome`,
      `${home}/.cache/chromium`,
      `${home}/.cache/spotify`,
      `${home}/.cache/fontconfig`,
    ];

    for (const target of cacheTargets) {
      try {
        await execFileAsync('sh', ['-c', `rm -rf ${target} 2>/dev/null || true`]);
      } catch (e) {
        warnings.push(`Cache ${target}: ${e.message}`);
      }
    }
    return { success: warnings.length === 0, warnings };
  }

  async setVmDirtyRatios(dirtyRatio, backgroundRatio) {
    try {
      await this.runPrivilegedShell(
        `sysctl -w vm.dirty_ratio=${dirtyRatio} vm.dirty_background_ratio=${backgroundRatio}`
      );
      return { success: true };
    } catch (e) {
      return { success: false, error: e.message };
    }
  }

  async setCpuFreqMax(mode) {
    if (mode !== 'max') return { success: true, skipped: true };
    try {
      const { stdout: cpus } = await execFileAsync('nproc', []);
      const count = parseInt(cpus.trim(), 10);
      const cmds = [];
      for (let i = 0; i < count; i++) {
        cmds.push(
          `if [ -f /sys/devices/system/cpu/cpu${i}/cpufreq/scaling_max_freq ]; then ` +
          `cat /sys/devices/system/cpu/cpu${i}/cpufreq/cpuinfo_max_freq > ` +
          `/sys/devices/system/cpu/cpu${i}/cpufreq/scaling_max_freq; fi`
        );
      }
      await this.runPrivilegedShell(cmds.join('; '));
      return { success: true };
    } catch (e) {
      return { success: false, error: e.message };
    }
  }

  async disableCStates() {
    try {
      await this.runPrivilegedShell(
        'for d in /sys/devices/system/cpu/cpu*/cpuidle/state*/disable; do ' +
        '[ -f "$d" ] && echo 1 > "$d" 2>/dev/null || true; done'
      );
      return { success: true };
    } catch (e) {
      return { success: false, error: e.message };
    }
  }

  async disableEnergyPerformancePreference() {
    try {
      await this.runPrivilegedShell(
        'for f in /sys/devices/system/cpu/cpu*/cpufreq/energy_performance_preference; do ' +
        '[ -f "$f" ] && echo performance > "$f" 2>/dev/null || true; done'
      );
      return { success: true };
    } catch (e) {
      return { success: false, error: e.message };
    }
  }

  async disableNicPowerSave() {
    try {
      await this.runPrivilegedShell(
        'for iface in /sys/class/net/*; do ' +
        'name=$(basename "$iface"); ' +
        '[ "$name" = "lo" ] && continue; ' +
        'command -v ethtool >/dev/null 2>&1 && ethtool -s "$name" wol g 2>/dev/null || true; ' +
        'done; ' +
        'for wdev in /sys/class/net/wlan* /sys/class/net/wlp*; do ' +
        '[ -e "$wdev" ] || continue; ' +
        'name=$(basename "$wdev"); ' +
        'command -v iw >/dev/null 2>&1 && iw dev "$name" set power_save off 2>/dev/null || true; ' +
        'done'
      );
      return { success: true };
    } catch (e) {
      return { success: false, error: e.message };
    }
  }

  async setIoSchedulerPerformance() {
    try {
      await this.runPrivilegedShell(
        'for dev in /sys/block/*/queue/scheduler; do ' +
        '[ -f "$dev" ] || continue; ' +
        'if grep -q "\\[none\\]" "$dev" 2>/dev/null; then echo none > "$dev" 2>/dev/null || true; ' +
        'elif grep -q "\\[mq-deadline\\]" "$dev" 2>/dev/null; then echo mq-deadline > "$dev" 2>/dev/null || true; ' +
        'elif grep -q "\\[bfq\\]" "$dev" 2>/dev/null; then echo bfq > "$dev" 2>/dev/null || true; fi; ' +
        'done'
      );
      return { success: true };
    } catch (e) {
      return { success: false, error: e.message };
    }
  }

  async setTurboBoost(enabled) {
    try {
      const intelPath = '/sys/devices/system/cpu/intel_pstate/no_turbo';
      const amdPath = '/sys/devices/system/cpu/cpufreq/boost';
      const value = enabled ? '1' : '0';
      const intelValue = enabled ? '0' : '1'; // intel_pstate uses inverted no_turbo flag
      
      // Check if we're running as root
      const usePkexec = !this.isRoot;
      
      if (usePkexec) {
        await execFileAsync('pkexec', [
          'sh', '-c',
          `if [ -f ${intelPath} ]; then echo ${intelValue} > ${intelPath}; elif [ -f ${amdPath} ]; then echo ${value} > ${amdPath}; fi`
        ]);
      } else {
        // Running as root - no pkexec needed
        await execFileAsync('sh', [
          '-c',
          `if [ -f ${intelPath} ]; then echo ${intelValue} > ${intelPath}; elif [ -f ${amdPath} ]; then echo ${value} > ${amdPath}; fi`
        ]);
      }
      return { success: true };
    } catch (e) {
      return { success: false, error: e.message };
    }
  }

  async setCPUGovernor(governor) {
    try {
      const { stdout: cpus } = await execFileAsync('nproc', []);
      const count = parseInt(cpus.trim());
      
      // Check if we're running as root
      const usePkexec = !this.isRoot;
      
      for (let i = 0; i < count; i++) {
        if (usePkexec) {
          await execFileAsync('pkexec', [
            'sh', '-c',
            `echo ${governor} > /sys/devices/system/cpu/cpu${i}/cpufreq/scaling_governor`
          ]);
        } else {
          // Running as root - no pkexec needed
          await execFileAsync('sh', [
            '-c',
            `echo ${governor} > /sys/devices/system/cpu/cpu${i}/cpufreq/scaling_governor`
          ]);
        }
      }
      return { success: true };
    } catch (e) {
      return { success: false, error: e.message };
    }
  }

  async setSwappiness(value) {
    try {
      // Check if we're running as root
      const usePkexec = !this.isRoot;
      
      if (usePkexec) {
        await execFileAsync('pkexec', ['sysctl', `vm.swappiness=${value}`]);
      } else {
        // Running as root - no pkexec needed
        await execFileAsync('sysctl', [`vm.swappiness=${value}`]);
      }
      return { success: true };
    } catch (e) {
      return { success: false, error: e.message };
    }
  }

  getCurrentProfileKey() {
    return this.currentProfileKey;
  }

  // Replaces the old hand-written if-chain: iterate the settings the profile
  // actually declares, look each one up in the TUNABLE_SETTINGS registry, and
  // apply it. A setting key with no registry entry (e.g. the unused
  // screenBrightness/keyboardBrightness/vmDirtyBackgroundRatio companion
  // values) is silently skipped — the same as today, where they were never
  // wired to a branch either. Iteration follows the order settings are
  // defined in core-profiles.js rather than the old hardcoded call order;
  // that's safe because none of these actions read another's result.
  async applyProfile(profile, profileKey = null) {
    const warnings = [];
    try {
      for (const service of profile.services || []) {
        const result = await this.stopService(service);
        if (!result.success) warnings.push(`${service}: ${result.error}`);
      }
      for (const processName of profile.processes || []) {
        await this.killProcessesByPattern(processName);
      }
      for (const [key, value] of Object.entries(profile.settings || {})) {
        const entry = TUNABLE_SETTINGS.find(e => e.id === key);
        if (!entry) continue;
        if (entry.validate && !entry.validate(value)) {
          warnings.push(`${key}: invalid value ${JSON.stringify(value)}`);
          continue;
        }
        const result = await entry.apply(this, value, profile.settings);
        if (result && result.success === false) warnings.push(`${key}: ${result.error}`);
      }
      if (profileKey) this.currentProfileKey = profileKey;
      return { success: warnings.length === 0, warnings };
    } catch (e) {
      console.error('Error applying profile:', e);
      return { success: false, error: e.message, warnings };
    }
  }

  // Authentication cache management
  checkAuthCache(serviceName) {
    if (this.isRoot) return true; // No auth needed if running as root

    const now = Date.now();
    if (now - this.lastAuthTime > this.authCacheDuration) {
      this.authCache.clear();
    }
    this.lastAuthTime = now;

    return this.authCache.has(serviceName);
  }

  addToAuthCache(serviceName) {
    this.authCache.set(serviceName, true);
    this.lastAuthTime = Date.now();
  }

  clearAuthCache() {
    this.authCache.clear();
    this.lastAuthTime = 0;
  }
}

export default new TuningService();
