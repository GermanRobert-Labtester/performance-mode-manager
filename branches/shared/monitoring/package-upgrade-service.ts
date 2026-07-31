// Pending package upgrade analysis and boot-impact prediction.
import { commandAvailable, execFileAsync } from '../exec.js';
import type { ExecFileTextResult } from '../exec.js';
import { warn as logWarn } from '../log.js';
import { sanitizeErrorMessage } from '../safe-error.js';
import type { PrivilegedCommandRunner } from '../tuning/privileged-file-write.js';
import { parseSystemdAnalyzeTime } from './boot-intelligence.js';
import {
  parseDnfUpdates,
  parseAptUpgradable,
  predictUpgradeBootImpact,
  type PendingPackage,
} from './package-upgrade-intelligence.js';

export type PackageManager = 'dnf' | 'apt';

export interface PendingUpdatesSnapshot {
  timestamp: number;
  available: boolean;
  packages: PendingPackage[];
  manager: PackageManager | null;
  error?: string;
}

type ExecFileFn = typeof execFileAsync;

function property(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null ? Reflect.get(value, key) : undefined;
}

function dnfCheckUpdateOutput(error: unknown): ExecFileTextResult | null {
  if (Number(property(error, 'code')) !== 100) return null;
  const stdout = property(error, 'stdout');
  const stderr = property(error, 'stderr');
  return {
    stdout: typeof stdout === 'string' ? stdout : '',
    stderr: typeof stderr === 'string' ? stderr : '',
  };
}

function isPackageName(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9+_.:-]{0,127}$/.test(value);
}

export class PackageUpgradeService {
  constructor(private readonly execFn: ExecFileFn = execFileAsync) {}

  async detectPackageManager(): Promise<PackageManager | null> {
    if (await commandAvailable('dnf', this.execFn)) return 'dnf';
    if (await commandAvailable('apt-get', this.execFn)) return 'apt';
    return null;
  }

  async listPendingUpdates(): Promise<PendingUpdatesSnapshot> {
    const timestamp = Date.now();
    const manager = await this.detectPackageManager();
    if (!manager) return { timestamp, available: false, packages: [], manager: null };

    try {
      if (manager === 'dnf') {
        const { stdout, stderr } = await this.execFn('dnf', ['check-update', '--refresh'], {
          timeout: 120_000,
          maxBuffer: 4 * 1024 * 1024,
        }).catch((error: unknown) => {
          const output = dnfCheckUpdateOutput(error);
          if (output) return output;
          throw error;
        });
        const packages = parseDnfUpdates(`${stdout}\n${stderr}`);
        return { timestamp, available: true, manager, packages };
      }
      const { stdout } = await this.execFn('apt-get', ['-s', 'upgrade'], {
        timeout: 120_000,
        maxBuffer: 4 * 1024 * 1024,
      });
      const packages = parseAptUpgradable(stdout);
      return { timestamp, available: true, manager, packages };
    } catch (error) {
      const message = sanitizeErrorMessage(error);
      logWarn('pending updates check failed:', message);
      return { timestamp, available: true, manager, packages: [], error: message };
    }
  }

  async predictBootImpact() {
    const timestamp = Date.now();
    const [pending, bootAnalyze] = await Promise.all([
      this.listPendingUpdates(),
      this.execFn('systemd-analyze', ['time'], { timeout: 8000 })
        .catch((): ExecFileTextResult => ({ stdout: '', stderr: '' })),
    ]);
    const boot = parseSystemdAnalyzeTime(bootAnalyze.stdout);
    const prediction = predictUpgradeBootImpact(pending.packages, { currentBootSec: boot.totalSec });
    return {
      timestamp,
      pending,
      bootBaselineSec: boot.totalSec,
      prediction,
    };
  }

  async diffSystemdPackageFiles(
    authSession: PrivilegedCommandRunner | null,
    packageName: unknown = 'systemd',
  ) {
    if (!authSession) return { success: false, error: 'Authentication required' };
    if (!isPackageName(packageName)) return { success: false, error: 'Invalid package name' };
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
