// Tuning layer: every host mutation is validated here, even when the caller is
// a trusted bundled UI. Renderer IPC and a root-launched TUI are security
// boundaries, so neither may pass arbitrary shell fragments, service names, or
// process patterns into system tools.
import { execFileAsync } from '../exec.js';
import fs from 'fs/promises';
import { readFileSync } from 'fs';
import os from 'os';
import path from 'path';
import defaultMonitor from '../monitoring/monitor-service.js';
import { PROFILES, SAFE_SERVICES } from './core-profiles.js';
import { TUNABLE_SETTINGS } from './tunable-settings.js';
import {
  canonicalProcessName,
  isKillableProcessName,
  isProtectedProcessName,
  normalizeKillableProcessName,
} from './process-policy.js';
import { readJsonFileSync } from '../safe-json.js';
import { assertSafeSystemPath, isSafeIntegerInRange, sanitizeErrorMessage } from '../safe-path.js';
import { invalidateCaches } from '../perf/events.js';
import { debug as logDebug, warn as logWarn } from '../log.js';
import {
  recommendGovernor,
  recommendEpp,
  detectFrequencyThrottle,
  buildThermalHeadroom,
} from '../monitoring/cpu-thermal-intelligence.js';

const ALLOWED_SERVICE_NAMES = new Set(Object.keys(SAFE_SERVICES));
const ALLOWED_PROFILE_KEYS = new Set(Object.keys(PROFILES));
const TUNABLE_SETTINGS_BY_ID = new Map(TUNABLE_SETTINGS.map(setting => [setting.id, setting]));
const COMPANION_SETTING_KEYS = new Set(['vmDirtyBackgroundRatio']);
const PROFILE_STATE_DIR = path.join(os.homedir(), '.config', 'performance-mode-manager');
const PROFILE_STATE_FILE = path.join(PROFILE_STATE_DIR, 'active-profile.json');
const PRIVILEGED_RATE_LIMIT = 80;
const PRIVILEGED_RATE_WINDOW_MS = 10_000;
// Absolute allow-list of binaries that may run via pkexec/root. Prevents a
// future caller from turning runPrivilegedFile into an arbitrary RCE primitive.
const ALLOWED_PRIVILEGED_COMMANDS = new Set([
  'systemctl', 'sysctl', 'sh', 'iw', 'ethtool'
]);
const MASKABLE_BOOT_SERVICES = new Set([
  'NetworkManager-wait-online',
  'dnf-makecache',
]);
const ENABLE_TIMER_UNITS = new Set(['fstrim']);
const IO_SCHEDULERS = new Set(['none', 'mq-deadline', 'kyber', 'bfq', 'deadline', 'cfq']);
const EPP_VALUES = new Set(['power', 'balance_power', 'balance_performance', 'performance', 'default']);
const NETWORK_SYSCTL_KEYS = new Set([
  'net.core.rmem_max',
  'net.core.wmem_max',
  'net.ipv4.tcp_rmem',
  'net.ipv4.tcp_wmem',
  'net.ipv4.tcp_congestion_control',
  'net.core.somaxconn',
  'net.ipv4.tcp_fastopen',
]);
const WRITE_SCRIPT = 'printf "%s\\n" "$1" > "$2"';

function validInteger(value, min, max) {
  // Number.isInteger already rejects NaN/Infinity; isSafeInteger also bounds
  // values outside the 53-bit integer range that sysctl/sysfs would mangle.
  return isSafeIntegerInRange(value, min, max);
}

function errorMessage(error) {
  return sanitizeErrorMessage(error);
}

async function existingChildren(base, pattern) {
  try {
    return (await fs.readdir(base)).filter(name => pattern.test(name));
  } catch (error) {
    if (error?.code !== 'ENOENT') {
      logDebug(`Could not read ${base}:`, error?.message || error);
    }
    return [];
  }
}

export class TuningService {
  constructor({
    persistState = true,
    stateFile = PROFILE_STATE_FILE,
    monitor = defaultMonitor
  } = {}) {
    this.isRoot = !!(process.getuid && process.getuid() === 0);
    this.ownerUid = this.resolveOwnerUid();
    this.persistState = persistState;
    this.stateFile = stateFile;
    this.monitor = monitor;
    this.currentProfileKey = null;
    // name -> whether the service was active before this app first managed it.
    this.profileManagedServices = new Map();
    this.privilegedOpTimestamps = [];
    this.loadProfileState();
  }

