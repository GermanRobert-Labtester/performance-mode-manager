// Logging for Node (main process, shared backend, TUI).
// - error / warn: always emit (production must see operational issues)
// - debug: gated behind PMM_DEBUG=1 or NODE_ENV=development

export function isDebugEnabled(): boolean {
  return process.env.PMM_DEBUG === '1' || process.env.NODE_ENV === 'development';
}

export function debug(scope: unknown, ...args: unknown[]): void {
  if (isDebugEnabled()) {
    console.debug(scope, ...args);
  }
}

/** Always emitted — auth failures, IPC errors, and recovery paths must not be silent. */
export function warn(scope: unknown, ...args: unknown[]): void {
  console.warn(scope, ...args);
}

export function error(scope: unknown, ...args: unknown[]): void {
  console.error(scope, ...args);
}
