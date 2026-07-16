// Ambient shims for JavaScript shared modules imported from *typed* TUI files.
// Files with `// @ts-nocheck` do not need entries here.
// Prefer real hand-written .d.ts for high-traffic APIs over wildcard `any` modules
// (wildcards steal resolution and break named-export typing).

declare module '../shared/format.js' {
  export function formatPercent(value: number, digits?: number): string;
  export function formatBytes(n: number): string;
  export function formatTemp(n: number): string;
  const mod: any;
  export default mod;
}

declare module '../shared/log.js' {
  export function warn(...args: unknown[]): void;
  export function info(...args: unknown[]): void;
  export function debug(...args: unknown[]): void;
  export function error(...args: unknown[]): void;
  const mod: any;
  export default mod;
}

// Loose fallback for test tooling that typechecks without @ts-nocheck in rare cases.
// Prefer path-specific modules above when adding newly typed TUI files.
declare module '../../shared/*' {
  const mod: any;
  export default mod;
  export = mod;
}

declare module '../branches/shared/*' {
  const mod: any;
  export default mod;
  export = mod;
}

declare module '../../branches/shared/*' {
  const mod: any;
  export default mod;
  export = mod;
}

declare module '../../branches/gui/*' {
  const mod: any;
  export default mod;
  export = mod;
}

declare module '../branches/gui/*' {
  const mod: any;
  export default mod;
  export = mod;
}