  assertPrivilegedRateLimit() {
    const now = Date.now();
    this.privilegedOpTimestamps = this.privilegedOpTimestamps
      .filter(stamp => now - stamp < PRIVILEGED_RATE_WINDOW_MS);
    if (this.privilegedOpTimestamps.length >= PRIVILEGED_RATE_LIMIT) {
      const error = new Error('Too many privileged operations; slow down and retry');
      error.code = 'ERATELIMIT';
      throw error;
    }
    this.privilegedOpTimestamps.push(now);
  }

  resolveOwnerUid() {
    const delegatedUid = process.env.SUDO_UID ?? process.env.PKEXEC_UID;
    if (delegatedUid !== undefined && /^\d+$/.test(delegatedUid)) {
      const uid = Number(delegatedUid);
      return Number.isSafeInteger(uid) && uid >= 0 ? uid : null;
    }
    return process.getuid?.() ?? null;
  }

  loadProfileState() {
    if (!this.persistState) return;
    const state = readJsonFileSync(readFileSync, this.stateFile, null, {
      label: 'active-profile.json'
    });
    if (!state || typeof state !== 'object') {
      logDebug('Profile state unavailable; starting without an active profile.');
      return;
    }
    if (ALLOWED_PROFILE_KEYS.has(state.profileKey)) this.currentProfileKey = state.profileKey;
    if (Array.isArray(state.managedServices)) {
      for (const item of state.managedServices) {
        if (Array.isArray(item) && ALLOWED_SERVICE_NAMES.has(item[0]) && typeof item[1] === 'boolean') {
          this.profileManagedServices.set(item[0], item[1]);
        }
      }
    }
  }

  async saveProfileState() {
    if (!this.persistState) return;
    await fs.mkdir(path.dirname(this.stateFile), { recursive: true });
    let payload;
    try {
      payload = `${JSON.stringify({
        profileKey: this.currentProfileKey,
        managedServices: [...this.profileManagedServices.entries()],
      }, null, 2)}\n`;
    } catch (error) {
      logWarn('Could not serialize profile state:', error?.message || error);
      return;
    }
    const tempFile = `${this.stateFile}.${process.pid}.tmp`;
    try {
      await fs.writeFile(tempFile, payload);
      await fs.rename(tempFile, this.stateFile);
    } catch (error) {
      try { await fs.unlink(tempFile); } catch { /* ignore */ }
      throw error;
    }
  }

  async runPrivilegedFile(command, args = [], options = {}) {
    this.assertPrivilegedRateLimit();
    if (typeof command !== 'string' || !ALLOWED_PRIVILEGED_COMMANDS.has(command)) {
      throw new Error(`Refusing untrusted command: ${command}`);
    }
    // Runtime permission cue: non-root callers rely on pkexec; refuse if we
    // cannot identify the invoking user (ambiguous privilege boundary).
    if (!this.isRoot && this.ownerUid === null) {
      throw new Error('Refusing privileged action without a known owner UID');
    }
    if (!Array.isArray(args) || args.some(arg => typeof arg !== 'string' && typeof arg !== 'number')) {
      throw new Error('Privileged command arguments must be strings or numbers');
    }
    const normalized = args.map(String);
    if (normalized.some(arg => arg.includes('\0') || arg.length > 512)) {
      throw new Error('Privileged command arguments are invalid');
    }
    // sh is only permitted for the fixed write script — never arbitrary -c bodies.
    if (command === 'sh') {
      if (normalized[0] !== '-c' || normalized[1] !== WRITE_SCRIPT) {
        throw new Error('Refusing non-allowlisted shell script');
      }
    }
    // systemctl unit names must stay within the service allow-list pattern.
    if (command === 'systemctl') {
      const unit = normalized.find(arg => arg.endsWith('.service'));
      if (unit) {
        const bare = unit.slice(0, -'.service'.length);
        if (!ALLOWED_SERVICE_NAMES.has(bare)) {
          throw new Error(`Refusing systemctl on non-allowlisted unit: ${unit}`);
        }
      }
    }
    // No default timeout on privileged paths: pkexec blocks on the polkit
    // password dialog, and even the root path may run a slow `systemctl start`.
    // Callers can still pass an explicit timeout via options.
    const execOptions = { timeout: 0, ...options };
    if (this.isRoot) return execFileAsync(command, normalized, execOptions);
    // Absolute path to pkexec when available reduces PATH hijack risk slightly;
    // fall back to PATH lookup when /usr/bin/pkexec is missing (unusual).
    const pkexec = '/usr/bin/pkexec';
    try {
      return await execFileAsync(pkexec, [command, ...normalized], execOptions);
    } catch (error) {
      if (error?.code === 'ENOENT') {
        return execFileAsync('pkexec', [command, ...normalized], execOptions);
      }
      throw error;
    }
  }

