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
import {
  isAllowlistedEtc, loadDracutDirectives, getInitramfsAdvisorImpl, getConfigManagementSnapshotImpl,
} from './etc-config-helpers.js';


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

export class EtcConfigService {
  async collectAllowlistedFiles() {
    const files = [];
    for (const prefix of ETC_ALLOWLIST_PREFIXES) {
      try {
        const stat = await fs.stat(prefix.endsWith('/') ? prefix.slice(0, -1) : prefix);
        if (stat.isFile()) {
          files.push(prefix.endsWith('/') ? prefix.slice(0, -1) : prefix);
        } else if (stat.isDirectory()) {
          const names = await fs.readdir(prefix);
          for (const name of names) files.push(path.join(prefix, name));
        }
      } catch {
        // unreadable without root
      }
    }
    return files.filter(isAllowlistedEtc);
  }

  async mirrorEtcSnapshot(label = 'manual') {
    const timestamp = Date.now();
    const sources = await this.collectAllowlistedFiles();
    const copied = [];
    for (const src of sources) {
      const rel = src.replace(/^\//, '');
      const dest = path.join(REPO_DIR, rel);
      try {
        await fs.mkdir(path.dirname(dest), { recursive: true });
        const content = await fs.readFile(src);
        await fs.writeFile(dest, content);
        copied.push(rel);
      } catch {
        // skip unreadable
      }
    }
    const manifest = { label, timestamp, files: copied };
    await fs.mkdir(REPO_DIR, { recursive: true });
    await fs.writeFile(path.join(REPO_DIR, 'manifest.json'), JSON.stringify(manifest, null, 2));
    return { timestamp, label, copied: copied.length, repoDir: REPO_DIR };
  }

  /** @param {import('./sensitive-auth.js').SensitiveAuthSession | null} authSession */
  async commitEtcSnapshot(label = 'manual', authSession: PrivilegedCommandRunner | null = null) {
    let mirror = await this.mirrorEtcSnapshot(label);
    if (mirror.copied === 0 && authSession) {
      const script = [
        `mkdir -p '${REPO_DIR}'`,
        ...ETC_ALLOWLIST_PREFIXES.map(p => `cp -a --parents ${p.replace(/\/$/, '')} '${REPO_DIR}/' 2>/dev/null || true`),
      ].join(' && ');
      await authSession.runPrivileged('bash', ['-c', script]);
      mirror = await this.mirrorEtcSnapshot(label);
    }
    try {
      await execFileAsync('git', ['-C', REPO_DIR, 'init'], { timeout: 5000 }).catch(() => {});
      await execFileAsync('git', ['-C', REPO_DIR, 'add', '-A'], { timeout: 10_000 });
      await execFileAsync('git', ['-C', REPO_DIR, 'config', 'user.email', 'pmm@local'], { timeout: 3000 }).catch(() => {});
      await execFileAsync('git', ['-C', REPO_DIR, 'config', 'user.name', 'Performance Mode Manager'], { timeout: 3000 }).catch(() => {});
      const { stdout } = await execFileAsync('git', ['-C', REPO_DIR, 'commit', '-m', `${label} @ ${new Date().toISOString()}`], { timeout: 10_000 });
      return { success: true, ...mirror, commit: stdout.trim() };
    } catch (error) {
      const message = sanitizeErrorMessage(error);
      if (/nothing to commit/i.test(message)) {
        return { success: true, ...mirror, commit: 'nothing to commit' };
      }
      return { success: false, error: message, ...mirror };
    }
  }

  async listDropIns(serviceUnit: unknown) {
    if (typeof serviceUnit !== 'string' || !/^[a-zA-Z0-9@._-]+\.(service|timer|socket)$/.test(serviceUnit)) {
      return { dropIns: [], error: 'Invalid unit' };
    }
    const dir = path.join('/etc/systemd/system', `${serviceUnit}.d`);
    const dropIns = [];
    try {
      const names = await fs.readdir(dir);
      for (const name of names) {
        if (!name.endsWith('.conf')) continue;
        const filePath = path.join(dir, name);
        const content = await fs.readFile(filePath, 'utf8');
        dropIns.push({ name, path: filePath, content });
      }
    } catch {
      // no drop-ins
    }
    return { unit: serviceUnit, dropIns };
  }

  async getSysctlUnified(sampleKeys: readonly string[] = []) {
    const fileEntries: ReturnType<typeof parseSysctlFile> = [];
    const paths = await this.collectAllowlistedFiles();
    for (const p of paths) {
      if (!/sysctl/.test(p)) continue;
      try {
        const text = await fs.readFile(p, 'utf8');
        fileEntries.push(...parseSysctlFile(text, p));
      } catch {
        // skip
      }
    }
    const runtime: Record<string, string> = {};
    for (const key of sampleKeys.slice(0, 40)) {
      if (!/^[\w./-]+$/.test(key)) continue;
      try {
        const procPath = `/proc/sys/${key.replace(/\./g, '/')}`;
        runtime[key] = (await fs.readFile(procPath, 'utf8')).trim();
      } catch {
        // unreadable
      }
    }
    return mergeSysctlSources(fileEntries, runtime);
  }

  async getModprobeEntries() {
    const entries: ReturnType<typeof parseModprobeFile> = [];
    for (const p of await this.collectAllowlistedFiles()) {
      if (!p.includes('/modprobe.d/')) continue;
      try {
        entries.push(...parseModprobeFile(await fs.readFile(p, 'utf8'), p));
      } catch {
        // skip
      }
    }
    return entries;
  }

  async getInitramfsAdvisor() {
    return getInitramfsAdvisorImpl();
  }

  async getConfigManagementSnapshot() {
    return getConfigManagementSnapshotImpl(this);
  }
}

export default new EtcConfigService();
