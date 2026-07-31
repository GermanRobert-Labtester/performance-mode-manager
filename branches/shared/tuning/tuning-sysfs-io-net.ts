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

export async function applyNetworkSysctl(host: TuningSysfsHost, entries: unknown): Promise<Record<string, unknown>> {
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
      await host.runPrivilegedFile('sysctl', ['-w', `${key}=${text}`]);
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

export async function setDeviceIoScheduler(host: TuningSysfsHost, device: unknown, scheduler: unknown): Promise<Record<string, unknown>> {
  if (!host.validateBlockDevice(device)) {
    return { success: false, error: 'Invalid block device' };
  }
  if (typeof scheduler !== 'string' || !IO_SCHEDULERS.has(scheduler)) {
    return { success: false, error: 'Scheduler is not allowed' };
  }
  const schedulerPath = `/sys/block/${device}/queue/scheduler`;
  try {
    const available = (await fs.readFile(schedulerPath, 'utf8'))
      .replaceAll('[', '').replaceAll(']', '').trim().split(/\s+/);
    if (!available.includes(scheduler)) {
      return { success: false, error: `Scheduler ${scheduler} is unavailable on ${device}` };
    }
    await host.writePrivilegedFile(schedulerPath, scheduler);
    return { success: true };
  } catch (error) {
    return { success: false, error: errorMessage(error) };
  }
}

export async function maskBootService(host: TuningSysfsHost, name: unknown): Promise<Record<string, unknown>> {
  if (typeof name !== 'string' || !MASKABLE_BOOT_SERVICES.has(name)) {
    return { success: false, error: `Service cannot be masked: ${name}` };
  }
  try {
    await host.runPrivilegedFile('systemctl', ['mask', `${name}.service`]);
    invalidateCaches('services', { name, action: 'mask' });
    return { success: true };
  } catch (error) {
    return { success: false, error: errorMessage(error) };
  }
}

export async function enableSystemdTimer(host: TuningSysfsHost, name: unknown): Promise<Record<string, unknown>> {
  if (typeof name !== 'string' || !ENABLE_TIMER_UNITS.has(name)) {
    return { success: false, error: `Timer cannot be enabled: ${name}` };
  }
  try {
    await host.runPrivilegedFile('systemctl', ['enable', '--now', `${name}.timer`]);
    return { success: true };
  } catch (error) {
    return { success: false, error: errorMessage(error) };
  }
}

