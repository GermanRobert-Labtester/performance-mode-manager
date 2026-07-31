// KernelInterface abstraction — real filesystem in prod, object fixtures in tests.

import fs from 'fs/promises';
import { execFile as nodeExecFile } from 'child_process';
import { promisify } from 'util';
import { sensitiveAuth } from '../tuning/sensitive-auth.js';
import { writePrivilegedFile, type PrivilegedCommandRunner } from '../tuning/privileged-file-write.js';
import { assertSafeSystemPath } from '../safe-path.js';
import { isExplicitSuccess } from '../outcome.js';

const execFileAsync = promisify(nodeExecFile);

export interface CommandResult {
  stdout: string;
  stderr: string;
  code: number;
}

export interface CommandOptions {
  timeout?: number;
  maxBuffer?: number;
}

export interface KernelInterface {
  readSysctl(key: string): Promise<string>;
  writeSysctl(key: string, value: unknown): Promise<boolean>;
  readFile(filePath: string): Promise<string>;
  runCommand(cmd: string, args?: string[], options?: CommandOptions): Promise<CommandResult>;
  journal?: string[];
  dmesg?: string[];
}

export class RealKernelInterface implements KernelInterface {
  private readonly authSession: PrivilegedCommandRunner | null;

  constructor(authSession: PrivilegedCommandRunner | null = sensitiveAuth) {
    this.authSession = authSession;
  }

  async readSysctl(key: string): Promise<string> {
    const filePath = `/proc/sys/${key.replace(/\./g, '/')}`;
    return (await fs.readFile(filePath, 'utf8')).trim();
  }

  /**
   * H-02: restore path must use the same privileged writer as apply-side sysctls.
   * Unprivileged fs.writeFile only succeeds when the process is already root.
   */
  async writeSysctl(key: string, value: unknown): Promise<boolean> {
    if (typeof key !== 'string' || !/^[a-zA-Z0-9_./-]+$/.test(key) || key.includes('..')) {
      return false;
    }
    const text = String(value ?? '');
    const dest = assertSafeSystemPath(`/proc/sys/${key.replace(/\./g, '/')}`, { forWrite: true });
    if (this.authSession) {
      const viaSysctl = await this.authSession.runPrivileged('sysctl', ['-w', `${key}=${text}`]);
      if (isExplicitSuccess(viaSysctl)) return true;
      const viaFile = await writePrivilegedFile(this.authSession, dest, `${text}\n`);
      return viaFile.success === true;
    }
    await fs.writeFile(dest, `${text}\n`);
    return true;
  }

  async readFile(filePath: string): Promise<string> {
    return fs.readFile(filePath, 'utf8');
  }

  async runCommand(
    cmd: string,
    args: string[] = [],
    options: CommandOptions = {},
  ): Promise<CommandResult> {
    const { stdout, stderr } = await execFileAsync(cmd, args, {
      timeout: options.timeout ?? 10_000,
      maxBuffer: options.maxBuffer ?? 4 * 1_024 * 1_024,
    });
    return {
      stdout: String(stdout ?? ''),
      stderr: String(stderr ?? ''),
      code: 0,
    };
  }
}

export interface MockCommandResult {
  stdout?: string;
  stderr?: string;
  code?: number;
  throw?: unknown;
}

export interface MockKernelFixture {
  sysctl?: Record<string, unknown>;
  files?: Record<string, string>;
  commands?: Record<string, MockCommandResult>;
  errors?: Record<string, unknown>;
  journal?: string[];
  dmesg?: string[];
}

export class MockKernelInterface implements KernelInterface {
  declare sysctl: Record<string, unknown>;
  declare files: Record<string, string>;
  declare commands: Record<string, MockCommandResult>;
  declare errors: Record<string, unknown>;
  declare journal: string[];
  declare dmesg: string[];

  constructor(fixture: MockKernelFixture = {}) {
    this.sysctl = { ...(fixture.sysctl ?? {}) };
    this.files = { ...(fixture.files ?? {}) };
    this.commands = { ...(fixture.commands ?? {}) };
    this.errors = { ...(fixture.errors ?? {}) };
    this.journal = [...(fixture.journal ?? [])];
    this.dmesg = [...(fixture.dmesg ?? [])];
  }

  async readSysctl(key: string): Promise<string> {
    if (this.errors[`read:${key}`]) throw this.errors[`read:${key}`];
    if (!(key in this.sysctl)) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
    return String(this.sysctl[key]);
  }

  async writeSysctl(key: string, value: unknown): Promise<boolean> {
    if (this.errors[`write:${key}`]) throw this.errors[`write:${key}`];
    if (this.errors.writeSysctl) throw this.errors.writeSysctl;
    this.sysctl[key] = String(value);
    return true;
  }

  async readFile(filePath: string): Promise<string> {
    if (this.errors[`file:${filePath}`]) throw this.errors[`file:${filePath}`];
    if (!(filePath in this.files)) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
    return this.files[filePath] ?? '';
  }

  async runCommand(cmd: string, args: string[] = []): Promise<CommandResult> {
    const key = `${cmd} ${args.join(' ')}`.trim();
    if (this.errors[`cmd:${key}`]) throw this.errors[`cmd:${key}`];
    const hit = this.commands[key];
    if (!hit) return { stdout: '', stderr: '', code: 0 };
    if (hit.throw) throw hit.throw;
    return { stdout: hit.stdout ?? '', stderr: hit.stderr ?? '', code: hit.code ?? 0 };
  }

  pushDmesg(line: string): void {
    this.dmesg.push(line);
  }

  pushJournal(line: string): void {
    this.journal.push(line);
  }
}

export function loadFixtureFromObject(obj: MockKernelFixture): MockKernelInterface {
  return new MockKernelInterface(obj);
}

export default RealKernelInterface;
