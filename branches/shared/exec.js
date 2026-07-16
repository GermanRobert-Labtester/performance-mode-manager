// Shared child_process wrapper for read-only system queries.
//
// Every monitoring/intelligence service used to declare its own
// `const execFileAsync = promisify(execFile)` with no timeout and Node's 1 MB
// default maxBuffer. That let a hung command (a stuck `lsblk`, a pathological
// `journalctl`) wedge an IPC handler forever, and let large list output reject
// with ENOBUFS or silently truncate. This centralizes sane defaults.
//
// NOTE: this is for NON-interactive reads. Privileged/interactive paths
// (`pkexec`, sensitive-auth) must keep their own exec — an 8 s timeout would
// kill a password prompt the user is still answering.

import { execFile as nodeExecFile } from 'child_process';
import { promisify } from 'util';

const execFileRaw = promisify(nodeExecFile);

export const DEFAULT_TIMEOUT_MS = 8000;
export const DEFAULT_MAX_BUFFER = 8 * 1024 * 1024;

/**
 * Run a command with bounded time and output. Per-call options override the
 * defaults (pass `timeout: 0` to disable the time bound for a known-long read).
 * @param {string} command
 * @param {string[]} [args]
 * @param {import('child_process').ExecFileOptions} [options]
 */
export function execFileAsync(command, args = [], options = {}) {
  return execFileRaw(command, args, {
    timeout: DEFAULT_TIMEOUT_MS,
    maxBuffer: DEFAULT_MAX_BUFFER,
    ...options,
  });
}

/** Alias for modules that import `execFile` from this wrapper. */
export const execFile = execFileAsync;
