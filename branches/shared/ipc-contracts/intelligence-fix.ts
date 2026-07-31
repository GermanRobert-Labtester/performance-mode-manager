// Pure intelligence-fix contracts shared by the sandboxed renderer and the
// privileged IPC validator. This module must remain browser-safe: no Node APIs.

export interface NetworkSysctlEntry {
  readonly key: string;
  readonly value: string;
}

export interface IntelligenceFix {
  readonly type: string;
  readonly params: Readonly<Record<string, unknown>>;
}

export const IO_SCHEDULERS = new Set(['none', 'mq-deadline', 'kyber', 'bfq', 'deadline', 'cfq']);
export const MASKABLE_BOOT_SERVICES = new Set(['NetworkManager-wait-online', 'dnf-makecache']);
export const ENABLE_TIMER_UNITS = new Set(['fstrim']);
export const EPP_VALUES = new Set([
  'power', 'balance_power', 'balance_performance', 'performance', 'default',
]);
export const NETWORK_SYSCTL_KEYS = new Set([
  'net.core.rmem_max',
  'net.core.wmem_max',
  'net.ipv4.tcp_rmem',
  'net.ipv4.tcp_wmem',
  'net.ipv4.tcp_congestion_control',
  'net.core.somaxconn',
  'net.ipv4.tcp_fastopen',
]);
export const INTELLIGENCE_VIEW_FIX_TYPES = new Set([
  'applyZramVmTuning',
  'applyIoScheduler',
  'maskService',
  'enableTimer',
  'disableZswap',
  'applyContextGovernor',
  'applyNetworkSysctl',
  'setEpp',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function asBlockDevice(value: unknown): string | null {
  if (typeof value !== 'string' || value.length === 0 || value.length > 32) return null;
  if (!/^[a-z0-9]+$/.test(value) || /^(loop|ram|zram|dm-)/.test(value)) return null;
  return value;
}

export function asIoScheduler(value: unknown): string | null {
  return typeof value === 'string' && IO_SCHEDULERS.has(value) ? value : null;
}

export function asMaskableService(value: unknown): string | null {
  return typeof value === 'string' && MASKABLE_BOOT_SERVICES.has(value) ? value : null;
}

export function asEnableTimer(value: unknown): string | null {
  return typeof value === 'string' && ENABLE_TIMER_UNITS.has(value) ? value : null;
}

export function asEppValue(value: unknown): string | null {
  return typeof value === 'string' && EPP_VALUES.has(value) ? value : null;
}

export function asNetworkSysctlEntries(value: unknown): NetworkSysctlEntry[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > 12) return null;
  const entries: NetworkSysctlEntry[] = [];
  for (const row of value) {
    if (!isRecord(row) || typeof row.key !== 'string' || !NETWORK_SYSCTL_KEYS.has(row.key)) return null;
    const text = typeof row.value === 'string' || typeof row.value === 'number'
      ? String(row.value)
      : '';
    if (text.length === 0 || text.length > 64 || /[\0\n\r;]/.test(text)) return null;
    entries.push({ key: row.key, value: text });
  }
  return entries;
}

type FixParamNormalizer = (params: Record<string, unknown>) => Readonly<Record<string, unknown>> | null;

const FIX_PARAM_NORMALIZERS: Readonly<Record<string, FixParamNormalizer>> = {
  applyIoScheduler: (params) => {
    const device = asBlockDevice(params.device);
    const scheduler = asIoScheduler(params.scheduler);
    return device && scheduler ? { device, scheduler } : null;
  },
  maskService: (params) => {
    const name = asMaskableService(params.name);
    return name ? { name } : null;
  },
  enableTimer: (params) => {
    const name = asEnableTimer(params.name);
    return name ? { name } : null;
  },
  applyNetworkSysctl: (params) => {
    const entries = asNetworkSysctlEntries(params.entries);
    return entries ? { entries } : null;
  },
  setEpp: (params) => {
    const epp = asEppValue(params.value);
    return epp ? { value: epp } : null;
  },
};

export function asIntelligenceViewFix(value: unknown): IntelligenceFix | null {
  if (!isRecord(value) || typeof value.type !== 'string' || !INTELLIGENCE_VIEW_FIX_TYPES.has(value.type)) {
    return null;
  }
  const rawParams = isRecord(value.params) ? value.params : {};
  const normalizer = FIX_PARAM_NORMALIZERS[value.type];
  if (!normalizer) return { type: value.type, params: {} };
  const params = normalizer(rawParams);
  return params ? { type: value.type, params } : null;
}
