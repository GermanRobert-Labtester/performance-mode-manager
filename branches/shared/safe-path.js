// Path guards for read-only sysfs/proc access and privileged writes.
// Only allow well-known Linux pseudo-filesystem prefixes; never follow
// attacker-controlled absolute paths outside those trees.

import path from 'path';

const READ_ROOTS = Object.freeze([
  '/proc/',
  '/sys/',
  '/etc/os-release'
]);

const WRITE_ROOTS = Object.freeze([
  '/proc/sys/',
  '/sys/devices/system/cpu/',
  '/sys/devices/system/cpu/intel_pstate/',
  '/sys/devices/system/cpu/cpufreq/',
  '/sys/block/',
  '/sys/class/'
]);

// /proc escape hatches that can re-root into the real filesystem.
const PROC_ESCAPE = /\/(root|cwd|fd|map_files|ns|exe|attr|mem)(\/|$)/i;

function isUnder(root, resolved) {
  if (root.endsWith('/')) {
    return resolved === root.slice(0, -1) || resolved.startsWith(root);
  }
  return resolved === root;
}

export function resolveSafeSystemPath(filePath, { forWrite = false } = {}) {
  if (typeof filePath !== 'string' || filePath.length === 0 || filePath.length > 512) {
    return null;
  }
  // Reject null bytes, backslashes (Windows/escape oddities), and relative forms.
  if (filePath.includes('\0') || filePath.includes('\\')) return null;
  if (!filePath.startsWith('/')) return null;
  // Reject traversal before and after normalize.
  if (filePath.includes('..')) return null;

  // path.posix.normalize leaves a leading slash and collapses // and /./ but
  // can still leave surprise shapes — re-validate segments afterward.
  let resolved = path.posix.normalize(filePath);
  // Normalize can turn "/foo/.." into "/" — still reject anything with "..".
  if (!resolved.startsWith('/') || resolved.includes('..')) return null;
  // Collapse accidental trailing slash except for root.
  if (resolved.length > 1 && resolved.endsWith('/')) {
    resolved = resolved.slice(0, -1);
  }

  const segments = resolved.split('/').filter(Boolean);
  if (segments.some(segment => segment === '.' || segment === '..' || segment === '')) {
    return null;
  }
  // Percent-encoding and control characters have no place in kernel paths we use.
  // eslint-disable-next-line no-control-regex -- intentional control-char strip
  if (segments.some(segment => /[%<>"|?*\u0000-\u001f]/.test(segment))) {
    return null;
  }

  if (resolved.startsWith('/proc') && PROC_ESCAPE.test(resolved)) {
    return null;
  }

  const roots = forWrite ? WRITE_ROOTS : READ_ROOTS;
  if (!roots.some(root => isUnder(root, resolved))) return null;
  return resolved;
}

export function assertSafeSystemPath(filePath, options = {}) {
  const resolved = resolveSafeSystemPath(filePath, options);
  if (!resolved) {
    throw new Error(`Refusing unsafe system path: ${String(filePath).slice(0, 120)}`);
  }
  return resolved;
}

// Strip control characters from process command lines before UI display.
export function sanitizeProcessCommand(command, maxLength = 512) {
  return String(command ?? '')
    // eslint-disable-next-line no-control-regex -- intentional control-char strip
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength) || '?';
}

export function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

export function isSafeIntegerInRange(value, min, max) {
  return Number.isSafeInteger(value) && value >= min && value <= max;
}

export function sanitizeErrorMessage(error, maxLength = 240) {
  const raw = error?.stderr?.toString?.()?.trim?.()
    || error?.message
    || (typeof error === 'string' ? error : String(error ?? 'Unknown error'));
  return String(raw)
    // eslint-disable-next-line no-control-regex -- intentional control-char strip
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ')
    // Drop absolute home paths and long hex tokens that might leak host detail.
    .replace(/\/home\/[^/\s]+/g, '/home/<user>')
    .replace(/\b[0-9a-f]{32,}\b/gi, '<hex>')
    .trim()
    .slice(0, maxLength) || 'Unknown error';
}
