// Human-readable formatters for system values. Shared so the TUI and the GUI
// never disagree about what "1.5GB" means — they previously kept their own
// near-identical copies of each of these.

export function isDefined<T>(value: T | null | undefined): value is T {
  return value !== null && value !== undefined;
}

export function toFiniteNumber(value: unknown, fallback = 0): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

export function truncate(text: unknown, max = 32): string {
  const limit = Number.isFinite(max) && max > 0 ? Math.floor(max) : 32;
  const value = String(text ?? '');
  if (limit <= 1) return '…';
  return value.length > limit ? `${value.slice(0, limit - 1)}…` : value;
}

function scale(value: unknown, units: readonly string[]): string {
  let scaled = Math.max(0, toFiniteNumber(value, 0));
  let unit = 0;
  while (scaled >= 1024 && unit < units.length - 1) {
    scaled /= 1024;
    unit++;
  }
  // Prefer whole numbers for small values; one decimal once we leave bytes.
  const digits = unit === 0 ? 0 : 1;
  return `${scaled.toFixed(digits)}${units[unit] ?? ''}`;
}

export function formatBytes(bytes: unknown): string {
  if (!isDefined(bytes)) return 'n/a';
  return scale(bytes, ['B', 'KB', 'MB', 'GB', 'TB']);
}

export function formatBytesPerSec(bytesPerSec: unknown): string {
  if (!isDefined(bytesPerSec)) return 'n/a';
  return scale(bytesPerSec, ['B/s', 'KB/s', 'MB/s', 'GB/s']);
}

export function formatUptime(seconds: unknown): string {
  const total = Math.max(0, Math.floor(toFiniteNumber(seconds, 0)));
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const parts: string[] = [];
  if (days) parts.push(`${days}d`);
  if (hours || days) parts.push(`${hours}h`);
  parts.push(`${minutes}m`);
  return parts.join(' ');
}

export function formatPercent(value: unknown, precision = 0): string {
  const digits = Number.isInteger(precision) && precision >= 0 && precision <= 3 ? precision : 0;
  const percent = Math.min(100, Math.max(0, toFiniteNumber(value, 0)));
  return `${percent.toFixed(digits)}%`;
}

export function formatNumber(value: unknown, precision = 1): string {
  if (!isDefined(value)) return 'n/a';
  const digits = Number.isInteger(precision) && precision >= 0 && precision <= 4 ? precision : 1;
  return toFiniteNumber(value, 0).toFixed(digits);
}

export default {
  formatBytes,
  formatBytesPerSec,
  formatUptime,
  formatPercent,
  formatNumber,
  truncate,
  isDefined,
  toFiniteNumber,
};