  async writePrivilegedFile(filePath, value) {
    // Value is passed as $1 and path as $2 — never interpolated into the script.
    // Still refuse paths outside sysfs/proc write allow-lists.
    const safePath = assertSafeSystemPath(filePath, { forWrite: true });
    if (value == null || (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean')) {
      throw new Error('Privileged write value must be a primitive');
    }
    const text = String(value);
    if (text.length === 0 || text.length > 256 || /[\0\n\r]/.test(text)) {
      throw new Error('Privileged write value is empty, too long, or contains newlines');
    }
    return this.runPrivilegedFile('sh', [
      '-c', WRITE_SCRIPT, 'performance-mode-manager-write', text, safePath,
    ]);
  }

  validateServiceName(name) {
    return typeof name === 'string' && ALLOWED_SERVICE_NAMES.has(name);
  }

  async stopService(name) {
    if (!this.validateServiceName(name)) {
      return { success: false, error: `Service is not allowed: ${name}` };
    }
    try {
      await this.runPrivilegedFile('systemctl', ['stop', `${name}.service`]);
      invalidateCaches('services', { name, action: 'stop' });
      return { success: true };
    } catch (error) {
      return { success: false, error: errorMessage(error) };
    }
  }

  async startService(name) {
    if (!this.validateServiceName(name)) {
      return { success: false, error: `Service is not allowed: ${name}` };
    }
    try {
      await this.runPrivilegedFile('systemctl', ['start', `${name}.service`]);
      invalidateCaches('services', { name, action: 'start' });
      return { success: true };
    } catch (error) {
      return { success: false, error: errorMessage(error) };
    }
  }

  async isServiceActive(name) {
    if (!this.validateServiceName(name)) return null;
    try {
      await execFileAsync('systemctl', ['is-active', '--quiet', `${name}.service`]);
      return true;
    } catch (error) {
      // systemctl uses exit 3 for a known inactive unit. Other failures (for
      // example no system bus) must not be mistaken for a safe inactive state.
      if (error?.code === 3) return false;
      return null;
    }
  }

  async readProcessIdentity(pid) {
    const pidNumber = Number(pid);
    if (!Number.isInteger(pidNumber) || pidNumber <= 0) return null;
    try {
      const results = await Promise.allSettled([
        fs.readFile(`/proc/${pidNumber}/status`, 'utf8'),
        fs.readFile(`/proc/${pidNumber}/cmdline`, 'utf8'),
        fs.readFile(`/proc/${pidNumber}/comm`, 'utf8'),
      ]);
      // status is required; cmdline/comm may be empty for short-lived processes.
      if (results[0].status !== 'fulfilled' || typeof results[0].value !== 'string') {
        return null;
      }
      const status = results[0].value;
      const cmdline = results[1].status === 'fulfilled' ? results[1].value : '';
      const comm = results[2].status === 'fulfilled' ? results[2].value : '';
      const uidMatch = /^Uid:\s+(\d+)/m.exec(status);
      const argv = String(cmdline).split('\0').filter(part => part.length > 0);
      const command = argv.join(' ').trim() || String(comm).trim();
      if (!command) return null;
      return { uid: uidMatch ? Number(uidMatch[1]) : null, command };
    } catch {
      return null;
    }
  }

  async killProcess(pid) {
    const pidNumber = Number(pid);
    if (!Number.isInteger(pidNumber) || pidNumber <= 1 || pidNumber === process.pid) {
      return { success: false, error: 'Invalid or protected PID' };
    }

    const identity = await this.readProcessIdentity(pidNumber);
    if (!identity) return { success: false, error: 'Process not found' };
    if (this.ownerUid === null || identity.uid !== this.ownerUid) {
      return { success: false, error: 'Refusing to terminate a process owned by another user' };
    }
    if (isProtectedProcessName(identity.command) || !isKillableProcessName(identity.command)) {
      return { success: false, error: 'Process is not in the allowed desktop-application list' };
    }

    try {
      process.kill(pidNumber, 'SIGTERM');
      // Drop process samples so the next UI poll doesn't show a zombie row.
      invalidateCaches('processes', { pid: pidNumber });
      return { success: true };
    } catch (error) {
      return { success: false, error: errorMessage(error) };
    }
  }

  isProtectedProcess(name) {
    return isProtectedProcessName(name);
  }

  isKillableProcess(name) {
    return isKillableProcessName(name);
  }

  async killProcessesByPattern(pattern) {
    const canonical = normalizeKillableProcessName(pattern);
    if (!canonical) return { success: false, error: `Process target is not allowed: ${pattern}` };

    try {
      const candidates = (await this.monitor.sampleProcesses())
        .filter(proc => canonicalProcessName(proc.name) === canonical);
      if (candidates.length === 0) return { success: true, skipped: true, killed: 0 };

      const warnings = [];
      let killed = 0;
      for (const proc of candidates) {
        const result = await this.killProcess(proc.pid);
        if (result.success) killed++;
        else warnings.push(`PID ${proc.pid}: ${result.error}`);
      }
      return { success: warnings.length === 0, killed, warnings, error: warnings.join('; ') };
    } catch (error) {
      return { success: false, error: errorMessage(error), killed: 0 };
    }
  }

  async killHighResourceBackgroundProcesses(cpuThreshold = 3) {
    const warnings = [];
    let killed = 0;
    try {
      const processes = await this.monitor.getProcesses();
      for (const proc of processes) {
        if (proc.cpu < cpuThreshold || !this.isKillableProcess(proc.name)) continue;
        const result = await this.killProcess(proc.pid);
        if (result.success) killed++;
        else warnings.push(`PID ${proc.pid}: ${result.error}`);
      }
      return { success: warnings.length === 0, killed, warnings, error: warnings.join('; ') };
    } catch (error) {
      return { success: false, error: errorMessage(error), killed, warnings };
    }
  }

  async clearSystemCaches() {
    try {
      await execFileAsync('sync', []);
      await this.writePrivilegedFile('/proc/sys/vm/drop_caches', 3);
      return { success: true };
    } catch (error) {
      return { success: false, error: errorMessage(error) };
    }
  }

  async clearUserCaches() {
    const home = os.homedir();
    const targets = [
      path.join(home, '.cache', 'thumbnails'),
      path.join(home, '.cache', 'google-chrome'),
      path.join(home, '.cache', 'chromium'),
      path.join(home, '.cache', 'spotify'),
      path.join(home, '.cache', 'fontconfig'),
    ];
    const firefoxRoot = path.join(home, '.cache', 'mozilla', 'firefox');
    for (const profile of await existingChildren(firefoxRoot, /.+/)) {
      targets.push(path.join(firefoxRoot, profile, 'cache2'));
    }

    const warnings = [];
    for (const target of targets) {
      try {
        // path.join() plus this containment check prevents a malformed profile
        // entry from turning cache cleanup into deletion outside the home dir.
        const resolved = path.resolve(target);
        if (!resolved.startsWith(`${path.resolve(home)}${path.sep}`)) {
          warnings.push(`Unsafe cache path skipped: ${target}`);
          continue;
        }
        await fs.rm(resolved, { recursive: true, force: true });
      } catch (error) {
        warnings.push(`${target}: ${errorMessage(error)}`);
      }
    }
    return { success: warnings.length === 0, warnings, error: warnings.join('; ') };
  }

  async setVmDirtyRatios(dirtyRatio, backgroundRatio) {
    if (!validInteger(dirtyRatio, 1, 100)
      || !validInteger(backgroundRatio, 0, dirtyRatio)) {
      return { success: false, error: 'Invalid VM dirty ratios' };
    }
    try {
      await this.runPrivilegedFile('sysctl', [
        '-w', `vm.dirty_ratio=${dirtyRatio}`,
        `vm.dirty_background_ratio=${backgroundRatio}`,
      ]);
      return { success: true };
    } catch (error) {
      return { success: false, error: errorMessage(error) };
    }
  }

  async cpuFrequencyTargets() {
    const cpus = await existingChildren('/sys/devices/system/cpu', /^cpu\d+$/);
    const targets = [];
    for (const cpu of cpus) {
      const base = `/sys/devices/system/cpu/${cpu}/cpufreq`;
      try {
        await fs.access(`${base}/scaling_max_freq`);
        targets.push(base);
      } catch {
        // CPU has no cpufreq interface.
      }
    }
    return targets;
  }

  async setCpuFreqMax(mode) {
    if (mode !== 'max'
      && !(typeof mode === 'string' && /^(?:[2-9]\d\d|[1-9]\d{3,4})MHz$/.test(mode))) {
      return { success: false, error: `Invalid maximum CPU frequency: ${mode}` };
    }
    const targets = await this.cpuFrequencyTargets();
    if (targets.length === 0) return { success: false, error: 'CPU frequency controls are unavailable' };

    const requestedKhz = mode === 'max' ? null : Number.parseInt(mode, 10) * 1000;
    const warnings = [];
    for (const base of targets) {
      try {
        const hardwareMax = Number.parseInt(await fs.readFile(`${base}/cpuinfo_max_freq`, 'utf8'), 10);
        const value = requestedKhz === null ? hardwareMax : Math.min(requestedKhz, hardwareMax);
        if (!Number.isFinite(value) || value <= 0) throw new Error('invalid hardware maximum');
        await this.writePrivilegedFile(`${base}/scaling_max_freq`, value);
      } catch (error) {
        warnings.push(`${path.basename(path.dirname(base))}: ${errorMessage(error)}`);
      }
    }
    return { success: warnings.length === 0, warnings, error: warnings.join('; ') };
  }

  async writeDiscoveredTargets(targets, value, unavailableMessage) {
    if (targets.length === 0) return { success: false, error: unavailableMessage };
    const warnings = [];
    for (const target of targets) {
      try {
        await this.writePrivilegedFile(target, value);
      } catch (error) {
        warnings.push(`${target}: ${errorMessage(error)}`);
      }
    }
    return { success: warnings.length === 0, warnings, error: warnings.join('; ') };
  }

  async disableCStates() {
    const targets = [];
    const cpus = await existingChildren('/sys/devices/system/cpu', /^cpu\d+$/);
    for (const cpu of cpus) {
      const idleBase = `/sys/devices/system/cpu/${cpu}/cpuidle`;
      for (const state of await existingChildren(idleBase, /^state\d+$/)) {
        const target = `${idleBase}/${state}/disable`;
        try {
          await fs.access(target);
          targets.push(target);
        } catch {
          // Not writable/exposed on this CPU.
        }
      }
    }
    return this.writeDiscoveredTargets(targets, 1, 'CPU C-state controls are unavailable');
  }

  async disableEnergyPerformancePreference() {
    const targets = (await this.cpuFrequencyTargets())
      .map(base => `${base}/energy_performance_preference`);
    const existing = [];
    for (const target of targets) {
      try {
        await fs.access(target);
        existing.push(target);
      } catch {
        // EPP unsupported by this driver.
      }
    }
    return this.writeDiscoveredTargets(existing, 'performance', 'CPU energy preference controls are unavailable');
  }

  async commandAvailable(command) {
    try {
      await execFileAsync('which', [command]);
      return true;
    } catch {
      return false;
    }
  }

  async disableNicPowerSave() {
    const interfaces = (await existingChildren('/sys/class/net', /.+/)).filter(name => name !== 'lo');
    if (interfaces.length === 0) return { success: false, error: 'No network interfaces found' };

    const hasIw = await this.commandAvailable('iw');
    const hasEthtool = await this.commandAvailable('ethtool');
    const warnings = [];
    let changed = 0;
    for (const name of interfaces) {
      if (/^wl/.test(name) && hasIw) {
        try {
          await this.runPrivilegedFile('iw', ['dev', name, 'set', 'power_save', 'off']);
          changed++;
        } catch (error) {
          warnings.push(`${name}: ${errorMessage(error)}`);
        }
      } else if (hasEthtool) {
        try {
          await this.runPrivilegedFile('ethtool', ['--set-eee', name, 'eee', 'off']);
          changed++;
        } catch (error) {
          warnings.push(`${name}: ${errorMessage(error)}`);
        }
      }
    }
    if (changed === 0) {
      return { success: false, error: warnings.join('; ') || 'Neither iw nor ethtool can tune these interfaces' };
    }
    return { success: warnings.length === 0, warnings, error: warnings.join('; ') };
  }

  async setIoSchedulerPerformance() {
    const devices = (await existingChildren('/sys/block', /.+/))
      .filter(name => !/^(loop|ram|zram)/.test(name));
    const targets = [];
    for (const device of devices) {
      const schedulerPath = `/sys/block/${device}/queue/scheduler`;
      try {
        const available = (await fs.readFile(schedulerPath, 'utf8'))
          .replaceAll('[', '').replaceAll(']', '').trim().split(/\s+/);
        const selected = ['none', 'mq-deadline', 'bfq'].find(value => available.includes(value));
        if (selected) targets.push([schedulerPath, selected]);
      } catch {
        // Device has no configurable scheduler.
      }
    }
    if (targets.length === 0) return { success: false, error: 'No configurable I/O schedulers found' };
    const warnings = [];
    for (const [target, value] of targets) {
      try {
        await this.writePrivilegedFile(target, value);
      } catch (error) {
        warnings.push(`${target}: ${errorMessage(error)}`);
      }
    }
    return { success: warnings.length === 0, warnings, error: warnings.join('; ') };
  }

  async setTurboBoost(enabled) {
    if (typeof enabled !== 'boolean') return { success: false, error: 'Turbo value must be boolean' };
    const candidates = [
      ['/sys/devices/system/cpu/intel_pstate/no_turbo', enabled ? 0 : 1],
      ['/sys/devices/system/cpu/cpufreq/boost', enabled ? 1 : 0],
    ];
    for (const [target, value] of candidates) {
      try {
        await fs.access(target);
        await this.writePrivilegedFile(target, value);
        return { success: true };
      } catch (error) {
        if (error?.code !== 'ENOENT') return { success: false, error: errorMessage(error) };
      }
    }
    return { success: false, error: 'Turbo Boost controls are unavailable' };
  }

  async setCPUGovernor(governor) {
    if (typeof governor !== 'string' || !/^[a-z0-9_-]{1,32}$/i.test(governor)) {
      return { success: false, error: 'Invalid CPU governor' };
    }
    const bases = await this.cpuFrequencyTargets();
    const targets = [];
    for (const base of bases) {
      const target = `${base}/scaling_governor`;
      try {
        const available = (await fs.readFile(`${base}/scaling_available_governors`, 'utf8'))
          .trim().split(/\s+/);
        if (!available.includes(governor)) {
          return { success: false, error: `Governor ${governor} is not available` };
        }
        targets.push(target);
      } catch {
        try {
          await fs.access(target);
          targets.push(target);
        } catch {
          // No governor control on this CPU.
        }
      }
    }
    return this.writeDiscoveredTargets(targets, governor, 'CPU governor controls are unavailable');
  }

  async setSwappiness(value) {
    if (!validInteger(value, 0, 200)) return { success: false, error: 'Swappiness must be 0-200' };
    try {
      await this.runPrivilegedFile('sysctl', ['-w', `vm.swappiness=${value}`]);
      return { success: true };
    } catch (error) {
      return { success: false, error: errorMessage(error) };
    }
  }

  async setPageCluster(value) {
    if (!validInteger(value, 0, 3)) return { success: false, error: 'page-cluster must be 0-3' };
    try {
      await this.runPrivilegedFile('sysctl', ['-w', `vm.page-cluster=${value}`]);
      return { success: true };
    } catch (error) {
      return { success: false, error: errorMessage(error) };
    }
  }

  async applyZramVmTuning() {
    const results = await Promise.all([
      this.setSwappiness(180),
      this.setPageCluster(0),
    ]);
    const failed = results.filter(result => !result?.success);
    if (failed.length) {
      return { success: false, error: failed.map(result => result.error).filter(Boolean).join('; ') };
    }
    return { success: true };
  }

  async disableZswap() {
    try {
      await this.writePrivilegedFile('/sys/module/zswap/parameters/enabled', 'N');
      return { success: true };
    } catch (error) {
      return { success: false, error: errorMessage(error) };
    }
  }

  async setEnergyPerformancePreference(value) {
    if (typeof value !== 'string' || !EPP_VALUES.has(value)) {
      return { success: false, error: 'Invalid energy performance preference' };
    }
    const targets = (await this.cpuFrequencyTargets())
      .map(base => `${base}/energy_performance_preference`);
    const existing = [];
    for (const target of targets) {
      try {
        const available = (await fs.readFile(`${path.dirname(target)}/energy_performance_preference_available`, 'utf8'))
          .trim().split(/\s+/);
        if (!available.includes(value)) {
          return { success: false, error: `EPP ${value} is unavailable on this CPU` };
        }
        await fs.access(target);
        existing.push(target);
      } catch {
        // EPP unsupported on this CPU.
      }
    }
    return this.writeDiscoveredTargets(existing, value, 'CPU energy preference controls are unavailable');
  }

  async setCpuFreqMin(mhz) {
    if (!(typeof mhz === 'string' && /^(?:[2-9]\d\d|[1-9]\d{3,4})MHz$/.test(mhz))) {
      return { success: false, error: `Invalid minimum CPU frequency: ${mhz}` };
    }
    const requestedKhz = Number.parseInt(mhz, 10) * 1000;
    const targets = await this.cpuFrequencyTargets();
    if (targets.length === 0) return { success: false, error: 'CPU frequency controls are unavailable' };
    const warnings = [];
    for (const base of targets) {
      try {
        const hardwareMin = Number.parseInt(await fs.readFile(`${base}/cpuinfo_min_freq`, 'utf8'), 10);
        const hardwareMax = Number.parseInt(await fs.readFile(`${base}/cpuinfo_max_freq`, 'utf8'), 10);
        const value = Math.max(hardwareMin, Math.min(requestedKhz, hardwareMax));
        await this.writePrivilegedFile(`${base}/scaling_min_freq`, value);
      } catch (error) {
        warnings.push(`${path.basename(path.dirname(base))}: ${errorMessage(error)}`);
      }
    }
    return { success: warnings.length === 0, warnings, error: warnings.join('; ') };
  }

  async applyContextGovernor() {
    const [stats, cpu, battery] = await Promise.all([
      this.monitor.getSystemStats(),
      this.monitor.readCpuDetails(),
      this.monitor.readBattery(),
    ]);
    const onAc = !battery || battery.status !== 'Discharging';
    const profileKey = this.getCurrentProfileKey() || 'balanced';
    const tempC = Number(stats?.temp) || null;
    const throttle = detectFrequencyThrottle({
      curFreqKhz: (cpu?.curFreqMhz ?? 0) * 1000,
      maxFreqKhz: (cpu?.maxFreqMhz ?? 0) * 1000,
      cpuPercent: Number(stats?.cpu) || 0,
      tempC,
    });
    const headroom = buildThermalHeadroom({ tempC, tripC: 95 });
    const rec = recommendGovernor({
      onAc,
      profileKey,
      tempC,
      headroomC: headroom.headroomC,
      throttling: throttle.throttling,
    });
    const eppRec = recommendEpp({ onAc, profileKey, throttling: throttle.throttling });
    const results = [await this.setCPUGovernor(rec.governor)];
    if (rec.freqCapMhz) {
      results.push(await this.setCpuFreqMax(`${rec.freqCapMhz}MHz`));
    }
    if (eppRec?.value && cpu?.eppAvailable?.includes?.(eppRec.value)) {
      results.push(await this.setEnergyPerformancePreference(eppRec.value));
    }
    if (eppRec?.minFreqBoost) {
      results.push(await this.setCpuFreqMin('1800MHz'));
    }
    const failed = results.filter(result => !result?.success);
    if (failed.length) {
      return {
        success: false,
        error: failed.map(result => result.error).filter(Boolean).join('; '),
        recommendation: rec,
      };
    }
    return { success: true, recommendation: rec, epp: eppRec };
  }

  async applyNetworkSysctl(entries) {
    if (!Array.isArray(entries) || entries.length === 0) {
      return { success: false, error: 'No sysctl entries to apply' };
    }
    const warnings = [];
    for (const entry of entries) {
      const key = entry?.key;
      const value = entry?.value;
      if (typeof key !== 'string' || !NETWORK_SYSCTL_KEYS.has(key)) {
        warnings.push(`Rejected sysctl key: ${String(key).slice(0, 64)}`);
        continue;
      }
      const text = String(value ?? '');
      if (text.length === 0 || text.length > 64 || /[\0\n\r;]/.test(text)) {
        warnings.push(`Rejected sysctl value for ${key}`);
        continue;
      }
      try {
        await this.runPrivilegedFile('sysctl', ['-w', `${key}=${text}`]);
      } catch (error) {
        warnings.push(`${key}: ${errorMessage(error)}`);
      }
    }
    return {
      success: warnings.length === 0,
      warnings,
      error: warnings.join('; '),
    };
  }

  validateBlockDevice(name) {
    return typeof name === 'string' && /^[a-z0-9]+$/.test(name) && !/^(loop|ram|zram|dm-)/.test(name);
  }

  async setDeviceIoScheduler(device, scheduler) {
    if (!this.validateBlockDevice(device)) {
      return { success: false, error: 'Invalid block device' };
    }
    if (!IO_SCHEDULERS.has(scheduler)) {
      return { success: false, error: 'Scheduler is not allowed' };
    }
    const schedulerPath = `/sys/block/${device}/queue/scheduler`;
    try {
      const available = (await fs.readFile(schedulerPath, 'utf8'))
        .replaceAll('[', '').replaceAll(']', '').trim().split(/\s+/);
      if (!available.includes(scheduler)) {
        return { success: false, error: `Scheduler ${scheduler} is unavailable on ${device}` };
      }
      await this.writePrivilegedFile(schedulerPath, scheduler);
      return { success: true };
    } catch (error) {
      return { success: false, error: errorMessage(error) };
    }
  }

  async maskBootService(name) {
    if (!MASKABLE_BOOT_SERVICES.has(name)) {
      return { success: false, error: `Service cannot be masked: ${name}` };
    }
    try {
      await this.runPrivilegedFile('systemctl', ['mask', `${name}.service`]);
      invalidateCaches('services', { name, action: 'mask' });
      return { success: true };
    } catch (error) {
      return { success: false, error: errorMessage(error) };
    }
  }

  async enableSystemdTimer(name) {
    if (!ENABLE_TIMER_UNITS.has(name)) {
      return { success: false, error: `Timer cannot be enabled: ${name}` };
    }
    try {
      await this.runPrivilegedFile('systemctl', ['enable', '--now', `${name}.timer`]);
      return { success: true };
    } catch (error) {
      return { success: false, error: errorMessage(error) };
    }
  }

  getCurrentProfileKey() {
    return this.currentProfileKey;
  }

  validateProfile(profile, profileKey = null) {
    if (!profile || typeof profile !== 'object' || Array.isArray(profile)) {
      return { valid: false, error: 'Profile must be an object' };
    }
    if (profileKey !== null && !ALLOWED_PROFILE_KEYS.has(profileKey)) {
      return { valid: false, error: `Unknown profile key: ${profileKey}` };
    }
    if (!Array.isArray(profile.services) || !Array.isArray(profile.processes)
      || !profile.settings || typeof profile.settings !== 'object' || Array.isArray(profile.settings)) {
      return { valid: false, error: 'Profile services, processes, and settings have invalid types' };
    }
    for (const service of profile.services) {
      if (!this.validateServiceName(service)) return { valid: false, error: `Service is not allowed: ${service}` };
    }
    for (const processName of profile.processes) {
      if (!normalizeKillableProcessName(processName)) {
        return { valid: false, error: `Process target is not allowed: ${processName}` };
      }
    }
    if (Object.hasOwn(profile.settings, 'vmDirtyBackgroundRatio')
      && !Object.hasOwn(profile.settings, 'vmDirtyRatio')) {
      return { valid: false, error: 'vmDirtyBackgroundRatio requires vmDirtyRatio' };
    }
    for (const [key, value] of Object.entries(profile.settings)) {
      if (COMPANION_SETTING_KEYS.has(key)) continue;
      const entry = TUNABLE_SETTINGS_BY_ID.get(key);
      if (!entry) return { valid: false, error: `Unknown profile setting: ${key}` };
      if (entry.validate && !entry.validate(value, profile.settings)) {
        return { valid: false, error: `Invalid value for ${key}: ${JSON.stringify(value)}` };
      }
    }
    return { valid: true };
  }

  async transitionProfileServices(desiredServices) {
    const desired = new Set(desiredServices);
    const warnings = [];

    for (const [name, wasActive] of [...this.profileManagedServices.entries()]) {
      if (desired.has(name)) continue;
      if (wasActive) {
        const result = await this.startService(name);
        if (!result.success) {
          warnings.push(`${name}: could not restore service: ${result.error}`);
          continue;
        }
      }
      this.profileManagedServices.delete(name);
    }

    for (const name of desired) {
      if (this.profileManagedServices.has(name)) continue;
      const wasActive = await this.isServiceActive(name);
      if (wasActive === null) {
        warnings.push(`${name}: could not determine current service state`);
        continue;
      }
      if (wasActive) {
        const result = await this.stopService(name);
        if (!result.success) {
          warnings.push(`${name}: ${result.error}`);
          continue;
        }
      }
      this.profileManagedServices.set(name, wasActive);
    }
    return warnings;
  }

  async applyProfile(profile, profileKey = null) {
    if (profile == null) {
      return { success: false, error: 'Profile is required', warnings: [] };
    }
    if (profileKey !== null && !ALLOWED_PROFILE_KEYS.has(profileKey)) {
      return { success: false, error: `Unknown profile key: ${profileKey}`, warnings: [] };
    }
    const validation = this.validateProfile(profile, profileKey);
    if (!validation.valid) return { success: false, error: validation.error, warnings: [] };

    const warnings = await this.transitionProfileServices(profile.services);
    for (const processName of profile.processes) {
      const result = await this.killProcessesByPattern(processName);
      if (!result.success) warnings.push(`${processName}: ${result.error}`);
    }
    for (const [key, value] of Object.entries(profile.settings)) {
      if (COMPANION_SETTING_KEYS.has(key)) continue;
      const entry = TUNABLE_SETTINGS_BY_ID.get(key);
      const result = await entry.apply(this, value, profile.settings);
      if (result?.success === false) warnings.push(`${key}: ${result.error}`);
    }

    this.currentProfileKey = warnings.length === 0 && profileKey ? profileKey : null;
    try {
      await this.saveProfileState();
    } catch (error) {
      warnings.push(`Could not save profile state: ${errorMessage(error)}`);
      this.currentProfileKey = null;
    }
    return { success: warnings.length === 0, warnings };
  }
}

export default new TuningService();
