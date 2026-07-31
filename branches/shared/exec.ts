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

import {
  execFile as nodeExecFile,
  type ExecFileOptionsWithStringEncoding,
} from 'child_process';
import fs from 'fs/promises';
import path from 'path';
import { constants as fsConstants } from 'fs';

export const DEFAULT_TIMEOUT_MS = 8000;
export const DEFAULT_MAX_BUFFER = 8 * 1024 * 1024;

/**
 * `shell` is deliberately not assignable. Commands here are built as argv
 * arrays so that arguments — device names, mount points, process command lines
 * — can never be re-parsed as shell syntax. Enabling a shell would reintroduce
 * that exact injection path through the one helper the whole codebase routes
 * command execution through. Privileged scripts that genuinely need a shell go
 * through `validatePrivilegedInvocation` instead, which allowlists their shape.
 */
export type ReadOnlyExecFileOptions = Omit<ExecFileOptionsWithStringEncoding, 'encoding' | 'shell'> & {
  encoding?: BufferEncoding;
};

export interface ExecFileTextResult {
  stdout: string;
  stderr: string;
}

/**
 * Run a command with bounded time and output. Per-call options override the
 * defaults (pass `timeout: 0` to disable the time bound for a known-long read).
 * The wrapper always requests a text encoding, so callers never receive the
 * `string | Buffer` ambiguity from Node's broad promisified overload.
 */
export function execFileAsync(
  command: string,
  args: readonly string[] = [],
  options: ReadOnlyExecFileOptions = {},
): Promise<ExecFileTextResult> {
  const normalizedOptions: ExecFileOptionsWithStringEncoding = {
    timeout: DEFAULT_TIMEOUT_MS,
    maxBuffer: DEFAULT_MAX_BUFFER,
    ...options,
    encoding: options.encoding ?? 'utf8',
    // Set after the spread, so the guarantee holds even for a call that reaches
    // here without type checking.
    shell: false,
  };

  return new Promise((resolve, reject) => {
    nodeExecFile(command, [...args], normalizedOptions, (error, stdout, stderr) => {
      if (error) {
        reject(Object.assign(error, { stdout, stderr }));
        return;
      }
      resolve({ stdout, stderr });
    });
  });
}

/** Alias for modules that import `execFile` from this wrapper. */
export const execFile = execFileAsync;

/**
 * The subset of `execFileAsync` a probe or benchmark actually needs. Declared
 * structurally rather than as `typeof execFileAsync` so tests can inject a stub
 * that only resolves `stdout`/`stderr` without reimplementing the whole wrapper.
 */
export type CommandProbeExec = (
  command: string,
  args?: readonly string[],
  options?: ReadOnlyExecFileOptions,
) => Promise<{ readonly stdout?: string; readonly stderr?: string }>;

/** A missing binary should be reported quickly, not wait out the 8 s default. */
const PROBE_TIMEOUT_MS = 3000;

/**
 * Is `binary` on PATH? This is the app's single degradation probe: nearly every
 * service asks it before reaching for an optional tool, and `dependency-catalog`
 * is the user-facing explanation of what each missing answer costs. It lived as
 * 19 byte-identical private copies, one of which took its arguments in the
 * opposite order — same name, same arity, silently different meaning.
 *
 * Binary first, exec second: a probe is about the binary, and the injected exec
 * is a test seam. `tests/dependency-catalog.test.ts` scans for this call shape
 * to prove every probed binary is catalogued, so a call site that reorders the
 * arguments also drops out of that guarantee.
 *
 * L-10: prefer a direct PATH walk with X_OK so minimal installs without
 * `/usr/bin/which` still report tools correctly. Fall back to `command -v`
 * via the injected exec for environments that need it (and for the test seam).
 */
async function isExecutable(candidate: string): Promise<boolean> {
  try {
    await fs.access(candidate, fsConstants.X_OK);
    return true;
  } catch {
    return false;
  }
}

async function pathLookup(binary: string): Promise<boolean> {
  const pathEnv = process.env.PATH ?? '';
  for (const dir of pathEnv.split(':')) {
    if (!dir) continue;
    if (await isExecutable(path.join(dir, binary))) return true;
  }
  return false;
}

async function shellLookup(binary: string, execFn: CommandProbeExec): Promise<boolean> {
  // Prefer command -v over which (L-10); keep which as last resort for the
  // injected test seam that still stubs the first exec call.
  try {
    await execFn('sh', ['-c', `command -v -- ${shellSingleQuote(binary)}`], {
      timeout: PROBE_TIMEOUT_MS,
    });
    return true;
  } catch {
    try {
      await execFn('which', [binary], { timeout: PROBE_TIMEOUT_MS });
      return true;
    } catch {
      return false;
    }
  }
}

export async function commandAvailable(
  binary: string,
  execFn: CommandProbeExec = execFileAsync,
): Promise<boolean> {
  if (typeof binary !== 'string' || !binary || binary.includes('\0')) return false;
  // Absolute/relative path: check that single candidate only.
  if (binary.includes('/')) return isExecutable(binary);
  if (await pathLookup(binary)) return true;
  return shellLookup(binary, execFn);
}

function shellSingleQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}
