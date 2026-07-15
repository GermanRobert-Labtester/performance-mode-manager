// Detect/install/reinstall/remove optional runtime dependencies this app
// prefers but doesn't strictly require (currently just ksshaskpass, the
// graphical askpass helper SensitiveAuthSession prefers). Every mutating
// call goes through pkexec, not sudo+askpass — ksshaskpass may not exist
// yet, so the mechanism that installs it can't depend on it being present.
import { execFile } from 'child_process';
import { promisify } from 'util';
import fs from 'fs/promises';

const execFileAsync = promisify(execFile);

export const KNOWN_DEPENDENCIES = Object.freeze([
  {
    id: 'ksshaskpass',
    label: 'ksshaskpass',
    packageName: 'ksshaskpass',
    binaryPath: '/usr/bin/ksshaskpass',
    description: 'Graphical password prompt used by the Sensitive Action confirmation flow. ' +
      "Without it, that flow falls back to pkexec, which still works but can't skip the final gate's prompt."
  }
]);

async function pathExists(candidate) {
  try {
    await fs.access(candidate);
    return true;
  } catch {
    return false;
  }
}

export class DependencyService {
  async isDnfAvailable() {
    try {
      await execFileAsync('dnf', ['--version']);
      return true;
    } catch {
      return false;
    }
  }

  async checkDependency(id) {
    const dependency = KNOWN_DEPENDENCIES.find(d => d.id === id);
    if (!dependency) return { installed: false, supported: false };
    const installed = await pathExists(dependency.binaryPath);
    const supported = await this.isDnfAvailable();
    return { installed, supported };
  }

  async execPkexec(args) {
    return execFileAsync('pkexec', args);
  }

  async installDependency(id) {
    return this.runDnf(id, 'install');
  }

  async reinstallDependency(id) {
    return this.runDnf(id, 'reinstall');
  }

  async removeDependency(id) {
    return this.runDnf(id, 'remove');
  }

  async runDnf(id, action) {
    const dependency = KNOWN_DEPENDENCIES.find(d => d.id === id);
    if (!dependency) return { success: false, stdout: '', stderr: `Unknown dependency: ${id}` };
    if (!(await this.isDnfAvailable())) {
      return { success: false, stdout: '', stderr: 'dnf is not available on this system.' };
    }
    try {
      const { stdout, stderr } = await this.execPkexec(['dnf', action, '-y', dependency.packageName]);
      return { success: true, stdout, stderr };
    } catch (error) {
      return {
        success: false,
        stdout: error?.stdout ?? '',
        stderr: error?.stderr ?? error?.message ?? String(error)
      };
    }
  }
}

export const dependencyService = new DependencyService();
