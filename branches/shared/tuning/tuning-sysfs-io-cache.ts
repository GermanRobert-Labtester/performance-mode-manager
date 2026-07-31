// Cache/I/O/network mutation helpers (split for complexity).
import { execFileAsync } from '../exec.js';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { invalidateCaches } from '../perf/events.js';
import { isSafeIntegerInRange, sanitizeErrorMessage } from '../safe-path.js';
import type { TuningSysfsHost, PrivilegedResult } from './tuning-sysfs-types.js';

const MASKABLE_BOOT_SERVICES = new Set([
  'NetworkManager-wait-online',
  'dnf-makecache',
]);
const ENABLE_TIMER_UNITS = new Set(['fstrim']);
const IO_SCHEDULERS = new Set(['none', 'mq-deadline', 'kyber', 'bfq', 'deadline', 'cfq']);
const NETWORK_SYSCTL_KEYS = new Set([
  'net.core.rmem_max',
  'net.core.wmem_max',
  'net.ipv4.tcp_rmem',
  'net.ipv4.tcp_wmem',
  'net.ipv4.tcp_congestion_control',
  'net.core.somaxconn',
  'net.ipv4.tcp_fastopen',
]);

function validInteger(value: unknown, min: number, max: number): value is number {
  return isSafeIntegerInRange(value, min, max);
}

function errorMessage(error: unknown): string {
  return sanitizeErrorMessage(error);
}

async function existingChildren(base: string, pattern: RegExp): Promise<string[]> {
  try {
    return (await fs.readdir(base)).filter(name => pattern.test(name));
  } catch {
    return [];
  }
}

export async function clearSystemCaches(host: TuningSysfsHost): Promise<PrivilegedResult> {
  try {
    await execFileAsync('sync', []);
    await host.writePrivilegedFile('/proc/sys/vm/drop_caches', 3);
    return { success: true };
  } catch (error) {
    return { success: false, error: errorMessage(error) };
  }
}

export async function clearUserCaches(host: TuningSysfsHost): Promise<Record<string, unknown>> {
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

export async function disableNicPowerSave(host: TuningSysfsHost): Promise<Record<string, unknown>> {
  const interfaces = (await existingChildren('/sys/class/net', /.+/)).filter(name => name !== 'lo');
  if (interfaces.length === 0) return { success: false, error: 'No network interfaces found' };

  const hasIw = await host.commandAvailable('iw');
  const hasEthtool = await host.commandAvailable('ethtool');
  const warnings = [];
  let changed = 0;
  for (const name of interfaces) {
    if (/^wl/.test(name) && hasIw) {
      try {
        await host.runPrivilegedFile('iw', ['dev', name, 'set', 'power_save', 'off']);
        changed++;
      } catch (error) {
        warnings.push(`${name}: ${errorMessage(error)}`);
      }
    } else if (hasEthtool) {
      try {
        await host.runPrivilegedFile('ethtool', ['--set-eee', name, 'eee', 'off']);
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

export async function setIoSchedulerPerformance(host: TuningSysfsHost): Promise<Record<string, unknown>> {
  const devices = (await existingChildren('/sys/block', /.+/))
    .filter(name => !/^(loop|ram|zram)/.test(name));
  const targets: Array<[string, string]> = [];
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
      await host.writePrivilegedFile(target, value);
    } catch (error) {
      warnings.push(`${target}: ${errorMessage(error)}`);
    }
  }
  return { success: warnings.length === 0, warnings, error: warnings.join('; ') };
}

