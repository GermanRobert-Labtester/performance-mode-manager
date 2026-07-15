// /etc/ configuration mirror, sysctl/modprobe sync, drop-in manager, initramfs advisor.
import fs from 'fs/promises';
import path from 'path';
import os from 'os';
import { execFile } from 'child_process';
import { promisify } from 'util';
import {
  parseSysctlFile,
  mergeSysctlSources,
  parseModprobeFile,
  parseDracutConf,
  recommendDracutOptimizations,
  parseInitramfsModules,
} from '../monitoring/config-intelligence.js';

const execFileAsync = promisify(execFile);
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

function isAllowlistedEtc(filePath) {
  return ETC_ALLOWLIST_PREFIXES.some(prefix => filePath === prefix.replace(/\/$/, '') || filePath.startsWith(prefix));
}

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

  async commitEtcSnapshot(label = 'manual', authSession = null) {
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
      if (/nothing to commit/i.test(error?.stderr || error?.message || '')) {
        return { success: true, ...mirror, commit: 'nothing to commit' };
      }
      return { success: false, error: error?.message || String(error), ...mirror };
    }
  }

  async listDropIns(serviceUnit) {
    if (!/^[a-zA-Z0-9@._-]+\.(service|timer|socket)$/.test(serviceUnit ?? '')) {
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

  async getSysctlUnified(sampleKeys = []) {
    const fileEntries = [];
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
    const runtime = {};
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
    const entries = [];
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
    const timestamp = Date.now();
    const isFedora = await fs.readFile('/etc/os-release', 'utf8').then(t => /ID=fedora/i.test(t)).catch(() => false);
    if (isFedora) {
      let directives = {};
      try {
        const text = await fs.readFile('/etc/dracut.conf', 'utf8');
        directives = parseDracutConf(text);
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
      return {
        timestamp,
        backend: 'dracut',
        directives,
        suggestions: recommendDracutOptimizations(directives, { hasSingleRootFs: true, rotationalDisks: 0 }),
      };
    }
    let modules = [];
    try {
      modules = parseInitramfsModules(await fs.readFile('/etc/initramfs-tools/modules', 'utf8'));
    } catch {
      modules = [];
    }
    return {
      timestamp,
      backend: 'initramfs-tools',
      modules: modules.slice(0, 40),
      suggestions: [
        { key: 'MODULES', value: 'dep', reason: 'Use dep mode to include only modules required by local storage.' },
      ],
    };
  }

  async getConfigManagementSnapshot() {
    const [sysctl, modprobe, initramfs, manifest] = await Promise.all([
      this.getSysctlUnified(['vm.swappiness', 'net.core.rmem_max', 'kernel.pid_max']),
      this.getModprobeEntries(),
      this.getInitramfsAdvisor(),
      fs.readFile(path.join(REPO_DIR, 'manifest.json'), 'utf8').then(t => JSON.parse(t)).catch(() => null),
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
}

export default new EtcConfigService();