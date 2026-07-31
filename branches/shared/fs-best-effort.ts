/**
 * Best-effort filesystem ops for optional hardware paths and temp cleanup.
 *
 * Policy:
 * - ENOENT / ENOTDIR / EISDIR (when removing): expected on varied Linux setups —
 *   return quietly (no product log spam).
 * - EACCES / EPERM on optional probes: expected without privilege — quiet.
 * - Anything else (EIO, ENOSPC, …): log at debug so operators with PMM_DEBUG=1
 *   can see real problems without filling production logs.
 */

import fs from 'fs/promises';
import { debug } from './log.js';
import { sanitizeErrorMessage } from './safe-error.js';

export type FsErrorCode = string | undefined;

export function fsErrorCode(error: unknown): FsErrorCode {
  if (error && typeof error === 'object' && 'code' in error) {
    const code = (error as { code?: unknown }).code;
    return typeof code === 'string' ? code : undefined;
  }
  return undefined;
}

/** Missing path / wrong node type — normal for optional cleanup. */
export function isAbsentFsError(error: unknown): boolean {
  const code = fsErrorCode(error);
  return code === 'ENOENT' || code === 'ENOTDIR';
}

/** Permission denied — normal for unprivileged optional probes. */
export function isDeniedFsError(error: unknown): boolean {
  const code = fsErrorCode(error);
  return code === 'EACCES' || code === 'EPERM';
}

/** Optional hardware/sysfs: missing or denied is not a product failure. */
export function isExpectedProbeError(error: unknown): boolean {
  return isAbsentFsError(error) || isDeniedFsError(error);
}

function logUnexpected(op: string, target: string, error: unknown): void {
  debug(`fs-best-effort ${op} unexpected (${target}):`, sanitizeErrorMessage(error));
}

/** Unlink; ignore "already gone". Log unexpected failures at debug. */
export async function unlinkBestEffort(target: string): Promise<boolean> {
  try {
    await fs.unlink(target);
    return true;
  } catch (error: unknown) {
    if (isAbsentFsError(error)) return false;
    logUnexpected('unlink', target, error);
    return false;
  }
}

/** Recursive/force remove; ignore absence. */
export async function rmBestEffort(
  target: string,
  options: { recursive?: boolean; force?: boolean } = { recursive: true, force: true },
): Promise<boolean> {
  try {
    await fs.rm(target, options);
    return true;
  } catch (error: unknown) {
    if (isAbsentFsError(error)) return false;
    logUnexpected('rm', target, error);
    return false;
  }
}

/** rmdir empty directory; ignore absence. */
export async function rmdirBestEffort(target: string): Promise<boolean> {
  try {
    await fs.rmdir(target);
    return true;
  } catch (error: unknown) {
    if (isAbsentFsError(error) || fsErrorCode(error) === 'ENOTEMPTY') return false;
    logUnexpected('rmdir', target, error);
    return false;
  }
}
