// KernelInterface abstraction — real filesystem in prod, TOML fixtures in tests.

import fs from 'fs/promises';
import { execFile as nodeExecFile } from 'child_process';
import { promisify } from 'util';

const execFileAsync = promisify(nodeExecFile);

export class RealKernelInterface {
  async readSysctl(key) {
    const path = `/proc/sys/${key.replace(/\./g, '/')}`;
    return (await fs.readFile(path, 'utf8')).trim();
  }

  async writeSysctl(key, value) {
    const path = `/proc/sys/${key.replace(/\./g, '/')}`;
    await fs.writeFile(path, String(value));
    return true;
  }

  async readFile(filePath) {
    return fs.readFile(filePath, 'utf8');
  }

  async runCommand(cmd, args = [], options = {}) {
    const { stdout, stderr } = await execFileAsync(cmd, args, {
      timeout: options.timeout ?? 10000,
      maxBuffer: options.maxBuffer ?? 4 * 1024 * 1024,
    });
    return { stdout: stdout?.toString?.() ?? String(stdout ?? ''), stderr: stderr?.toString?.() ?? String(stderr ?? ''), code: 0 };
  }
}

export class MockKernelInterface {
  constructor(fixture = {}) {
    this.sysctl = { ...(fixture.sysctl ?? {}) };
    this.files = { ...(fixture.files ?? {}) };
    this.commands = { ...(fixture.commands ?? {}) };
    this.errors = { ...(fixture.errors ?? {}) };
    this.journal = [...(fixture.journal ?? [])];
    this.dmesg = [...(fixture.dmesg ?? [])];
  }

  async readSysctl(key) {
    if (this.errors[`read:${key}`]) throw this.errors[`read:${key}`];
    if (!(key in this.sysctl)) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
    return String(this.sysctl[key]);
  }

  async writeSysctl(key, value) {
    if (this.errors[`write:${key}`]) throw this.errors[`write:${key}`];
    if (this.errors.writeSysctl) throw this.errors.writeSysctl;
    this.sysctl[key] = String(value);
    return true;
  }

  async readFile(filePath) {
    if (this.errors[`file:${filePath}`]) throw this.errors[`file:${filePath}`];
    if (!(filePath in this.files)) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
    return this.files[filePath];
  }

  async runCommand(cmd, args = []) {
    const key = `${cmd} ${args.join(' ')}`.trim();
    if (this.errors[`cmd:${key}`]) throw this.errors[`cmd:${key}`];
    const hit = this.commands[key];
    if (!hit) return { stdout: '', stderr: '', code: 0 };
    if (hit.throw) throw hit.throw;
    return { stdout: hit.stdout ?? '', stderr: hit.stderr ?? '', code: hit.code ?? 0 };
  }

  pushDmesg(line) {
    this.dmesg.push(line);
  }

  pushJournal(line) {
    this.journal.push(line);
  }
}

export function loadFixtureFromObject(obj) {
  return new MockKernelInterface(obj);
}

export default RealKernelInterface;