import { asBlockDevice } from './core.js';
import { asPid } from './profile.js';
import { asCgroupLimits } from './governance.js';

export const IO_SCHEDULERS = new Set(['none', 'mq-deadline', 'kyber', 'bfq', 'deadline', 'cfq']);

export const MASKABLE_BOOT_SERVICES = new Set(['NetworkManager-wait-online', 'dnf-makecache']);

export const ENABLE_TIMER_UNITS = new Set(['fstrim']);

export const EPP_VALUES = new Set(['power', 'balance_power', 'balance_performance', 'performance', 'default']);

export const NETWORK_SYSCTL_KEYS = new Set([
  'net.core.rmem_max',
  'net.core.wmem_max',
  'net.ipv4.tcp_rmem',
  'net.ipv4.tcp_wmem',
  'net.ipv4.tcp_congestion_control',
  'net.core.somaxconn',
  'net.ipv4.tcp_fastopen',
]);

export const INTELLIGENCE_FIX_TYPES = new Set([
  'applyZramVmTuning', 'applyIoScheduler', 'maskService', 'enableTimer', 'disableZswap',
  'applyContextGovernor', 'applyNetworkSysctl', 'setEpp', 'setCgroupLimits',
]);

export function asIoScheduler(value) {
  if (typeof value !== 'string' || !IO_SCHEDULERS.has(value)) return null;
  return value;
}

export function asMaskableService(value) {
  if (typeof value !== 'string' || !MASKABLE_BOOT_SERVICES.has(value)) return null;
  return value;
}

export function asEnableTimer(value) {
  if (typeof value !== 'string' || !ENABLE_TIMER_UNITS.has(value)) return null;
  return value;
}

export function asEppValue(value) {
  if (typeof value !== 'string' || !EPP_VALUES.has(value)) return null;
  return value;
}

export function asNetworkSysctlEntries(value) {
  if (!Array.isArray(value) || value.length === 0 || value.length > 12) return null;
  const entries = [];
  for (const row of value) {
    if (!row || typeof row !== 'object' || typeof row.key !== 'string') return null;
    if (!NETWORK_SYSCTL_KEYS.has(row.key)) return null;
    const text = String(row.value ?? '');
    if (text.length === 0 || text.length > 64 || /[\0\n\r;]/.test(text)) return null;
    entries.push({ key: row.key, value: text });
  }
  return entries;
}

export function asIntelligenceFix(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  if (!INTELLIGENCE_FIX_TYPES.has(value.type)) return null;
  const params = value.params && typeof value.params === 'object' && !Array.isArray(value.params)
    ? value.params
    : {};
  if (value.type === 'applyIoScheduler') {
    const device = asBlockDevice(params.device);
    const scheduler = asIoScheduler(params.scheduler);
    if (!device || !scheduler) return null;
    return { type: value.type, params: { device, scheduler } };
  }
  if (value.type === 'maskService') {
    const name = asMaskableService(params.name);
    if (!name) return null;
    return { type: value.type, params: { name } };
  }
  if (value.type === 'enableTimer') {
    const name = asEnableTimer(params.name);
    if (!name) return null;
    return { type: value.type, params: { name } };
  }
  if (value.type === 'applyNetworkSysctl') {
    const entries = asNetworkSysctlEntries(params.entries);
    if (!entries) return null;
    return { type: value.type, params: { entries } };
  }
  if (value.type === 'setEpp') {
    const epp = asEppValue(params.value);
    if (!epp) return null;
    return { type: value.type, params: { value: epp } };
  }
  if (value.type === 'setCgroupLimits') {
    const pid = asPid(params.pid);
    const limits = asCgroupLimits(params);
    if (pid == null || !limits) return null;
    return { type: value.type, params: { pid, ...limits } };
  }
  return { type: value.type, params: {} };
}

