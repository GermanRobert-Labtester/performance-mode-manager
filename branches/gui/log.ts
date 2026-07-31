// Browser-safe gated logging for the Electron renderer.
// Preload sets globalThis.__PMM_DEBUG__ when PMM_DEBUG=1 or NODE_ENV=development.

export function isDebugEnabled(): boolean {
  return Reflect.get(globalThis, '__PMM_DEBUG__') === true;
}

export function warn(scope: unknown, ...args: unknown[]): void {
  if (isDebugEnabled()) {
    console.warn(scope, ...args);
  }
}

export function error(scope: unknown, ...args: unknown[]): void {
  console.error(scope, ...args);
}
