// Storage bloat scanner — estimates recoverable space from common Linux cruft.

export function parseDuOutput(text, label) {
  const m = /^(\d+)\s+/.exec(String(text ?? '').trim());
  if (!m) return { label, bytes: 0, available: false };
  return { label, bytes: Number.parseInt(m[1], 10) * 1024, available: true };
}

export function buildCleanupPlan(candidates = []) {
  const items = candidates.filter(c => c.bytes > 0);
  const totalBytes = items.reduce((sum, c) => sum + c.bytes, 0);
  items.sort((a, b) => b.bytes - a.bytes);
  return {
    items,
    totalBytes,
    totalMb: Math.round(totalBytes / (1024 * 1024)),
    totalGb: (totalBytes / (1024 ** 3)).toFixed(2),
  };
}

export const CLEANUP_ACTIONS = Object.freeze({
  'flatpak-unused': {
    label: 'Remove unused Flatpak runtimes',
    command: ['flatpak', 'uninstall', '--unused', '-y'],
    risk: 'low',
  },
  'dnf-cache': {
    label: 'Clean DNF package cache',
    command: ['dnf', 'clean', 'all'],
    risk: 'low',
  },
  'journal-vacuum': {
    label: 'Vacuum systemd journal to 500M',
    command: ['journalctl', '--vacuum-size=500M'],
    risk: 'low',
  },
  'docker-prune': {
    label: 'Prune dangling Docker images and volumes',
    command: ['docker', 'system', 'prune', '-af', '--volumes'],
    risk: 'medium',
  },
  'old-kernels': {
    label: 'Remove old kernel packages (keep current + 1)',
    command: null,
    risk: 'medium',
    note: 'Use package manager kernel prune — not auto-executed.',
  },
});