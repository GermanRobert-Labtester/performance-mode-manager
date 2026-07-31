import { commandAvailable, execFileAsync } from '../exec.js';
import {
  analyzeRpmHealth,
  parseRpmCheckDeps,
  parseRpmVaLine,
  type RpmVerificationRow,
} from './rpm-health-intelligence.js';

export class RpmHealthService {
  async getSnapshot({
    verifyPackages = null,
  }: { verifyPackages?: readonly string[] | null } = {}) {
    const timestamp = Date.now();
    if (!await commandAvailable('rpm')) {
      return { timestamp, available: false, reason: 'rpm not found (non-RPM distro)' };
    }

    const vaLines: Array<RpmVerificationRow & { package: string }> = [];
    const packages = verifyPackages ?? ['bash', 'glibc', 'systemd', 'kernel-core', 'dnf'];
    for (const pkg of packages) {
      try {
        const { stdout } = await execFileAsync('rpm', ['-Va', pkg], { timeout: 60_000 });
        for (const line of stdout.split('\n')) {
          const parsed = parseRpmVaLine(line);
          if (parsed) vaLines.push({ ...parsed, package: pkg });
        }
      } catch {
        // package may not be installed
      }
    }

    let brokenDeps: string[] = [];
    try {
      const { stdout, stderr } = await execFileAsync('dnf', ['check', '--quiet'], { timeout: 120_000 });
      brokenDeps = parseRpmCheckDeps(`${stdout}\n${stderr}`);
    } catch (error) {
      const stdout = typeof error === 'object' && error !== null
        ? Reflect.get(error, 'stdout')
        : undefined;
      if (stdout) brokenDeps = parseRpmCheckDeps(stdout);
    }

    let orphanCount = 0;
    try {
      const { stdout } = await execFileAsync('dnf', ['repoquery', '--installed', '--qf', '%{name}', '--whatrequires', 'nothing'], { timeout: 30_000 });
      orphanCount = stdout.split('\n').filter(Boolean).length;
    } catch {
      // repoquery may fail without repos
    }

    const analysis = analyzeRpmHealth({ vaLines, brokenDeps, orphanCount });
    return {
      timestamp,
      available: true,
      vaLines: vaLines.slice(0, 50),
      brokenDeps: brokenDeps.slice(0, 20),
      orphanCount,
      analysis,
    };
  }
}

export default new RpmHealthService();
