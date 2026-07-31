// Privileged invocation helpers for TuningService.
import { execFileAsync } from '../exec.js';
import type { ReadOnlyExecFileOptions } from '../exec.js';
import {
  isKillableProcessName,
  isProtectedProcessName,
} from './process-policy.js';
import { TUNING_PRIVILEGED_COMMANDS, PKEXEC_PATH } from './privileged-commands.js';
import { SAFE_SERVICES } from './core-profiles.js';

const ALLOWED_SERVICE_NAMES = new Set(Object.keys(SAFE_SERVICES));
const ALLOWED_PRIVILEGED_COMMANDS = TUNING_PRIVILEGED_COMMANDS;
const WRITE_SCRIPT = 'printf "%s\\n" "$1" > "$2"';

export interface PrivilegedResult {
  success: boolean;
  stdout?: string;
  stderr?: string;
  error?: string;
  code?: number | null;
}

export interface ProcessIdentity {
  readonly uid: number | null;
  readonly name?: string | null;
  readonly command?: string | null;
}

export interface TuningPrivHost {
  isRoot: boolean;
  ownerUid: number | null;
  readProcessIdentity(pid: unknown): Promise<ProcessIdentity | null>;
}

/** Host surface used by process/service method packs attached via Object.assign. */
export interface TuningProcessHost extends TuningPrivHost {
  validateServiceName(name: unknown): name is string;
  runPrivilegedFile(
    command: string,
    args?: readonly (string | number)[],
    options?: object,
  ): Promise<PrivilegedResult>;
  killProcess(pid: unknown): Promise<Record<string, unknown>>;
  isKillableProcess(name: unknown): boolean;
  monitor: {
    sampleProcesses(): Promise<ReadonlyArray<{ readonly pid: number; readonly name: string; readonly cpu: number }>>;
    getProcesses(): Promise<ReadonlyArray<{ readonly pid: number; readonly name: string; readonly cpu: number }>>;
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function errorCode(error: unknown): string | number | undefined {
  if (!isRecord(error)) return undefined;
  const code = error.code;
  return typeof code === 'string' || typeof code === 'number' ? code : undefined;
}

function assertCommandAllowed(command: string): void {
  if (typeof command !== 'string' || !ALLOWED_PRIVILEGED_COMMANDS.has(command)) {
    throw new Error(`Refusing untrusted command: ${command}`);
  }
}

function assertOwnerKnown(service: TuningPrivHost): void {
  if (!service.isRoot && service.ownerUid === null) {
    throw new Error('Refusing privileged action without a known owner UID');
  }
}

function normalizePrivArgs(args: readonly (string | number)[]): string[] {
  if (!Array.isArray(args) || args.some(arg => typeof arg !== 'string' && typeof arg !== 'number')) {
    throw new Error('Privileged command arguments must be strings or numbers');
  }
  const normalized = args.map(String);
  if (normalized.some(arg => arg.includes('\0') || arg.length > 512)) {
    throw new Error('Privileged command arguments are invalid');
  }
  return normalized;
}

function assertShellWriteScript(command: string, normalized: string[]): void {
  const badSh = command === 'sh' && (normalized[0] !== '-c' || normalized[1] !== WRITE_SCRIPT);
  if (badSh) throw new Error('Refusing non-allowlisted shell script');
}

function assertSystemctlUnit(command: string, normalized: string[]): void {
  if (command !== 'systemctl') return;
  const unit = normalized.find(arg => arg.endsWith('.service'));
  if (!unit) return;
  const bare = unit.slice(0, -'.service'.length);
  if (!ALLOWED_SERVICE_NAMES.has(bare)) {
    throw new Error(`Refusing systemctl on non-allowlisted unit: ${unit}`);
  }
}

export function assertPrivilegedInvocation(
  service: TuningPrivHost,
  command: string,
  args: readonly (string | number)[],
): string[] {
  assertCommandAllowed(command);
  assertOwnerKnown(service);
  const normalized = normalizePrivArgs(args);
  assertShellWriteScript(command, normalized);
  assertSystemctlUnit(command, normalized);
  return normalized;
}

export async function execPrivileged(
  service: TuningPrivHost,
  command: string,
  normalized: string[],
  execOptions: ReadOnlyExecFileOptions,
): Promise<PrivilegedResult> {
  const wrap = async (promise: Promise<{ stdout: string; stderr: string }>): Promise<PrivilegedResult> => {
    const result = await promise;
    return { success: true, stdout: result.stdout, stderr: result.stderr };
  };
  if (service.isRoot) return wrap(execFileAsync(command, normalized, execOptions));
  try {
    return await wrap(execFileAsync(PKEXEC_PATH, [command, ...normalized], execOptions));
  } catch (error: unknown) {
    if (errorCode(error) === 'ENOENT') {
      return wrap(execFileAsync('pkexec', [command, ...normalized], execOptions));
    }
    throw error;
  }
}

export async function killProcessDenial(
  service: TuningPrivHost,
  pid: unknown,
): Promise<Record<string, unknown> | null> {
  const pidNumber = Number(pid);
  if (!Number.isInteger(pidNumber) || pidNumber <= 2 || pidNumber === process.pid) {
    return { success: false, error: 'Invalid or protected PID' };
  }
  const identity = await service.readProcessIdentity(pidNumber);
  if (!identity) return { success: false, error: 'Process not found' };
  if (service.ownerUid === null || identity.uid !== service.ownerUid) {
    return { success: false, error: 'Refusing to terminate a process owned by another user' };
  }
  if (isProtectedProcessName(identity.command) || !isKillableProcessName(identity.command)) {
    return { success: false, error: 'Process is not in the allowed desktop-application list' };
  }
  return null;
}

