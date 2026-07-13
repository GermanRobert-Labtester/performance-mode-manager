// Human-readable formatters for system values. Shared so the TUI and the GUI
// never disagree about what "1.5GB" means — they previously kept their own
// near-identical copies of each of these.

function scale(value, units) {
  let scaled = Number.isFinite(value) ? value : 0;
  let unit = 0;
  while (scaled >= 1024 && unit < units.length - 1) {
    scaled /= 1024;
    unit++;
  }
  return `${scaled.toFixed(1)}${units[unit]}`;
}

export function formatBytes(bytes) {
  return scale(bytes, ['B', 'KB', 'MB', 'GB', 'TB']);
}

export function formatBytesPerSec(bytesPerSec) {
  return scale(bytesPerSec, ['B/s', 'KB/s', 'MB/s', 'GB/s']);
}

export function formatUptime(seconds) {
  const total = Math.floor(Number.isFinite(seconds) ? seconds : 0);
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const parts = [];
  if (days) parts.push(`${days}d`);
  if (hours || days) parts.push(`${hours}h`);
  parts.push(`${minutes}m`);
  return parts.join(' ');
}

export default { formatBytes, formatBytesPerSec, formatUptime };
