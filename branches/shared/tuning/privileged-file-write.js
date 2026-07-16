// Privileged file writes without shell heredocs.
//
// Embedding untrusted content in `cat > dest <<'PMM_EOF' ... PMM_EOF` lets a
// payload that contains the delimiter close the heredoc early and run as root.
// Write to a private temp file, then `cp` with argv (no shell).

import fs from 'fs/promises';
import os from 'os';
import path from 'path';

const SYSTEM_WRITE_ROOTS = Object.freeze(['/etc/', '/proc/sys/', '/sys/']);

function isSafeAbsolutePath(destPath) {
  if (typeof destPath !== 'string'
    || !path.posix.isAbsolute(destPath)
    || destPath.includes('\0')
    || destPath.includes('\n')
    || destPath.length >= 512) {
    return false;
  }

  // Do not let a seemingly safe prefix escape through normalisation. This is
  // defence in depth for callers that construct a destination from input.
  const normalized = path.posix.normalize(destPath);
  if (normalized !== destPath || normalized === '/') return false;
  return SYSTEM_WRITE_ROOTS.some(root => normalized.startsWith(root));
}

/**
 * @param {{ runPrivileged: (cmd: string, args: string[]) => Promise<{success?: boolean, stderr?: string}> }} authSession
 * @param {string} destPath Absolute destination path under the system tree.
 * @param {string} content File body to write.
 * @param {{ mkdirParent?: boolean }} [options]
 */
export async function writePrivilegedFile(authSession, destPath, content, { mkdirParent = false } = {}) {
  if (!authSession) return { success: false, stderr: 'Authentication required' };
  if (!isSafeAbsolutePath(destPath)) return { success: false, stderr: 'Invalid destination path' };
  if (typeof content !== 'string') return { success: false, stderr: 'Invalid content' };
  if (content.length > 1_048_576) return { success: false, stderr: 'Content too large' };

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'pmm-write-'));
  const tmp = path.join(tmpDir, 'payload');
  try {
    await fs.chmod(tmpDir, 0o700).catch(() => {});
    await fs.writeFile(tmp, content, { mode: 0o600 });
    if (mkdirParent) {
      const parent = path.posix.dirname(destPath);
      const mkdir = await authSession.runPrivileged('mkdir', ['-p', '--', parent]);
      if (mkdir?.success === false) return mkdir;
    }
    return authSession.runPrivileged('cp', ['--', tmp, destPath]);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}
