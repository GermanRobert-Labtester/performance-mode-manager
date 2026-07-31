// Pure IPC validators for notification preference channels.

export function asDoNotDisturb(value: unknown): boolean | null {
  return typeof value === 'boolean' ? value : null;
}
