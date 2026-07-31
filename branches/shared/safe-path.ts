// Path guards for read-only sysfs/proc access and privileged writes.
// Only allow well-known Linux pseudo-filesystem prefixes; never follow
// attacker-controlled absolute paths outside those trees.

import path from 'path';

// Backwards-compatible server-side export. Renderer code must import the
// browser-safe module directly so Chromium never tries to resolve Node's path.
export { sanitizeErrorMessage } from './safe-error.js';

const READ_ROOTS = Object.freeze(['/proc/', '/sys/', '/etc/os-release', '/etc/kernel/cmdline']);

const WRITE_ROOTS = Object.freeze([
  '/proc/sys/',
  '/sys/devices/system/cpu/',
  '/sys/devices/system/cpu/intel_pstate/',
  '/sys/devices/system/cpu/cpufreq/',
  '/sys/block/',
  '/sys/class/',
  '/sys/module/zswap/parameters/',
  '/sys/fs/cgroup/user.slice/',
]);

// /proc escape hatches that can re-root into the real filesystem or expose
// other processes' address spaces. Intentionally does NOT block:
//   - attr/  (SELinux/AppArmor context strings — plain text, not a re-root)
//   - ns/    (namespace symlinks — readlink-safe identity tokens)
// Those are needed for sandbox-depth / LSM diagnostics.
// Re-root / address-space escapes plus high-sensitivity kernel dumps.
const PROC_ESCAPE = /\/(root|cwd|fd|map_files|exe|mem|kcore|kallsyms|modules|kmem)(\/|$)/i;

export interface SafePathOptions {
  forWrite?: boolean;
}

function isUnder(root: string, resolved: string): boolean {
  if (root.endsWith('/')) {
    return resolved === root.slice(0, -1) || resolved.startsWith(root);
  }
  return resolved === root;
}

function normalizeAbsolutePath(filePath: string): string | null {
  // path.posix.normalize leaves a leading slash and collapses // and /./ but
  // can still leave surprise shapes — re-validate segments afterward.
  let resolved = path.posix.normalize(filePath);
  // Normalize can turn "/foo/.." into "/" — still reject anything with "..".
  if (!resolved.startsWith('/') || resolved.includes('..')) return null;
  // Collapse accidental trailing slash except for root.
  if (resolved.length > 1 && resolved.endsWith('/')) {
    resolved = resolved.slice(0, -1);
  }
  return resolved;
}

function segmentsAreSafe(resolved: string): boolean {
  const segments = resolved.split('/').filter(Boolean);
  if (segments.some((segment) => segment === '.' || segment === '..' || segment === '')) {
    return false;
  }
  // Percent-encoding and control characters have no place in kernel paths we use.
  // eslint-disable-next-line no-control-regex -- intentional control-char strip
  return !segments.some((segment) => /[%<>"|?*\u0000-\u001f]/.test(segment));
}

function isRawPathAcceptable(filePath: unknown): filePath is string {
  if (typeof filePath !== 'string' || filePath.length === 0 || filePath.length > 512) return false;
  // Reject null bytes, backslashes (Windows/escape oddities), and relative forms.
  const badChars = filePath.includes('\0') || filePath.includes('\\');
  return !badChars && filePath.startsWith('/') && !filePath.includes('..');
}

export function resolveSafeSystemPath(
  filePath: unknown,
  { forWrite = false }: SafePathOptions = {},
): string | null {
  if (!isRawPathAcceptable(filePath)) return null;
  const resolved = normalizeAbsolutePath(filePath);
  if (!resolved || !segmentsAreSafe(resolved)) return null;
  const blockedProc = resolved.startsWith('/proc') && PROC_ESCAPE.test(resolved);
  if (blockedProc) return null;
  const roots = forWrite ? WRITE_ROOTS : READ_ROOTS;
  return roots.some((root) => isUnder(root, resolved)) ? resolved : null;
}

export function assertSafeSystemPath(filePath: unknown, options: SafePathOptions = {}): string {
  const resolved = resolveSafeSystemPath(filePath, options);
  if (!resolved) {
    throw new Error(`Refusing unsafe system path: ${String(filePath).slice(0, 120)}`);
  }
  return resolved;
}

// Strip control characters from process command lines before UI display.
export function sanitizeProcessCommand(command: unknown, maxLength = 512): string {
  return (
    String(command ?? '')
      // eslint-disable-next-line no-control-regex -- intentional control-char strip
      .replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, maxLength) || '?'
  );
}

export function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export function isSafeIntegerInRange(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max;
}
