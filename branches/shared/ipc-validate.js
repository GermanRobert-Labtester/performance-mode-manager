// Input validation for Electron IPC handlers. Renderer input is untrusted even
// when the UI is ours — every privileged invoke must be schema-checked here.

import { PROFILES, SAFE_SERVICES } from './tuning/core-profiles.js';
import { KNOWN_DEPENDENCIES } from './tuning/dependency-service.js';
import { sanitizeErrorMessage } from './safe-path.js';
import { warn as logWarn } from './log.js';

const SAFE_SERVICE_NAMES = new Set(Object.keys(SAFE_SERVICES));
const PROFILE_KEYS = new Set([...Object.keys(PROFILES), 'custom', null]);

export function asServiceName(value) {
  if (typeof value !== 'string' || value.length === 0 || value.length > 64) return null;
  if (!/^[a-zA-Z0-9@._-]+$/.test(value)) return null;
  if (!SAFE_SERVICE_NAMES.has(value)) return null;
  return value;
}

export function asPid(value) {
  const pid = typeof value === 'number' ? value : Number(value);
  if (!Number.isSafeInteger(pid) || pid <= 1 || pid > 2 ** 22) return null;
  return pid;
}

export function asProfileKey(value) {
  if (value == null || value === '') return null;
  if (typeof value !== 'string' || value.length > 64) return null;
  if (!/^[a-z0-9_-]+$/i.test(value)) return null;
  return value;
}

export function asFindingId(value) {
  if (typeof value !== 'string' || value.length === 0 || value.length > 128) return null;
  if (!/^[a-z0-9][a-z0-9:_-]*$/i.test(value)) return null;
  return value;
}

export function asCustomProfile(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  // Custom profiles only carry a settings bag — reject prototype pollution keys.
  if (Object.prototype.hasOwnProperty.call(value, '__proto__')
    || Object.prototype.hasOwnProperty.call(value, 'constructor')
    || Object.prototype.hasOwnProperty.call(value, 'prototype')) {
    return null;
  }
  const settings = value.settings;
  if (settings != null && (typeof settings !== 'object' || Array.isArray(settings))) {
    return null;
  }
  return value;
}

const IO_SCHEDULERS = new Set(['none', 'mq-deadline', 'kyber', 'bfq', 'deadline', 'cfq']);
const MASKABLE_BOOT_SERVICES = new Set(['NetworkManager-wait-online', 'dnf-makecache']);
const ENABLE_TIMER_UNITS = new Set(['fstrim']);

export function asBlockDevice(value) {
  if (typeof value !== 'string' || value.length === 0 || value.length > 32) return null;
  if (!/^[a-z0-9]+$/.test(value) || /^(loop|ram|zram|dm-)/.test(value)) return null;
  return value;
}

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

export function asCgroupLimits(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const cpuCores = value.cpuCores == null ? null : Number(value.cpuCores);
  const memoryMb = value.memoryMb == null ? null : Number(value.memoryMb);
  if (cpuCores != null && (!Number.isFinite(cpuCores) || cpuCores < 0.1 || cpuCores > 64)) return null;
  if (memoryMb != null && (!Number.isFinite(memoryMb) || memoryMb < 64 || memoryMb > 1_048_576)) return null;
  if (cpuCores == null && memoryMb == null) return null;
  return {
    cpuCores: cpuCores == null ? null : cpuCores,
    memoryMb: memoryMb == null ? null : memoryMb,
  };
}

export function asSnapshotId(value) {
  if (typeof value !== 'string' || !/^\d{10,}$/.test(value)) return null;
  return value;
}

const RYZENADJ_PROFILE_IDS = new Set(['gaming', 'battery', 'compile']);
const AMD_GPU_DPM_LEVELS = new Set([
  'auto', 'low', 'high', 'manual', 'profile_standard', 'profile_min_sclk', 'profile_min_mclk', 'profile_peak',
]);
const AMD_PSTATE_MODES = new Set(['active', 'passive', 'guided']);

export function asRyzenadjProfileId(value) {
  if (typeof value !== 'string' || !RYZENADJ_PROFILE_IDS.has(value)) return null;
  return value;
}

export function asAmdGpuCard(value) {
  if (typeof value !== 'string' || !/^card\d+$/.test(value)) return null;
  return value;
}

export function asAmdGpuDpmLevel(value) {
  if (typeof value !== 'string' || !AMD_GPU_DPM_LEVELS.has(value)) return null;
  return value;
}

export function asAmdPstateMode(value) {
  if (typeof value !== 'string' || !AMD_PSTATE_MODES.has(value)) return null;
  return value;
}

const FIRMWARE_CATEGORIES = new Set([
  'bios', 'cpu-microcode', 'gpu', 'ssd', 'wifi', 'dock', 'peripheral', 'display', 'other',
]);
const FIRMWARE_POLICY_ACTIONS = new Set(['auto', 'notify', 'never', 'confirm']);

