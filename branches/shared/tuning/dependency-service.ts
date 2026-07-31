// Detect/install/reinstall/remove the optional tools in dependency-catalog.js.
//
// Every mutating call goes through pkexec, not sudo+askpass — ksshaskpass is
// itself one of the dependencies, so the mechanism that installs it cannot
// depend on it already being present.
//
// Supports dnf (Fedora) and apt-get (Debian). The package NAME differs between
// them for many tools ("lm_sensors" vs "lm-sensors"), which is why the catalogue
// maps per-manager rather than assuming the binary name is the package name.
//
// This service only ever installs entries marked `availability: 'repo'`. Base
// tools (systemd) are present by definition, and third-party tools (ryzenadj)
// are in neither distro's repos — offering an install that is guaranteed to fail
// just teaches users the button is broken, so those return the setupHint instead.

import { execFileAsync } from '../exec.js';
import { mapPool } from '../perf/async.js';
import {
  DEPENDENCY_CATALOG,
  dependencyById,
  packageFor,
  isRelevantFor
} from './dependency-catalog.js';
import type { DependencyEntry, PackageManager } from './dependency-catalog.js';
import { sanitizeErrorMessage } from '../safe-error.js';

// Re-exported under its historical name: this was the entire dependency list
// before the catalogue existed, and callers still import it.
export const KNOWN_DEPENDENCIES = DEPENDENCY_CATALOG;

// A plausible binary name. The value reaches execFile (never a shell), but a
// path- or shell-shaped name means the caller is confused, so refuse it rather
// than probe for it.
const BINARY_NAME = /^[a-zA-Z0-9][a-zA-Z0-9_.+-]*$/;

const PROBE_TIMEOUT_MS = 3000;
// 48 catalogue entries at once would fork 48 `which` processes on a machine the
// user is trying to keep responsive. Four at a time is plenty for a screen.
const PROBE_CONCURRENCY = 4;

// Directories a tool may live in that are not always on a desktop user's PATH.
// On Debian, /usr/sbin is root-only by default, so `which smartctl` fails for a
// normal user even though smartmontools is installed — checking these directly
// avoids telling the user to install something they already have.
const EXTRA_BIN_DIRS = ['/usr/sbin', '/sbin', '/usr/local/sbin', '/usr/local/bin'];

type PackageAction = 'install' | 'reinstall' | 'remove';
type PackageCommandBuilder = (packageName: string) => string[];

const MANAGER_COMMANDS: Readonly<Record<PackageManager, Readonly<Record<PackageAction, PackageCommandBuilder>>>> = Object.freeze({
  dnf: {
    install: pkg => ['dnf', 'install', '-y', pkg],
    reinstall: pkg => ['dnf', 'reinstall', '-y', pkg],
    remove: pkg => ['dnf', 'remove', '-y', pkg]
  },
  apt: {
    install: pkg => ['apt-get', 'install', '-y', pkg],
    // apt-get has no `reinstall` subcommand — it is a flag on install.
    reinstall: pkg => ['apt-get', 'install', '--reinstall', '-y', pkg],
    remove: pkg => ['apt-get', 'remove', '-y', pkg]
  }
});

const failure = (message: string) => ({ success: false, stdout: '', stderr: message });

function packageActionBlocked(dependency: DependencyEntry) {
  if (dependency.availability === 'base') {
    return failure(`${dependency.label} is part of the base system and is not managed here.`);
  }
  if (dependency.availability === 'thirdparty') {
    return failure(
      `${dependency.label} is not in the distribution repositories, so it cannot be installed from here. `
      + (dependency.setupHint ?? ''),
    );
  }
  return null;
}

async function executePackageAction(
  service: DependencyService,
  manager: PackageManager,
  packageName: string,
  action: PackageAction,
) {
  const args = MANAGER_COMMANDS[manager][action](packageName);
  try {
    const { stdout, stderr } = await service.execPkexec(args);
    return { success: true, stdout, stderr };
  } catch (error) {
    const stdout = typeof error === 'object' && error !== null && Reflect.get(error, 'stdout') != null
      ? String(Reflect.get(error, 'stdout'))
      : '';
    return { success: false, stdout, stderr: sanitizeErrorMessage(error) };
  }
}

