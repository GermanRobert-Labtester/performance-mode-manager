const ALLOWED_TIMELINE_WINDOW_MS = new Set([5 * 60 * 1000, 10 * 60 * 1000, 30 * 60 * 1000]);

export function asWindowMs(value) {
  const ms = Number(value);
  if (!ALLOWED_TIMELINE_WINDOW_MS.has(ms)) return 30 * 60 * 1000;
  return ms;
}

export function asDockerContainerId(value) {
  if (typeof value !== 'string' || !/^[a-f0-9]{12,64}$/i.test(value)) return null;
  return value;
}

export function asCleanupActionId(value) {
  const allowed = new Set(['flatpak-unused', 'dnf-cache', 'journal-vacuum', 'docker-prune']);
  return allowed.has(value) ? value : null;
}