// Distro detection, package manager mapping, and path conventions.

import fs from 'fs/promises';
import path from 'path';
import { cmd } from './helpers.js';

const DISTRO_PATHS = Object.freeze({
  fedora: {
    osRelease: '/etc/fedora-release',
    configRoot: '/etc',
    packageDb: '/var/lib/rpm',
    pkgManager: 'dnf',
  },
  debian: {
    osRelease: '/etc/debian_version',
    configRoot: '/etc',
    packageDb: '/var/lib/dpkg',
    pkgManager: 'apt',
  },
  arch: {
    osRelease: '/etc/arch-release',
    configRoot: '/etc',
    packageDb: '/var/lib/pacman',
    pkgManager: 'pacman',
  },
});

export const PACKAGE_MANAGERS = Object.freeze(['dnf', 'apt', 'pacman', 'zypper', 'unknown']);

export function detectDistroFromOsRelease(text = '') {
  const id = /^(?:ID|ID_LIKE)=(.+)$/m.exec(text)?.[1]?.replace(/"/g, '').trim().toLowerCase() ?? '';
  if (id.includes('fedora') || id === 'rhel' || id === 'centos') return 'fedora';
  if (id.includes('debian') || id.includes('ubuntu') || id === 'linuxmint') return 'debian';
  if (id.includes('arch') || id === 'manjaro') return 'arch';
  return id || 'unknown';
}

export function resolvePackageManager(distro) {
  const map = { fedora: 'dnf', debian: 'apt', arch: 'pacman' };
  return map[distro] ?? 'unknown';
}

export function pathsForDistro(distro) {
  return DISTRO_PATHS[distro] ?? {
    osRelease: '/etc/os-release',
    configRoot: '/etc',
    packageDb: null,
    pkgManager: resolvePackageManager(distro),
  };
}

export async function readOsRelease() {
  try {
    return await fs.readFile('/etc/os-release', 'utf8');
  } catch {
    return null;
  }
}

export async function detectDistro() {
  const osRelease = await readOsRelease();
  const distro = detectDistroFromOsRelease(osRelease ?? '');
  const pkgManager = resolvePackageManager(distro);
  const paths = pathsForDistro(distro);
  const version = osRelease
    ? /VERSION_ID="?([^"\n]+)"?/.exec(osRelease)?.[1]?.trim() ?? null
    : null;
  const pretty = osRelease
    ? /PRETTY_NAME="([^"]+)"/.exec(osRelease)?.[1] ?? null
    : null;
  return {
    distro,
    pkgManager,
    version,
    prettyName: pretty,
    paths,
    osRelease: osRelease?.trim().slice(0, 400) ?? null,
  };
}

export async function whichPackageManager() {
  const info = await detectDistro();
  if (info.pkgManager === 'dnf') {
    const out = await cmd('which', ['dnf']);
    return out ? 'dnf' : 'unknown';
  }
  if (info.pkgManager === 'apt') {
    const out = await cmd('which', ['apt']);
    return out ? 'apt' : 'unknown';
  }
  if (info.pkgManager === 'pacman') {
    const out = await cmd('which', ['pacman']);
    return out ? 'pacman' : 'unknown';
  }
  return info.pkgManager;
}

export function etcPathFor(distro, relative = '') {
  const root = pathsForDistro(distro).configRoot ?? '/etc';
  return path.posix.join(root, relative);
}