export function asFirmwareCategory(value) {
  if (typeof value !== 'string' || !FIRMWARE_CATEGORIES.has(value)) return null;
  return value;
}

export function asFirmwarePolicyAction(value) {
  if (typeof value !== 'string' || !FIRMWARE_POLICY_ACTIONS.has(value)) return null;
  return value;
}

export function asFwupdDeviceId(value) {
  if (typeof value !== 'string' || !/^[a-f0-9]{32,64}$/i.test(value)) return null;
  return value;
}

export function asFwupdDeviceIds(value) {
  if (!Array.isArray(value) || value.length === 0 || value.length > 20) return null;
  const ids = [];
  for (const row of value) {
    const id = asFwupdDeviceId(row);
    if (!id) return null;
    ids.push(id);
  }
  return ids;
}

export function asBatteryThreshold(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 40 || n > 100) return null;
  return Math.round(n);
}

export function asSystemdUnit(value) {
  if (typeof value !== 'string' || value.length > 128) return null;
  if (!/^[a-zA-Z0-9@._-]+\.(service|timer|socket)$/.test(value)) return null;
  return value;
}

export function asCronEntryId(value) {
  if (typeof value !== 'string' || value.length === 0 || value.length > 256) return null;
  if (/[\0\n\r;`$]/.test(value)) return null;
  return value;
}

export function asDropInFilename(value) {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9._-]+\.conf$/.test(value)) return null;
  return value;
}

export function asDropInContent(value) {
  if (typeof value !== 'string' || value.length === 0 || value.length > 16_384) return null;
  if (/[\0]/.test(value)) return null;
  return value;
}

export function asKernelParamCategory(value) {
  const categories = new Set(['amd', 'gpu', 'io', 'security', 'network', 'general', 'all']);
  if (typeof value !== 'string' || !categories.has(value)) return null;
  return value;
}

const SCHEDULER_KEYS = new Set([
  'sched_latency_ns',
  'sched_min_granularity_ns',
  'sched_wakeup_granularity_ns',
  'sched_migration_cost_ns',
  'sched_child_runs_first',
]);

export function asSchedulerTunableKey(value) {
  if (typeof value !== 'string' || !SCHEDULER_KEYS.has(value)) return null;
  return value;
}

export function asSchedulerTunableValue(value) {
  const n = Number(value);
  // Per-key min/max (including allowing 0 for migration_cost / bool) is enforced
  // in validateSchedulerValue; reject only non-finite and negative here.
  if (!Number.isFinite(n) || n < 0) return null;
  return n;
}

const DEPENDENCY_IDS = new Set(KNOWN_DEPENDENCIES.map(d => d.id));

export function asDependencyId(value) {
  if (typeof value !== 'string' || !DEPENDENCY_IDS.has(value)) return null;
  return value;
}

const THP_POLICIES = new Set(['always', 'madvise', 'never']);
const WORKLOADS = new Set(['desktop', 'audio', 'realtime', 'database', 'vm', 'server']);
export function asThpPolicy(value) {
  if (typeof value !== 'string' || !THP_POLICIES.has(value)) return null;
  return value;
}

export function asWorkload(value) {
  if (typeof value !== 'string' || !WORKLOADS.has(value)) return null;
  return value;
}

export function asTcpCongestionAlgo(value) {
  if (typeof value !== 'string' || value.length === 0 || value.length > 32) return null;
  if (!/^[a-z0-9_-]+$/.test(value)) return null;
  return value;
}

export function asJournalVacuumSize(value) {
  if (typeof value !== 'string' || !/^[\d.]+[KMGT]?$/i.test(value)) return null;
  return value;
}

export function asJournalMaxUse(value) {
  return asJournalVacuumSize(value);
}

export function asUsbSysfsPath(value) {
  if (typeof value !== 'string' || !/^\/sys\/bus\/usb\/devices\/[\w.-]+\/power\/control$/.test(value)) return null;
  return value;
}

export function asUsbDeviceId(value) {
  if (typeof value !== 'string' || !/^[0-9a-f]{4}:[0-9a-f]{4}$/i.test(value)) return null;
  return value.toLowerCase();
}

export function asPackageCacheCategory(value) {
  const cats = new Set(['dnf', 'dnf-autoremove', 'flatpak-unused']);
  if (typeof value !== 'string' || !cats.has(value)) return null;
  return value;
}

export function asDnsDotProvider(value) {
  const providers = new Set(['cloudflare', 'quad9', 'google']);
  if (typeof value !== 'string' || !providers.has(value)) return null;
  return value;
}

export function asCoredumpConfPatch(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const allowed = ['ProcessSizeMax', 'ExternalSizeMax', 'MaxUse', 'KeepFree'];
  const patch = {};
  for (const key of allowed) {
    if (value[key] == null) continue;
    if (typeof value[key] !== 'string' || value[key].length > 32) return null;
    if (!/^[\w%.-]+$/.test(value[key])) return null;
    patch[key] = value[key];
  }
  return Object.keys(patch).length ? patch : null;
}

const WATCHDOG_KEYS = new Set(['watchdog', 'softlockup_panic', 'nmi_watchdog', 'watchdog_thresh', 'hung_task_timeout_secs']);
const PANIC_KEYS = new Set(['panic', 'panic_on_oops', 'panic_on_warn', 'unknown_nmi_panic']);
const SCHEDULER_PRESET_IDS = new Set(['balanced', 'zen-desktop', 'server-throughput']);

export function asWatchdogSysctlKey(value) {
  if (typeof value !== 'string' || !WATCHDOG_KEYS.has(value)) return null;
  return value;
}

export function asPanicSysctlKey(value) {
  if (typeof value !== 'string' || !PANIC_KEYS.has(value)) return null;
  return value;
}

export function asKernelSysctlValue(value) {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n) || n < 0 || n > 1_000_000) return null;
  return Math.trunc(n);
}

export function asSchedulerPresetId(value) {
  if (typeof value !== 'string' || !SCHEDULER_PRESET_IDS.has(value)) return null;
  return value;
}

export function asNiceValue(value) {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n) || n < -20 || n > 19) return null;
  return Math.trunc(n);
}

export function asIoniceClass(value) {
  const n = typeof value === 'number' ? value : Number(value);
  if (![1, 2, 3].includes(n)) return null;
  return n;
}

export function asIoniceLevel(value) {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n) || n < 0 || n > 7) return null;
  return Math.trunc(n);
}

export function asCpulimitPercent(value) {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n) || n < 1 || n > 100) return null;
  return n;
}

export function asWatchdogDuration(value) {
  if (typeof value !== 'string' || value.length > 16) return null;
  if (!/^(\d+s|\d+min|0|infinity)$/i.test(value)) return null;
  return value;
}

export function asMotdScript(value) {
  if (typeof value !== 'string' || value.length === 0 || value.length > 16_384) return null;
  if (!value.trimStart().startsWith('#!/')) return null;
  if (/[\0]/.test(value)) return null;
  return value;
}

export function asRealtimePriority(value) {
  const pri = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(pri) || pri < 1 || pri > 99) return null;
  return Math.trunc(pri);
}

const INTELLIGENCE_FIX_TYPES = new Set([
  'applyZramVmTuning', 'applyIoScheduler', 'maskService', 'enableTimer', 'disableZswap',
  'applyContextGovernor', 'applyNetworkSysctl', 'setEpp', 'setCgroupLimits',
]);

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

const PSI_RESOURCE_SET = new Set(['cpu', 'memory', 'io']);
const PSI_METRIC_SET = new Set(['some', 'full']);
const PSI_TRIGGER_ACTIONS = new Set([
  'notify', 'snapshot', 'renice_background', 'ionice_idle', 'drop_caches', 'zram_compact', 'oomd_kill',
]);

export function asPsiTrigger(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const id = typeof value.id === 'string' && value.id.length <= 64 && /^[a-z0-9_-]+$/i.test(value.id)
    ? value.id : null;
  const resource = PSI_RESOURCE_SET.has(value.resource) ? value.resource : null;
  const metric = PSI_METRIC_SET.has(value.metric) ? value.metric : null;
  const thresholdPct = Number(value.thresholdPct);
  if (!id || !resource || !metric || !Number.isFinite(thresholdPct) || thresholdPct <= 0 || thresholdPct > 100) {
    return null;
  }
  const action = PSI_TRIGGER_ACTIONS.has(value.action) ? value.action : 'notify';
  const cooldownSec = Number.isFinite(Number(value.cooldownSec))
    ? Math.min(3600, Math.max(10, Math.trunc(Number(value.cooldownSec))))
    : 60;
  return {
    id,
    resource,
    metric,
    thresholdPct,
    windowLabel: 'avg10',
    action,
    cooldownSec,
    enabled: value.enabled !== false,
  };
}

export function asPsiTriggers(value) {
  if (!Array.isArray(value) || value.length > 24) return null;
  const triggers = [];
  for (const item of value) {
    const trigger = asPsiTrigger(item);
    if (!trigger) return null;
    triggers.push(trigger);
  }
  return triggers;
}

export function asPsiRemediationAction(value) {
  if (typeof value !== 'string' || !PSI_TRIGGER_ACTIONS.has(value)) return null;
  if (value === 'notify' || value === 'snapshot') return null;
  return value;
}

export function ipcError(error) {
  return { success: false, error: sanitizeErrorMessage(error), warnings: [] };
}

export async function safeIpc(handler) {
  try {
    return await handler();
  } catch (error) {
    logWarn('IPC handler failed:', sanitizeErrorMessage(error));
    return ipcError(error);
  }
}

export { PROFILE_KEYS, SAFE_SERVICE_NAMES };
