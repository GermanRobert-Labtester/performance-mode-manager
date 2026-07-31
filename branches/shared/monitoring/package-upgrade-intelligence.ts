// Package upgrade boot-impact prediction for dnf and apt.

const KERNEL_PKG_PATTERNS = [/^(kernel|linux-image|linux-headers|linux-modules)/i];
const SYSTEMD_PKG_PATTERNS = [/^systemd($|[-.])/i, /^udev/i, /^libsystemd/i];
const INITRD_PKG_PATTERNS = [/^(dracut|initramfs-tools|mkinitcpio)/i, ...KERNEL_PKG_PATTERNS];
const GLIBC_PKG_PATTERNS = [/^(glibc|libc6)/i];

export interface PendingPackage {
  name: string;
  arch: string | null;
  current: string | null;
  pending: string;
  manager: 'dnf' | 'apt';
}

export interface PackageCandidate {
  name: string;
  arch?: string | null;
  current?: string | null;
  pending?: string;
  manager?: 'dnf' | 'apt';
}

export type PackageImpactCategory = 'kernel' | 'systemd' | 'initrd' | 'glibc' | 'general';
export type BootImpact = 'high' | 'medium' | 'low';

export interface PackageImpact {
  category: PackageImpactCategory;
  bootImpact: BootImpact;
  warnings: string[];
  initrdRegen?: boolean;
  unitFileDiffRecommended?: boolean;
}

export function parseDnfUpdates(text: unknown): PendingPackage[] {
  const packages: PendingPackage[] = [];
  for (const line of String(text ?? '').split('\n')) {
    const columns = line.trim().split(/\s+/);
    if (columns.length < 3 || columns.length > 4) continue;
    const [name, firstVersion, secondVersion] = columns;
    if (!name || !firstVersion || !secondVersion) continue;
    if (/^Last|^Upgraded|^Obsoleting|^Security:/i.test(name)) continue;
    const hasCurrentVersion = columns.length === 4;
    const archMatch = /\.([^.]+)$/.exec(name);
    packages.push({
      name,
      arch: archMatch?.[1] ?? null,
      current: hasCurrentVersion ? firstVersion : null,
      pending: hasCurrentVersion ? secondVersion : firstVersion,
      manager: 'dnf',
    });
  }
  return packages;
}

export function parseAptUpgradable(text: unknown): PendingPackage[] {
  const packages: PendingPackage[] = [];
  for (const line of String(text ?? '').split('\n')) {
    const match = /^(\S+)\/\S+\s+(\S+)\s+\S+\s+\[upgradable from:\s*(\S+)\]/.exec(line.trim());
    if (!match) continue;
    const [, name, pending, current] = match;
    if (!name || !current || !pending) continue;
    packages.push({
      name,
      arch: null,
      current,
      pending,
      manager: 'apt',
    });
  }
  return packages;
}

export function classifyPackageImpact(pkg: Pick<PackageCandidate, 'name'>): PackageImpact {
  const name = pkg.name ?? '';
  if (KERNEL_PKG_PATTERNS.some(p => p.test(name))) {
    return {
      category: 'kernel',
      bootImpact: 'high',
      warnings: [
        'New kernel package pending — initrd will be regenerated and bootloader entry added.',
        'First boot into the new kernel may change module load order and boot time.',
      ],
      initrdRegen: true,
    };
  }
  if (SYSTEMD_PKG_PATTERNS.some(p => p.test(name))) {
    return {
      category: 'systemd',
      bootImpact: 'medium',
      warnings: [
        'systemd package update — unit files or generator behavior may change.',
        'Review systemd-analyze blame after upgrade if boot time shifts.',
      ],
      unitFileDiffRecommended: true,
    };
  }
  if (INITRD_PKG_PATTERNS.some(p => p.test(name))) {
    return {
      category: 'initrd',
      bootImpact: 'medium',
      warnings: ['Initramfs tooling update — rebuild on next kernel install or dracut force.'],
      initrdRegen: true,
    };
  }
  if (GLIBC_PKG_PATTERNS.some(p => p.test(name))) {
    return {
      category: 'glibc',
      bootImpact: 'low',
      warnings: ['glibc update — most services pick this up on restart; reboot recommended for long-running daemons.'],
    };
  }
  return { category: 'general', bootImpact: 'low', warnings: [] };
}

export function predictUpgradeBootImpact(
  packages: readonly PackageCandidate[] = [],
  context: { currentBootSec?: number | null } = {},
) {
  const classified = packages.map(pkg => ({ ...pkg, impact: classifyPackageImpact(pkg) }));
  const kernelUpdates = classified.filter(p => p.impact.category === 'kernel');
  const systemdUpdates = classified.filter(p => p.impact.category === 'systemd');
  const highImpact = classified.filter(p => p.impact.bootImpact === 'high' || p.impact.bootImpact === 'medium');

  let estimatedBootDeltaSec = 0;
  if (kernelUpdates.length) estimatedBootDeltaSec += 3;
  if (systemdUpdates.length) estimatedBootDeltaSec += 1.5;
  if (context.currentBootSec != null && kernelUpdates.length) {
    estimatedBootDeltaSec += Math.min(8, context.currentBootSec * 0.05);
  }

  const warnings: string[] = [];
  if (kernelUpdates.length) {
    warnings.push(`${kernelUpdates.length} kernel package(s) pending — plan a reboot and capture a pre-update boot baseline.`);
  }
  if (systemdUpdates.length) {
    warnings.push(`${systemdUpdates.length} systemd-related package(s) — unit file diffs recommended before applying.`);
  }

  return {
    packageCount: packages.length,
    kernelUpdates,
    systemdUpdates,
    highImpact,
    estimatedBootDeltaSec,
    warnings,
    recommendations: [
      kernelUpdates.length ? 'Run pre-update validation snapshot before dnf upgrade.' : null,
      systemdUpdates.length ? 'Diff /usr/lib/systemd/system against vendor after upgrade.' : null,
      packages.length > 50 ? 'Large update batch — consider staging firmware and kernel updates separately.' : null,
    ].filter((recommendation): recommendation is string => recommendation !== null),
  };
}

export function diffSystemdUnitPaths(
  changedPaths: readonly string[] = [],
  installedRoot = '/usr/lib/systemd/system',
) {
  return changedPaths
    .filter(p => p.endsWith('.service') || p.endsWith('.target') || p.endsWith('.timer'))
    .map(p => {
      const unit = p.split('/').at(-1) ?? p;
      return { path: p, unit, installed: `${installedRoot}/${unit}` };
    });
}
