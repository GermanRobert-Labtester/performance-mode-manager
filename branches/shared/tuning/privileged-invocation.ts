// Privileged argv validation and shell-chain allowlisting (security-sensitive).

import path from 'path';
import { ALLOWED_PRIVILEGED_COMMANDS } from './privileged-commands.js';
import { isAllowedShellChain, packageShapeError } from './privileged-invocation-part2.js';

/**
 * The one privileged script that needs shell control flow (a for-loop, so `;`)
 * and a variable (`$d`), which the generic chain rules below reject outright.
 * Exported so psi-tuning-service runs exactly this string: the fixed-shape gate
 * is an equality test, so any drift between caller and gate fails closed rather
 * than widening what the gate accepts.
 */
export const ZRAM_COMPACT_SCRIPT =
  'for d in /sys/block/zram*/compact; do [ -w "$d" ] && echo 1 > "$d"; done';

export function normalizePrivilegedCommand(command: unknown): string | null {
  if (typeof command !== 'string' || !command.trim()) return null;
  const base = path.posix.basename(command.trim());
  if (!/^[A-Za-z0-9][A-Za-z0-9._+-]{0,63}$/.test(base)) return null;
  return base;
}

export type PrivilegedValidationResult =
  | { readonly ok: true; readonly command: string; readonly args: string[] }
  | { readonly ok: false; readonly error: string };

function collectSafeArgs(args: readonly unknown[]): PrivilegedValidationResult | string[] {
  if (!Array.isArray(args) || args.length > 64) {
    return { ok: false, error: 'Invalid privileged argument list' };
  }
  const safeArgs: string[] = [];
  for (const arg of args) {
    if (typeof arg !== 'string' || arg.length > 4096) {
      return { ok: false, error: 'Invalid privileged argument' };
    }
    if (arg.includes('\0')) return { ok: false, error: 'Null byte in privileged argument' };
    safeArgs.push(arg);
  }
  return safeArgs;
}

function shellScriptError(script: string): string | null {
  let error: string | null = null;
  if (script.length > 8192) error = 'Shell script too large';
  else if (/\$\(/.test(script) || /`/.test(script)) error = 'Shell script contains command substitution';
  else if (/(^|[^|])\|([^|]|$)/.test(script)) error = 'Shell script contains pipe';
  else if (/\b(curl|wget|python[0-9.]*|perl|ruby|nc|ncat|eval|base64)\b/i.test(script)) {
    error = 'Shell script contains disallowed tooling';
  } else {
    const isSimpleOom = /^echo -?\d+ > \/proc\/\d+\/oom_score_adj$/.test(script.trim());
    const isZram = script.trim() === ZRAM_COMPACT_SCRIPT;
    const notAllowlisted = !isSimpleOom && !isZram && !isAllowedShellChain(script);
    if (notAllowlisted) error = 'Shell script shape not allowlisted';
  }
  return error;
}

function validateShellScript(args: readonly unknown[]): PrivilegedValidationResult | null {
  if (args[0] !== '-c' || typeof args[1] !== 'string' || args.length !== 2) {
    return { ok: false, error: 'Shell privileged exec must be: sh|bash -c <script>' };
  }
  const error = shellScriptError(args[1]);
  return error ? { ok: false, error } : null;
}

/**
 * Validate privileged argv. Returns { ok: true, command, args } or { ok: false, error }.
 */
export function validatePrivilegedInvocation(
  command: unknown,
  args: readonly unknown[] = [],
): PrivilegedValidationResult {
  const base = normalizePrivilegedCommand(command);
  if (!base) return { ok: false, error: 'Invalid privileged command name' };
  if (!ALLOWED_PRIVILEGED_COMMANDS.has(base)) {
    return { ok: false, error: `Privileged command not allowlisted: ${base}` };
  }

  const argsOrErr = collectSafeArgs(args);
  if (!Array.isArray(argsOrErr)) return argsOrErr;

  let error: string | null = null;
  if (base === 'bash' || base === 'sh') {
    const shellCheck = validateShellScript(args);
    if (shellCheck && shellCheck.ok === false) error = shellCheck.error;
  }
  if (!error) error = packageShapeError(base, argsOrErr);
  return error
    ? { ok: false, error }
    : { ok: true, command: base, args: argsOrErr };
}
