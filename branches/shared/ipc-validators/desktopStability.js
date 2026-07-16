export const WATCHDOG_KEYS = new Set(['watchdog', 'softlockup_panic', 'nmi_watchdog', 'watchdog_thresh', 'hung_task_timeout_secs']);

export const PANIC_KEYS = new Set(['panic', 'panic_on_oops', 'panic_on_warn', 'unknown_nmi_panic']);

export const SCHEDULER_PRESET_IDS = new Set(['balanced', 'zen-desktop', 'server-throughput']);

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

