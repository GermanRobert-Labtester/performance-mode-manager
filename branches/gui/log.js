// Browser-safe gated logging for the Electron renderer.
// Preload sets globalThis.__PMM_DEBUG__ when PMM_DEBUG=1 or NODE_ENV=development.

export function isDebugEnabled() {
  return globalThis.__PMM_DEBUG__ === true;
}

export function warn(scope, ...args) {
  if (isDebugEnabled()) {
    console.warn(scope, ...args);
  }
}

export function error(scope, ...args) {
  console.error(scope, ...args);
}