// Pending package upgrade analysis and boot-impact prediction.
import { execFile } from 'child_process';
import { promisify } from 'util';
import { warn as logWarn } from '../log.js';
import { parseSystemdAnalyzeTime } from './boot-intelligence.js';
import {
  parseDnfUpdates,
  parseAptUpgradable,
  predictUpgradeBootImpact,
} from './package-upgrade-intelligence.js';

const execFileAsync = promisify(execFile);

async function commandAvailable(binary) {
  try {
    await execFileAsync('which', [binary], { timeout: 3000 });
    return true;
  } catch {
    return false;
  }
}

export class PackageUpgradeService {
  async detectPackageManager() {
    if (await commandAvailable('dnf')) return 'dnf';
    if (await commandAvailable('apt-get')) return 'apt';
    return null;
  }

  async listPendingUpdates() {
    const timestamp = Date.now();
    const manager = await this.detectPackageManager();
    if (!manager) return { timestamp, available: false, packages: [], manager: null };

    try {
      if (manager === 'dnf') {
        const { stdout, stderr } = await execFileAsync('dnf', ['check-update', '--refresh'], {
          timeout: 120_000,
          maxBuffer: 4 * 1024 * 1024,
        }).catch(err => {
          if (err.code === 100) return { stdout: err.stdout ?? '', stderr: err.stderr ?? '' };
          throw err;
        });
        const packages = parseDnfUpdates(`${stdout}\n${stderr}`);
        return { timestamp, available: true, manager, packages };
      }
      const { stdout } = await execFileAsync('apt-get', ['-s', 'upgrade'], {
        timeout: 120_000,
        maxBuffer: 4 * 1024 * 1024,
      });
      const packages = parseAptUpgradable(stdout);
      return { timestamp, available: true, manager, packages };
    } catch (error) {
      logWarn('pending updates check failed:', error?.message || error);
      return { timestamp, available: true, manager, packages: [], error: error?.message || String(error) };
    }
  }

  async predictBootImpact() {
    const timestamp = Date.now();
    const [pending, bootAnalyze] = await Promise.all([
      this.listPendingUpdates(),
      execFileAsync('systemd-analyze', ['time'], { timeout: 8000 }).catch(() => ({ stdout: '' })),
    ]);
    const boot = parseSystemdAnalyzeTime(bootAnalyze.stdout ?? '');
    const prediction = predictUpgradeBootImpact(pending.packages, { currentBootSec: boot.totalSec });
    return {
      timestamp,
      pending,
      bootBaselineSec: boot.totalSec,
      prediction,
    };
  }

  async diffSystemdPackageFiles(authSession, packageName = 'systemd') {
    if (!authSession) return { success: false, error: 'Authentication required' };
    const manager = await this.detectPackageManager();
    if (manager === 'dnf') {
      return authSession.runPrivileged('rpm', ['-V', packageName]);
    }
    if (manager === 'apt') {
      return authSession.runPrivileged('dpkg', ['-V', packageName]);
    }
    return { success: false, error: 'Unsupported package manager' };
  }
}

export default new PackageUpgradeService();