export class DependencyService {
  /** @returns {Promise<boolean>} */
  async binaryExists(binary: unknown): Promise<boolean> {
    if (typeof binary !== 'string' || !BINARY_NAME.test(binary)) return false;
    try {
      await execFileAsync('which', [binary], { timeout: PROBE_TIMEOUT_MS });
      return true;
    } catch {
      // Fall through: `which` respects PATH, which may not include sbin.
    }
    for (const dir of EXTRA_BIN_DIRS) {
      try {
        await execFileAsync('test', ['-x', `${dir}/${binary}`], { timeout: PROBE_TIMEOUT_MS });
        return true;
      } catch {
        // Not here; try the next directory.
      }
    }
    return false;
  }

  /** @returns {Promise<'dnf' | 'apt' | null>} */
  async detectPackageManager() {
    if (await this.binaryExists('dnf')) return 'dnf';
    if (await this.binaryExists('apt-get')) return 'apt';
    return null;
  }

  // Retained for callers and tests that predate apt support.
  async isDnfAvailable() {
    return this.binaryExists('dnf');
  }

  /**
   * Can this dependency be installed by this app, on this machine, right now?
   * False for base tools, third-party tools, tools with no package for the
   * detected manager, and machines with no supported manager at all.
   */
  async isInstallable(dependency: DependencyEntry | null | undefined): Promise<boolean> {
    if (!dependency || dependency.availability !== 'repo') return false;
    const manager = await this.detectPackageManager();
    if (!manager) return false;
    return Boolean(packageFor(dependency, manager));
  }

  async checkDependency(id: unknown) {
    const dependency = dependencyById(id);
    if (!dependency) return { installed: false, supported: false };
    const [installed, supported] = await Promise.all([
      this.binaryExists(dependency.binary).catch(() => false),
      this.isInstallable(dependency).catch(() => false)
    ]);
    return { installed, supported };
  }

  /**
   * Status for the whole catalogue, for the Dependencies screen.
   * Carries the catalogue's own category/impact/setupHint so the frontends can
   * render "what is missing and what does it cost me" without re-importing the
   * catalogue and re-joining it by id.
   */
  async checkAll() {
    const manager = await this.detectPackageManager().catch(() => null);
    return mapPool(DEPENDENCY_CATALOG, async (dependency) => {
      const installed = await this.binaryExists(dependency.binary).catch(() => false);
      const supported = dependency.availability === 'repo'
        && Boolean(manager)
        && Boolean(packageFor(dependency, manager));
      return {
        id: dependency.id,
        binary: dependency.binary,
        label: dependency.label,
        category: dependency.category,
        availability: dependency.availability,
        impact: dependency.impact,
        setupHint: dependency.setupHint ?? null,
        packageName: manager ? packageFor(dependency, manager) : null,
        // Irrelevant entries are the other distro's tools. Reporting apt-get as
        // "missing" on Fedora is noise, so the frontends hide these rather than
        // presenting them as something to fix.
        relevant: isRelevantFor(dependency, manager),
        installed,
        supported
      };
    }, { concurrency: PROBE_CONCURRENCY });
  }

  async execPkexec(args: readonly string[]) {
    // No timeout: this path pops a polkit prompt and then runs a full package
    // transaction — either can legitimately take far longer than the shared exec
    // wrapper's 8s default, and killing dnf mid-transaction is unsafe.
    return execFileAsync('pkexec', args, { timeout: 0 });
  }

  async installDependency(id: unknown) {
    return this.runPackageAction(id, 'install');
  }

  async reinstallDependency(id: unknown) {
    return this.runPackageAction(id, 'reinstall');
  }

  async removeDependency(id: unknown) {
    return this.runPackageAction(id, 'remove');
  }

  async runPackageAction(id: unknown, action: PackageAction) {
    const dependency = dependencyById(id);
    if (!dependency) return failure(`Unknown dependency: ${id}`);

    const blocked = packageActionBlocked(dependency);
    if (blocked) return blocked;

    const manager = await this.detectPackageManager();
    if (!manager) {
      return failure('No supported package manager found (looked for dnf and apt-get).');
    }

    const packageName = packageFor(dependency, manager);
    if (!packageName) {
      return failure(`${dependency.label} has no ${manager} package on this distribution.`);
    }

    return executePackageAction(this, manager, packageName, action);
  }

}

export const dependencyService = new DependencyService();
