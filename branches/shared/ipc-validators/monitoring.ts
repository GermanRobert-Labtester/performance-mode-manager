const ALLOWED_TIMELINE_WINDOW_MS = new Set([5 * 60 * 1000, 10 * 60 * 1000, 30 * 60 * 1000]);

export function asWindowMs(value: unknown): number {
  const ms = Number(value);
  if (!ALLOWED_TIMELINE_WINDOW_MS.has(ms)) return 30 * 60 * 1000;
  return ms;
}

export function asDockerContainerId(value: unknown): string | null {
  if (typeof value !== 'string' || !/^[a-f0-9]{12,64}$/i.test(value)) return null;
  return value;
}

export function asCleanupActionId(value: unknown): string | null {
  const allowed = new Set(['flatpak-unused', 'dnf-cache', 'journal-vacuum', 'docker-prune']);
  return typeof value === 'string' && allowed.has(value) ? value : null;
}
