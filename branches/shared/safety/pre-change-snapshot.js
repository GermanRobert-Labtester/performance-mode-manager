// Full pre-change snapshots: governors, sysctls, services, cgroups, kernel state.

import fs from 'fs/promises';
import os from 'os';
import { execFile } from '../exec.js';
import { TUNABLE_SETTINGS } from '../tuning/tunable-settings.js';
import { loadPersistedLimits } from '../tuning/cgroup-limits-service.js';
import defaultMonitor from '../monitoring/monitor-service.js';
import defaultTuning from '../tuning/tuning-service.js';

const SYSCTL_SAMPLE = [
  'vm.swappiness', 'vm.vfs_cache_pressure', 'kernel.sched_migration_cost_ns',
  'net.core.rmem_max', 'net.ipv4.tcp_congestion_control',
  'kernel.watchdog_thresh', 'kernel.softlockup_panic',
];

async function readSysctl(key) {
  try {
    const raw = await fs.readFile(`/proc/sys/${key.replace(/\./g, '/')}`, 'utf8');
    return raw.trim();
  } catch {
    return null;
  }
}

async function readGovernors() {
  const governors = {};
  try {
    const cpus = await fs.readdir('/sys/devices/system/cpu');
    for (const cpu of cpus.filter(c => /^cpu\d+$/.test(c))) {
      try {
        const raw = await fs.readFile(`/sys/devices/system/cpu/${cpu}/cpufreq/scaling_governor`, 'utf8');
        governors[cpu] = raw.trim();
      } catch {
        // cpufreq unavailable
      }
    }
  } catch {
    // no cpu sysfs
  }
  return governors;
}

async function listTrackedServices() {
  try {
    const { stdout } = await execFile('systemctl', [
      'list-units', '--type=service', '--state=active', '--no-pager', '--plain', '--no-legend',
    ], { timeout: 8000 });
    return stdout.split('\n').map(l => l.trim().split(/\s+/)[0]).filter(Boolean);
  } catch {
    return [];
  }
}

async function readKernelState() {
  return {
    release: os.release(),
    cmdline: await fs.readFile('/proc/cmdline', 'utf8').catch(() => ''),
    uname: `${os.type()} ${os.release()} ${os.arch()}`,
  };
}

async function readTunables(monitor) {
  const tunables = {};
  for (const entry of TUNABLE_SETTINGS) {
    if (!entry?.readCurrent || typeof entry.id !== 'string') continue;
    try {
      tunables[entry.id] = await entry.readCurrent(monitor);
    } catch {
      tunables[entry.id] = null;
    }
  }
  return tunables;
}

/**
 * Capture a comprehensive known-good snapshot.
 */
export async function capturePreChangeSnapshot({
  label = 'pre-change',
  monitor = defaultMonitor,
  tuning = defaultTuning,
} = {}) {
  const sysctls = {};
  for (const key of SYSCTL_SAMPLE) {
    sysctls[key] = await readSysctl(key);
  }

  const snapshot = {
    id: `${Date.now()}`,
    label,
    capturedAt: Date.now(),
    profileKey: tuning.getCurrentProfileKey?.() ?? null,
    governors: await readGovernors(),
    sysctls,
    tunables: await readTunables(monitor),
    services: await listTrackedServices(),
    cgroups: loadPersistedLimits(),
    kernel: await readKernelState(),
  };
  return snapshot;
}

export async function restorePreChangeSnapshot(snapshot, {
  tuning = defaultTuning,
  monitor = defaultMonitor,
} = {}) {
  if (!snapshot) return { success: false, error: 'No snapshot', restored: [] };
  const restored = [];
  const warnings = [];

  for (const entry of TUNABLE_SETTINGS) {
    const value = snapshot.tunables?.[entry.id];
    if (value == null || !entry.apply) continue;
    try {
      const result = await entry.apply(tuning, value, snapshot.tunables);
      if (result?.success === false) warnings.push(`${entry.id}: ${result.error}`);
      else restored.push({ kind: 'tunable', id: entry.id, value });
    } catch (error) {
      warnings.push(`${entry.id}: ${error?.message ?? error}`);
    }
  }

  for (const [key, value] of Object.entries(snapshot.sysctls ?? {})) {
    if (value == null) continue;
    try {
      await fs.writeFile(`/proc/sys/${key.replace(/\./g, '/')}`, `${value}\n`);
      restored.push({ kind: 'sysctl', key, value });
    } catch (error) {
      warnings.push(`${key}: ${error?.message ?? error}`);
    }
  }

  if (snapshot.profileKey && tuning.applyProfile) {
    try {
      const { PROFILES } = await import('../tuning/core-profiles.js');
      const profile = PROFILES[snapshot.profileKey];
      if (profile) {
        await tuning.applyProfile(profile, snapshot.profileKey);
        restored.push({ kind: 'profile', profileKey: snapshot.profileKey });
      }
    } catch (error) {
      warnings.push(`profile: ${error?.message ?? error}`);
    }
  }

  void monitor;
  return {
    success: warnings.length === 0,
    restored,
    warnings,
    snapshotId: snapshot.id,
  };
}

export default { capturePreChangeSnapshot, restorePreChangeSnapshot };