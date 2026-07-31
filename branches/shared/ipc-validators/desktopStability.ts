export const WATCHDOG_KEYS = new Set([
  'watchdog',
  'softlockup_panic',
  'nmi_watchdog',
  'watchdog_thresh',
  'hung_task_timeout_secs',
]);

export const PANIC_KEYS = new Set(['panic', 'panic_on_oops', 'panic_on_warn', 'unknown_nmi_panic']);

export const SCHEDULER_PRESET_IDS = new Set(['balanced', 'zen-desktop', 'server-throughput']);

export function asWatchdogSysctlKey(value: unknown): string | null {
  if (typeof value !== 'string' || !WATCHDOG_KEYS.has(value)) return null;
  return value;
}

export function asPanicSysctlKey(value: unknown): string | null {
  if (typeof value !== 'string' || !PANIC_KEYS.has(value)) return null;
  return value;
}

export function asKernelSysctlValue(value: unknown): number | null {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n) || n < 0 || n > 1_000_000) return null;
  return Math.trunc(n);
}

export function asSchedulerPresetId(value: unknown): string | null {
  if (typeof value !== 'string' || !SCHEDULER_PRESET_IDS.has(value)) return null;
  return value;
}

export function asNiceValue(value: unknown): number | null {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n) || n < -20 || n > 19) return null;
  return Math.trunc(n);
}

export function asIoniceClass(value: unknown): number | null {
  const n = typeof value === 'number' ? value : Number(value);
  if (![1, 2, 3].includes(n)) return null;
  return n;
}

export function asIoniceLevel(value: unknown): number | null {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n) || n < 0 || n > 7) return null;
  return Math.trunc(n);
}

export function asCpulimitPercent(value: unknown): number | null {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n) || n < 1 || n > 100) return null;
  return n;
}

export function asWatchdogDuration(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 16) return null;
  // Reject 0 / infinity — those disable the systemd watchdog (HIGH-10).
  if (!/^(\d+s|\d+min)$/i.test(value)) return null;
  const n = Number.parseInt(value, 10);
  if (!Number.isFinite(n) || n <= 0) return null;
  return value;
}
