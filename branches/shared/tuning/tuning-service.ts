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
import type {
  BatterySnapshot,
  CpuDetails,
  MonitorProcess,
} from '../monitoring/monitor-service.js';
import type { ReadOnlyExecFileOptions } from '../exec.js';
import type { TunableMonitor } from './tunable-settings.js';
import { TUNING_PRIVILEGED_COMMANDS } from './privileged-commands.js';
import { unlinkBestEffort } from '../fs-best-effort.js';
import * as sysfs from './tuning-sysfs-ops.js';
import {
  assertPrivilegedInvocation,
  execPrivileged,
  killProcessDenial,
  validateProfileShape,
  transitionServices,
  applyProfileImpl,
  type ProfileValidationResult,
} from './tuning-service-ops.js';
import { tuningSysfsMethods } from './tuning-service-sysfs-methods.js';
import { tuningProcessMethods } from './tuning-service-process-methods.js';


interface TuningServiceOptions {
  readonly persistState?: boolean;
  readonly stateFile?: string;
  readonly monitor?: TuningMonitorDependency;
}

interface TuningMonitorDependency extends TunableMonitor {
  sampleProcesses(): Promise<MonitorProcess[]>;
  getProcesses(): Promise<MonitorProcess[]>;
  getSystemStats(): Promise<{
    readonly cpu: number;
    readonly temp: number;
  }>;
  readCpuDetails(): Promise<CpuDetails>;
  readBattery(): Promise<BatterySnapshot | null>;
}

interface ProcessIdentity {
  readonly uid: number | null;
  readonly name?: string | null;
  readonly command?: string | null;
}

interface PrivilegedResult {
  success: boolean;
  stdout?: string;
  stderr?: string;
  error?: string;
  code?: number | null;
}

export interface ProfileApplyResult {
  success: boolean;
  error?: string;
  warnings: string[];
}

interface ProfileStateFile {
  profileKey?: string | null;
  managedServices?: Record<string, boolean> | Array<[string, boolean]>;
}



const ALLOWED_SERVICE_NAMES = new Set(Object.keys(SAFE_SERVICES));
const ALLOWED_PROFILE_KEYS = new Set(Object.keys(PROFILES));
const PROFILE_STATE_DIR = path.join(os.homedir(), '.config', 'performance-mode-manager');
const PROFILE_STATE_FILE = path.join(PROFILE_STATE_DIR, 'active-profile.json');
const PRIVILEGED_RATE_LIMIT = 80;
const PRIVILEGED_RATE_WINDOW_MS = 10_000;
// Narrow subset of the shared privileged-command allowlist (see privileged-commands.ts).
const ALLOWED_PRIVILEGED_COMMANDS = TUNING_PRIVILEGED_COMMANDS;
const WRITE_SCRIPT = 'printf "%s\\n" "$1" > "$2"';

function validInteger(value: unknown, min: number, max: number): value is number {
  // Number.isInteger already rejects NaN/Infinity; isSafeInteger also bounds
  // values outside the 53-bit integer range that sysctl/sysfs would mangle.
  return isSafeIntegerInRange(value, min, max);
}

