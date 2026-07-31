// Privileged file writes without shell heredocs.
//
// Embedding untrusted content in `cat > dest <<'PMM_EOF' ... PMM_EOF` lets a
// payload that contains the delimiter close the heredoc early and run as root.
// Write to a private temp file, then `cp` with argv (no shell).

import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { rmBestEffort } from '../fs-best-effort.js';

const SYSTEM_WRITE_ROOTS = Object.freeze(['/etc/', '/proc/sys/', '/sys/']);
/** Tight allowlist for per-process proc writes (not covered by /proc/sys/). */
const PROC_PID_WRITE = /^\/proc\/\d+\/(oom_score_adj)$/;

export interface PrivilegedCommandRunner {
  runPrivileged(
    command: string,
    args: readonly string[],
  ): Promise<{ success?: boolean; stdout?: unknown; stderr?: unknown }>;
}

export interface PrivilegedFileWriteOptions {
  mkdirParent?: boolean;
}

export type PrivilegedFileWriteResult =
  | { success: true }
  | { success: false; stderr: string };

function failureMessage(value: unknown, fallback: string): string {
  if (typeof value === 'string' && value.length > 0) return value;
  if (Buffer.isBuffer(value) && value.length > 0) return value.toString('utf8');
  return fallback;
}

function hasUnsafePathChars(destPath: string): boolean {
  return destPath.includes('\0') || destPath.includes('\n') || destPath.includes('\r');
}

function isSafeAbsolutePath(destPath: unknown): destPath is string {
  if (typeof destPath !== 'string' || !path.posix.isAbsolute(destPath)) return false;
  if (hasUnsafePathChars(destPath) || destPath.length >= 512) return false;

  // Do not let a seemingly safe prefix escape through normalisation. This is
  // defence in depth for callers that construct a destination from input.
  const normalized = path.posix.normalize(destPath);
  if (normalized !== destPath || normalized === '/') return false;
  if (PROC_PID_WRITE.test(normalized)) return true;
  return SYSTEM_WRITE_ROOTS.some(root => normalized.startsWith(root));
}

/**
 * Normalize text payloads before privileged writes. Strip NULs (kernel/sysctl
 * C-string truncation risk) and CR (Windows-style newlines that some sysctl
 * parsers treat inconsistently). Leaves intentional newlines alone.
 */
export function sanitizePrivilegedContent(content: string): string {
  return content.replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/\0/g, '');
}

function validatePrivilegedWrite(
  authSession: PrivilegedCommandRunner | null,
  destPath: unknown,
  content: unknown,
): PrivilegedFileWriteResult | { ok: true; session: PrivilegedCommandRunner; dest: string; payload: string } {
  if (!authSession) return { success: false, stderr: 'Authentication required' };
  if (!isSafeAbsolutePath(destPath)) return { success: false, stderr: 'Invalid destination path' };
  if (typeof content !== 'string') return { success: false, stderr: 'Invalid content' };
  if (content.length > 1_048_576) return { success: false, stderr: 'Content too large' };
  return { ok: true, session: authSession, dest: destPath, payload: sanitizePrivilegedContent(content) };
}

export async function writePrivilegedFile(
  authSession: PrivilegedCommandRunner | null,
  destPath: unknown,
  content: unknown,
  { mkdirParent = false }: PrivilegedFileWriteOptions = {},
): Promise<PrivilegedFileWriteResult> {
  const validated = validatePrivilegedWrite(authSession, destPath, content);
  if (!('ok' in validated)) return validated;

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'pmm-write-'));
  const tmp = path.join(tmpDir, 'payload');
  try {
    await fs.chmod(tmpDir, 0o700); // fail closed if permissions cannot be locked down
    await fs.writeFile(tmp, validated.payload, { mode: 0o600 });
    if (mkdirParent) {
      const parent = path.posix.dirname(validated.dest);
      const mkdir = await validated.session.runPrivileged('mkdir', ['-p', '--', parent]);
      if (mkdir.success !== true) {
        return { success: false, stderr: failureMessage(mkdir.stderr, 'Failed to create parent directory') };
      }
    }
    const copy = await validated.session.runPrivileged('cp', ['--', tmp, validated.dest]);
    return copy.success === true
      ? { success: true }
      : { success: false, stderr: failureMessage(copy.stderr, 'Failed to copy privileged file') };
  } finally {
    await rmBestEffort(tmpDir);
  }
}
