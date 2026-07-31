// Path-checked reads of /sys and /proc pseudo-files.
//
// This lives beside exec.ts and safe-path.ts rather than in linux-deep/, which
// owns the RuntimeFeature collector vocabulary: monitoring/ and codex/ need the
// read primitive without taking a dependency on that feature layer.

import fs from 'fs/promises';
import { assertSafeSystemPath } from './safe-path.js';
import { isExpectedProbeError } from './fs-best-effort.js';
import { debug, warn } from './log.js';
import { sanitizeErrorMessage } from './safe-error.js';

/**
 * Read and trim a kernel pseudo-file, or `null` if it is missing, unreadable, or
 * outside the allowed system paths.
 *
 * Absence / permission denied is the normal case for optional hardware — which
 * files exist under /sys depends on hardware, kernel, and modules. Unexpected
 * I/O errors are logged at debug (PMM_DEBUG=1). Unsafe paths are warned.
 */
export async function readSys(filePath: string, encoding: BufferEncoding = 'utf8'): Promise<string | null> {
  let safe: string;
  try {
    safe = assertSafeSystemPath(filePath, { forWrite: false });
  } catch (error: unknown) {
    warn('readSys refused path:', sanitizeErrorMessage(error));
    return null;
  }

  try {
    return (await fs.readFile(safe, encoding)).trim();
  } catch (error: unknown) {
    if (isExpectedProbeError(error)) return null;
    debug('readSys unexpected:', safe, sanitizeErrorMessage(error));
    return null;
  }
}
