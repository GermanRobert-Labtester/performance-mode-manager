const OOM_LEVELS = new Set(['soft', 'hard', 'immune']);

export function asOomProtectionLevel(value: unknown): string | null {
  const level = String(value ?? '').trim();
  return OOM_LEVELS.has(level) ? level : null;
}

export function asOomScoreAdj(value: unknown): number | null {
  const n = Number.parseInt(String(value ?? ''), 10);
  return Number.isFinite(n) && n >= -1000 && n <= 1000 ? n : null;
}

const RESTORECON_ROOTS = Object.freeze(['/var/', '/home/', '/etc/', '/usr/', '/opt/', '/srv/']);

/** Paths that must never be restorecon targets via the UI. */
const RESTORECON_DENY = Object.freeze([
  '/etc/shadow', '/etc/gshadow', '/etc/passwd', '/etc/sudoers',
  '/etc/ssh', '/usr/bin/sudo', '/usr/bin/pkexec', '/usr/sbin/unix_chkpwd',
]);

export function asRestoreconPath(value: unknown): string | null {
  const raw = String(value ?? '').trim();
  const badShape = !raw.startsWith('/') || raw.length > 512;
  const badChars = raw.includes('\0') || raw.includes('\n') || raw.includes('\r');
  if (badShape || badChars) {
    return null;
  }
  // Normalize without following symlinks; reject traversal.
  const segments = raw.split('/').filter(Boolean);
  if (segments.some(s => s === '..' || s === '.')) return null;
  const normalized = `/${segments.join('/')}`;
  if (!RESTORECON_ROOTS.some(root => normalized === root.slice(0, -1) || normalized.startsWith(root))) {
    return null;
  }
  if (RESTORECON_DENY.some(d => normalized === d || normalized.startsWith(`${d}/`))) {
    return null;
  }
  return normalized;
}

export function asSelinuxBoolean(value: unknown): string | null {
  const name = String(value ?? '').trim();
  return /^[a-zA-Z][a-zA-Z0-9_]{0,63}$/.test(name) ? name : null;
}

export function asMinFreeKbytes(value: unknown): number | null {
  const n = Number.parseInt(String(value ?? ''), 10);
  return Number.isFinite(n) && n >= 1024 && n <= 10_485_760 ? n : null;
}
