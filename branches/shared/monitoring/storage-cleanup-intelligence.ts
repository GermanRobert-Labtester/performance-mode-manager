// Storage bloat scanner — estimates recoverable space from common Linux cruft.

export interface CleanupCandidate {
  id?: string;
  label: string;
  bytes: number;
  estimated?: boolean;
}

export interface DuUsage extends CleanupCandidate {
  available: boolean;
}

export interface CleanupPlan {
  items: CleanupCandidate[];
  totalBytes: number;
  totalMb: number;
  totalGb: string;
}

export function parseDuOutput(text: unknown, label: string): DuUsage {
  const match = /^(\d+)\s+/.exec(String(text ?? '').trim());
  const rawBytes = match?.[1];
  if (!rawBytes) return { label, bytes: 0, available: false };

  // The service deliberately invokes `du -sb`, whose first column is already
  // bytes. Multiplying this value as though it came from `du -sk` inflated
  // cleanup estimates by 1024×.
  const bytes = Number.parseInt(rawBytes, 10);
  if (!Number.isSafeInteger(bytes) || bytes < 0) {
    return { label, bytes: 0, available: false };
  }
  return { label, bytes, available: true };
}

export function buildCleanupPlan(candidates: readonly CleanupCandidate[] = []): CleanupPlan {
  const items = candidates.filter((candidate) => candidate.bytes > 0);
  const totalBytes = items.reduce((sum, candidate) => sum + candidate.bytes, 0);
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
} as const);

export type CleanupActionId = keyof typeof CLEANUP_ACTIONS;

export function isCleanupActionId(value: unknown): value is CleanupActionId {
  return typeof value === 'string' && Object.hasOwn(CLEANUP_ACTIONS, value);
}
