// Etc config free functions (complexity split).
// /etc/ configuration mirror, sysctl/modprobe sync, drop-in manager, initramfs advisor.
import fs from 'fs/promises';
import path from 'path';
import os from 'os';
import { execFileAsync } from '../exec.js';
import { safeJsonParseObject } from '../safe-json.js';
import { sanitizeErrorMessage } from '../safe-error.js';
import type { PrivilegedCommandRunner } from './privileged-file-write.js';
import {
  parseSysctlFile,
  mergeSysctlSources,
  parseModprobeFile,
  parseDracutConf,
  recommendDracutOptimizations,
  parseInitramfsModules,
} from '../monitoring/config-intelligence.js';

const REPO_DIR = path.join(os.homedir(), '.config', 'performance-mode-manager', 'etc-config-repo');

const ETC_ALLOWLIST_PREFIXES = [
  '/etc/systemd/system/',
  '/etc/sysctl.d/',
  '/etc/sysctl.conf',
  '/etc/modprobe.d/',
  '/etc/dracut.conf.d/',
  '/etc/dracut.conf',
  '/etc/initramfs-tools/modules',
  '/etc/initramfs-tools/initramfs.conf',
  '/etc/default/grub',
  '/etc/kernel/cmdline',
  '/etc/cron.d/',
];

export function isAllowlistedEtc(filePath: string): boolean {
  return ETC_ALLOWLIST_PREFIXES.some(prefix => filePath === prefix.replace(/\/$/, '') || filePath.startsWith(prefix));
}

export async function loadDracutDirectives(): Promise<ReturnType<typeof parseDracutConf>> {
  let directives: ReturnType<typeof parseDracutConf> = {};
  try {
    directives = parseDracutConf(await fs.readFile('/etc/dracut.conf', 'utf8'));
  } catch {
    // default
  }
  try {
    const names = await fs.readdir('/etc/dracut.conf.d');
    for (const name of names) {
      Object.assign(directives, parseDracutConf(await fs.readFile(path.join('/etc/dracut.conf.d', name), 'utf8')));
    }
  } catch {
    // no drop-ins
  }
  return directives;
}

export async function getInitramfsAdvisorImpl() {
  const timestamp = Date.now();
  const isFedora = await fs.readFile('/etc/os-release', 'utf8').then(t => /ID=fedora/i.test(t)).catch(() => false);
  if (isFedora) {
    const directives = await loadDracutDirectives();
    return {
      timestamp,
      backend: 'dracut' as const,
      directives,
      suggestions: recommendDracutOptimizations(directives, { hasSingleRootFs: true, rotationalDisks: 0 }),
    };
  }
  let modules: string[] = [];
  try {
    modules = parseInitramfsModules(await fs.readFile('/etc/initramfs-tools/modules', 'utf8'));
  } catch {
    modules = [];
  }
  return {
    timestamp,
    backend: 'initramfs-tools' as const,
    modules: modules.slice(0, 40),
    suggestions: [
      { key: 'MODULES', value: 'dep', reason: 'Use dep mode to include only modules required by local storage.' },
    ],
  };
}

export interface EtcConfigSnapshotHost {
  getSysctlUnified(keys: readonly string[]): Promise<unknown>;
  getModprobeEntries(): Promise<unknown>;
  getInitramfsAdvisor(): Promise<unknown>;
}

export async function getConfigManagementSnapshotImpl(service: EtcConfigSnapshotHost) {
  const [sysctl, modprobe, initramfs, manifest] = await Promise.all([
    service.getSysctlUnified(['vm.swappiness', 'net.core.rmem_max', 'kernel.pid_max']),
    service.getModprobeEntries(),
    service.getInitramfsAdvisor(),
    fs.readFile(path.join(REPO_DIR, 'manifest.json'), 'utf8')
      .then(text => safeJsonParseObject(text, null, { label: 'etc-config manifest' }))
      .catch(() => null),
  ]);
  return {
    timestamp: Date.now(),
    repoDir: REPO_DIR,
    lastManifest: manifest,
    sysctl,
    modprobe,
    initramfs,
  };
}

