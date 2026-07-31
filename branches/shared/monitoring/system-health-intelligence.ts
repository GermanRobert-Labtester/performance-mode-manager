// Parsers for DNS cache, journal, USB, coredumps, SMART, packages, cron, env, locale, timers, dmesg.

export const DNS_CACHE_WARN_PCT = 50;
export const JOURNAL_WARN_BYTES = 500 * 1024 * 1024;
export const JOURNAL_CRIT_BYTES = 2 * 1024 * 1024 * 1024;

export const KERNEL_MESSAGE_PATTERNS = Object.freeze([
  { pattern: /i2c_designware.*timed out/i, id: 'i2c-timeout', fix: 'Touchpad/i2c timeout — try i8042.nopnp or blacklist conflicting driver.' },
  { pattern: /amdgpu.*DMCUB/i, id: 'amdgpu-dmcub', fix: 'AMDGPU DMCUB firmware issue — update linux-firmware and amdgpu blobs.' },
  { pattern: /Bluetooth.*USB disconnect/i, id: 'bt-usb', fix: 'USB autosuspend may be disconnecting BT dongle — disable autosuspend for device.' },
  { pattern: /NVRM.*Xid/i, id: 'nvidia-xid', fix: 'NVIDIA Xid error — check nvidia-smi and driver/firmware versions.' },
  { pattern: /Out of memory/i, id: 'oom', fix: 'OOM killer invoked — review memory pressure and swap/zram tuning.' },
] as const);

export function parsedInteger(value: string | undefined): number | null {
  const parsed = Number.parseInt(value ?? '', 10);
  return Number.isFinite(parsed) ? parsed : null;
}

export function parsedFloat(value: string | undefined): number | null {
  const parsed = Number.parseFloat(value ?? '');
  return Number.isFinite(parsed) ? parsed : null;
}

export function parseResolvectlStatistics(text: unknown) {
  const raw = String(text ?? '');
  const hits = parsedInteger(/Cache Hits:\s*(\d+)/i.exec(raw)?.[1]);
  const misses = parsedInteger(/Cache Misses:\s*(\d+)/i.exec(raw)?.[1]);
  const cacheSize = parsedInteger(/Current Cache Size:\s*(\d+)/i.exec(raw)?.[1]);
  const hitRatePct = parsedFloat(/Cache Hit Rate:\s*([\d.]+)%/i.exec(raw)?.[1]);
  const total = (hits ?? 0) + (misses ?? 0);
  const computedHitRate = hitRatePct != null
    ? hitRatePct
    : total > 0 ? ((hits ?? 0) / total) * 100 : null;
  const dnsServers = [...raw.matchAll(/^DNS Servers:\s*(.+)$/gim)].map(m => m[1].trim());
  const upstreamCount = dnsServers.length
    || (raw.match(/DNS Server[s]?:/gi) ?? []).length
    || Number.parseInt(/DNS Servers:\s*(\d+)/i.exec(raw)?.[1] ?? '', 10)
    || 0;
  const multiUpstream = upstreamCount > 1 || dnsServers.length > 1;
  const slow = computedHitRate != null && computedHitRate < DNS_CACHE_WARN_PCT;
  return {
    hits,
    misses,
    cacheSize,
    hitRatePct: computedHitRate,
    upstreamCount: dnsServers.length || upstreamCount,
    multiUpstream,
    slow,
    suggestion: multiUpstream
      ? 'Multiple upstream DNS servers cause cache flushes — prefer a single resolver (e.g. 1.1.1.1 or your router).'
      : slow ? 'Low DNS cache hit rate — check upstream DNS latency and resolved.conf.' : null,
  };
}

export function parseJournalDiskUsage(text: unknown):
  | { bytes: null; human: null; level?: never }
  | { bytes: number; human: string; level: 'healthy' | 'warning' | 'critical' } {
  const match = /take up\s+([\d.]+)\s*([KMGT])?B?/i.exec(String(text ?? ''));
  if (!match) return { bytes: null, human: null };
  const value = Number.parseFloat(match[1]);
  const unit = (match[2] ?? 'B').toUpperCase();
  const mult = unit === 'K' ? 1024
    : unit === 'M' ? 1024 ** 2
      : unit === 'G' ? 1024 ** 3
        : unit === 'T' ? 1024 ** 4
          : 1;
  const bytes = value * mult;
  const level = bytes >= JOURNAL_CRIT_BYTES ? 'critical'
    : bytes >= JOURNAL_WARN_BYTES ? 'warning' : 'healthy';
  return { bytes, human: `${match[1]}${match[2] ?? 'B'}`, level };
}

export function parseJournaldConf(text: unknown) {
  const raw = String(text ?? '');
  const pick = (key: string): string | null => {
    const m = new RegExp(`^${key}=(.*)$`, 'm').exec(raw);
    return m ? m[1].trim() : null;
  };
  return {
    systemMaxUse: pick('SystemMaxUse'),
    systemKeepFree: pick('SystemKeepFree'),
    storage: pick('Storage') ?? 'auto',
  };
}

export interface LsusbDevice {
  readonly bus: string;
  readonly device: string;
  readonly vendorId: string;
  readonly productId: string;
  readonly name: string;
  readonly id: string;
}

export function parseLsusbDevices(text: unknown): LsusbDevice[] {
  return String(text ?? '').trim().split('\n').filter(Boolean).map(line => {
    const m = /^Bus (\d+) Device (\d+):\s+ID ([0-9a-f]{4}):([0-9a-f]{4})\s*(.*)$/i.exec(line.trim());
    if (!m) return null;
    return {
      bus: m[1],
      device: m[2],
      vendorId: m[3],
      productId: m[4],
      name: m[5].trim(),
      id: `${m[3]}:${m[4]}`,
    };
  }).filter((device): device is LsusbDevice => device !== null);
}

export function classifyUsbAutosuspend(control: unknown) {
  const val = String(control ?? '').trim().toLowerCase();
  if (val === 'auto') return { enabled: true, label: 'autosuspend allowed' };
  if (val === 'on') return { enabled: false, label: 'always on (no autosuspend)' };
  return { enabled: false, label: val || 'unknown' };
}

export interface CoredumpListEntry {
  readonly time: string;
  readonly pid: string;
  readonly uid: string;
  readonly signal: string;
  readonly comm: string;
  readonly size: string;
}


export {
  parseCoredumpList,
  parseCoredumpConf,
  parseSmartctlSummary,
  parseNvmeSmartLog,
  parsePackageCacheBreakdown,
  parseLogrotateFile,
  parseEnvironmentLine,
  parseLocalectlStatus,
  parseTimedatectlStatus,
  parseResolvedConf,
  recommendDnsOverTls,
  parseFlatpakOverrides,
  analyzeCacheDirectory,
  buildTimerGanttSlots,
  analyzeServiceRestartPolicy,
  categorizeKernelMessages,
  detectDeepMetricsTooling,
  buildMotdHealthScript,
  type PackageCacheRow,
  type TimerGanttInput,
  type MotdHealthSnapshot,
} from './system-health-more.js';