function errorMessage(error: unknown): string {
  return sanitizeErrorMessage(error);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function errorCode(error: unknown): string | number | undefined {
  if (!isRecord(error)) return undefined;
  const code = error.code;
  return typeof code === 'string' || typeof code === 'number' ? code : undefined;
}




async function existingChildren(base: string, pattern: RegExp): Promise<string[]> {
  try {
    return (await fs.readdir(base)).filter(name => pattern.test(name));
  } catch (error: unknown) {
    const err = error as { code?: string; message?: string };
    if (err.code !== 'ENOENT') {
      logDebug(`Could not read ${base}:`, err.message || error);
    }
    return [];
  }
}

// Declaration merge: methods attached via Object.assign(prototype, ...) below.
// eslint-disable-next-line @typescript-eslint/no-unsafe-declaration-merging -- prototype method packs
export interface TuningService {
  stopService(name: unknown): Promise<PrivilegedResult>;
  startService(name: unknown): Promise<PrivilegedResult>;
  isServiceActive(name: unknown): Promise<boolean | null>;
  readProcessIdentity(pid: unknown): Promise<ProcessIdentity | null>;
  killProcess(pid: unknown): Promise<Record<string, unknown>>;
  isProtectedProcess(name: unknown): boolean;
  isKillableProcess(name: unknown): boolean;
  killProcessesByPattern(pattern: unknown): Promise<Record<string, unknown>>;
  killHighResourceBackgroundProcesses(cpuThreshold?: number): Promise<Record<string, unknown>>;

  clearSystemCaches(): Promise<PrivilegedResult>;
  clearUserCaches(): Promise<Record<string, unknown>>;
  setVmDirtyRatios(dirtyRatio: unknown, backgroundRatio: unknown): Promise<Record<string, unknown>>;
  setCpuFreqMax(mode: unknown): Promise<Record<string, unknown>>;
  disableCStates(): Promise<Record<string, unknown>>;
  disableEnergyPerformancePreference(): Promise<Record<string, unknown>>;
  disableNicPowerSave(): Promise<Record<string, unknown>>;
  setIoSchedulerPerformance(): Promise<Record<string, unknown>>;
  setTurboBoost(enabled: boolean): Promise<Record<string, unknown>>;
  setCPUGovernor(governor: unknown): Promise<Record<string, unknown>>;
  setSwappiness(value: unknown): Promise<Record<string, unknown>>;
  setPageCluster(value: unknown): Promise<Record<string, unknown>>;
  applyZramVmTuning(): Promise<Record<string, unknown>>;
  disableZswap(): Promise<Record<string, unknown>>;
  setEnergyPerformancePreference(value: unknown): Promise<Record<string, unknown>>;
  setCpuFreqMin(mhz: unknown): Promise<Record<string, unknown>>;
  applyContextGovernor(): Promise<Record<string, unknown>>;
  applyNetworkSysctl(entries: unknown): Promise<Record<string, unknown>>;
  setDeviceIoScheduler(device: unknown, scheduler: unknown): Promise<Record<string, unknown>>;
  maskBootService(name: unknown): Promise<Record<string, unknown>>;
  enableSystemdTimer(name: unknown): Promise<Record<string, unknown>>;
}

// eslint-disable-next-line @typescript-eslint/no-unsafe-declaration-merging -- prototype method packs
export class TuningService {
  isRoot: boolean;
  ownerUid: number | null;
  persistState: boolean;
  stateFile: string;
  monitor: TuningMonitorDependency;
  currentProfileKey: string | null;
  /** name -> whether the service was active before this app first managed it. */
  profileManagedServices: Map<string, boolean>;
  privilegedOpTimestamps: number[];

  constructor({
    persistState = true,
    stateFile = PROFILE_STATE_FILE,
    monitor = defaultMonitor,
  }: TuningServiceOptions = {}) {
    this.isRoot = !!(process.getuid && process.getuid() === 0);
    this.ownerUid = this.resolveOwnerUid();
    this.persistState = persistState;
    this.stateFile = stateFile;
    this.monitor = monitor;
    this.currentProfileKey = null;
    this.profileManagedServices = new Map();
    this.privilegedOpTimestamps = [];
    this.loadProfileState();
  }

  assertPrivilegedRateLimit(): void {
    const now = Date.now();
    this.privilegedOpTimestamps = this.privilegedOpTimestamps
      .filter(stamp => now - stamp < PRIVILEGED_RATE_WINDOW_MS);
    if (this.privilegedOpTimestamps.length >= PRIVILEGED_RATE_LIMIT) {
      const error = new Error('Too many privileged operations; slow down and retry') as Error & { code?: string };
      error.code = 'ERATELIMIT';
      throw error;
    }
    this.privilegedOpTimestamps.push(now);
  }

  resolveOwnerUid(): number | null {
    const delegatedUid = process.env.SUDO_UID ?? process.env.PKEXEC_UID;
    if (delegatedUid !== undefined && /^\d+$/.test(delegatedUid)) {
      const uid = Number(delegatedUid);
      return Number.isSafeInteger(uid) && uid >= 0 ? uid : null;
    }
    return process.getuid?.() ?? null;
  }

  loadProfileState(): void {
    if (!this.persistState) return;
    const state = readJsonFileSync(readFileSync, this.stateFile, null, {
      label: 'active-profile.json'
    });
    if (!state || typeof state !== 'object') {
      logDebug('Profile state unavailable; starting without an active profile.');
      return;
    }
    const profileState = state as ProfileStateFile;
    if (typeof profileState.profileKey === 'string' && ALLOWED_PROFILE_KEYS.has(profileState.profileKey)) {
      this.currentProfileKey = profileState.profileKey;
    }
    if (Array.isArray(profileState.managedServices)) {
      for (const item of profileState.managedServices as unknown[]) {
        if (Array.isArray(item) && ALLOWED_SERVICE_NAMES.has(item[0]) && typeof item[1] === 'boolean') {
          this.profileManagedServices.set(item[0], item[1]);
        }
      }
    }
  }

  async saveProfileState(): Promise<void> {
    if (!this.persistState) return;
    await fs.mkdir(path.dirname(this.stateFile), { recursive: true });
    let payload;
    try {
      payload = `${JSON.stringify({
        profileKey: this.currentProfileKey,
        managedServices: [...this.profileManagedServices.entries()],
      }, null, 2)}\n`;
    } catch (error: unknown) {
      logWarn('Could not serialize profile state:', errorMessage(error));
      return;
    }
    const tempFile = `${this.stateFile}.${process.pid}.tmp`;
    try {
      await fs.writeFile(tempFile, payload);
      await fs.rename(tempFile, this.stateFile);
    } catch (error) {
      await unlinkBestEffort(tempFile);
      throw error;
    }
  }

  async runPrivilegedFile(command: string, args: readonly (string | number)[] = [], options: ReadOnlyExecFileOptions = {}): Promise<PrivilegedResult> {
    this.assertPrivilegedRateLimit();
    const normalized = assertPrivilegedInvocation(this, command, args);
    const execOptions: ReadOnlyExecFileOptions = { timeout: 0, ...options };
    return execPrivileged(this, command, normalized, execOptions);
  }

  async writePrivilegedFile(filePath: string, value: string | number | boolean): Promise<PrivilegedResult> {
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

  validateServiceName(name: unknown): name is string {
    return typeof name === 'string' && ALLOWED_SERVICE_NAMES.has(name);
  }

  async cpuFrequencyTargets(): Promise<string[]> {
    const cpus = await existingChildren('/sys/devices/system/cpu', /^cpu\d+$/);
    const targets: string[] = [];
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

  async writeDiscoveredTargets(targets: readonly string[], value: string | number, unavailableMessage: string): Promise<Record<string, unknown>> {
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

  async commandAvailable(command: string): Promise<boolean> {
    try {
      await execFileAsync('which', [command]);
      return true;
    } catch {
      return false;
    }
  }

  validateBlockDevice(name: unknown): name is string {
    return typeof name === 'string' && /^[a-z0-9]+$/.test(name) && !/^(loop|ram|zram|dm-)/.test(name);
  }

  getCurrentProfileKey(): string | null {
    return this.currentProfileKey;
  }

  validateProfile(profile: unknown, profileKey: string | null = null): ProfileValidationResult {
    return validateProfileShape(this, profile, profileKey);
  }

  async transitionProfileServices(desiredServices: unknown): Promise<string[]> {
    return transitionServices(this, desiredServices);
  }

  async applyProfile(profile: unknown, profileKey: string | null = null): Promise<ProfileApplyResult> {
    return applyProfileImpl(this, profile, profileKey);
  }
}


Object.assign(TuningService.prototype, tuningProcessMethods, tuningSysfsMethods);

export default new TuningService();
