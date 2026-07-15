// Gated logging for Node (main process, shared backend, TUI).
// Set PMM_DEBUG=1 for verbose warn/debug output in production builds.

export function isDebugEnabled() {
  return process.env.PMM_DEBUG === '1' || process.env.NODE_ENV === 'development';
}

export function debug(scope, ...args) {
  if (isDebugEnabled()) {
    console.debug(scope, ...args);
  }
}

export function warn(scope, ...args) {
  if (isDebugEnabled()) {
    console.warn(scope, ...args);
  }
}

export function error(scope, ...args) {
  console.error(scope, ...args);
}