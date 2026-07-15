// System health snapshot: DNS cache, journal, USB, coredumps, SMART, packages, env, locale, timers, dmesg.
import { execFile } from 'child_process';
import { promisify } from 'util';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import cronMigration from '../tuning/cron-migration-service.js';
import systemdAdmin from './systemd-admin-service.js';
import {
  parseResolvectlStatistics,
  parseJournalDiskUsage,
  parseJournaldConf,
  parseLsusbDevices,
  classifyUsbAutosuspend,
  parseCoredumpList,
  parseCoredumpConf,
  parseSmartctlSummary,
  parseNvmeSmartLog,
  parsePackageCacheBreakdown,
  parseLogrotateFile,
  parseEnvironmentLine,
  parseLocalectlStatus,
  parseTimedatectlStatus,
  parseResolvedConf,
  parseFlatpakOverrides,
  analyzeCacheDirectory,
  buildTimerGanttSlots,
  analyzeServiceRestartPolicy,
  categorizeKernelMessages,
  detectDeepMetricsTooling,
  buildMotdHealthScript,
} from './system-health-intelligence.js';
import { buildPsiMotdLine } from './psi-intelligence.js';
import psiService from './psi-service.js';
const execFileAsync = promisify(execFile);
const HOME = os.homedir();

async function commandAvailable(binary) {
  try {
    await execFileAsync('which', [binary], { timeout: 3000 });
    return true;
  } catch {
    return false;
  }
}

async function runCmd(binary, args, timeout = 15_000) {
  const { stdout, stderr } = await execFileAsync(binary, args, {
    timeout,
    maxBuffer: 8 * 1024 * 1024,
    encoding: 'utf8',
  });
  return `${stdout}\n${stderr}`;
}

async function dirSizeBytes(dirPath, maxDepth = 2) {
  let total = 0;
  try {
    const entries = await fs.readdir(dirPath, { withFileTypes: true });
    for (const ent of entries) {
      const full = path.join(dirPath, ent.name);
      try {
        if (ent.isFile()) {
          const st = await fs.stat(full);
          total += st.size;
        } else if (ent.isDirectory() && maxDepth > 0) {
          total += await dirSizeBytes(full, maxDepth - 1);
        }
      } catch {
        // skip inaccessible
      }
    }
  } catch {
    return null;
  }
  return total;
}

export class SystemHealthService {
  async getDnsCacheStats() {
    const timestamp = Date.now();
    if (!await commandAvailable('resolvectl')) {
      return { timestamp, available: false };
    }
    try {
      const text = await runCmd('resolvectl', ['statistics'], 8000);
      const stats = parseResolvectlStatistics(text);
      return { timestamp, available: true, ...stats };
    } catch (error) {
      return { timestamp, available: true, error: error?.message || String(error) };
    }
  }

  async getJournalUsage() {
    const timestamp = Date.now();
    const confText = await fs.readFile('/etc/systemd/journald.conf', 'utf8').catch(() => '');
    const conf = parseJournaldConf(confText);
    try {
      const text = await runCmd('journalctl', ['--disk-usage'], 10_000);
      const usage = parseJournalDiskUsage(text);
      return { timestamp, ...usage, conf };
    } catch (error) {
      return { timestamp, bytes: null, human: null, level: 'info', conf, error: error?.message };
    }
  }

  async getUsbAutosuspend() {
    const timestamp = Date.now();
    let lsusb = [];
    try {
      const text = await runCmd('lsusb', [], 8000);
      lsusb = parseLsusbDevices(text);
    } catch {
      lsusb = [];
    }
    const devices = [];
    try {
      const names = await fs.readdir('/sys/bus/usb/devices');
      for (const name of names) {
        if (!/^\d+-\d/.test(name) && !/^usb\d+$/.test(name)) continue;
        const base = `/sys/bus/usb/devices/${name}`;
        const [control, product, manufacturer] = await Promise.all([
          fs.readFile(`${base}/power/control`, 'utf8').catch(() => null),
          fs.readFile(`${base}/product`, 'utf8').catch(() => null),
          fs.readFile(`${base}/manufacturer`, 'utf8').catch(() => null),
        ]);
        if (!control && !product) continue;
        const autosuspend = classifyUsbAutosuspend(control);
        devices.push({
          sysfsName: name,
          path: `${base}/power/control`,
          product: product?.trim() ?? null,
          manufacturer: manufacturer?.trim() ?? null,
          control: control?.trim() ?? null,
          ...autosuspend,
        });
      }
    } catch {
      // sysfs unreadable
    }
    return { timestamp, lsusb, devices: devices.slice(0, 40) };
  }

  async getCoredumpUsage() {
    const timestamp = Date.now();
    const confText = await fs.readFile('/etc/systemd/coredump.conf', 'utf8').catch(() => '');
    const conf = parseCoredumpConf(confText);
    let list = { count: 0, entries: [] };
    let bytes = null;
    try {
      const text = await runCmd('coredumpctl', ['list', '--no-pager'], 12_000);
      list = parseCoredumpList(text);
    } catch {
      // may need root
    }
    bytes = await dirSizeBytes('/var/lib/systemd/coredump', 1);
    return { timestamp, conf, ...list, bytes };
  }

  async getSmartHealth() {
    const timestamp = Date.now();
    const devices = [];
    if (await commandAvailable('smartctl')) {
      try {
        const names = await fs.readdir('/sys/block');
        for (const name of names) {
          if (/^(loop|ram|zram|dm-)/.test(name)) continue;
          const dev = `/dev/${name}`;
          try {
            const text = await runCmd('smartctl', ['-a', dev], 20_000);
            const summary = parseSmartctlSummary(text);
            devices.push({ device: dev, type: 'smartctl', ...summary });
          } catch {
            // skip inaccessible
          }
        }
      } catch {
        // no block
      }
    }
    if (await commandAvailable('nvme')) {
      for (let i = 0; i < 4; i += 1) {
        const dev = `/dev/nvme${i}`;
        try {
          const text = await runCmd('nvme', ['smart-log', dev], 12_000);
          const summary = parseNvmeSmartLog(text);
          devices.push({ device: dev, type: 'nvme', ...summary });
        } catch {
          break;
        }
      }
    }
    return { timestamp, available: devices.length > 0, devices };
  }

  async getPackageCacheAnalyzer() {
    const timestamp = Date.now();
    const rows = [];
    const dnfCache = await dirSizeBytes('/var/cache/dnf', 1);
    if (dnfCache != null) rows.push({ category: 'dnf', path: '/var/cache/dnf', bytes: dnfCache });
    const pipCache = await dirSizeBytes(path.join(HOME, '.cache/pip'), 2);
    if (pipCache != null) rows.push({ category: 'pip', path: '~/.cache/pip', bytes: pipCache });
    const npmCache = await dirSizeBytes(path.join(HOME, '.npm'), 2);
    if (npmCache != null) rows.push({ category: 'npm', path: '~/.npm', bytes: npmCache });
    let flatpakUnused = 0;
    if (await commandAvailable('flatpak')) {
      try {
        const text = await runCmd('flatpak', ['list', '--unused', '--columns=application'], 15_000);
        flatpakUnused = text.trim().split('\n').filter(l => l.trim()).length;
        rows.push({ category: 'flatpak-unused', path: 'flatpak', bytes: null, count: flatpakUnused });
      } catch {
        // flatpak unavailable
      }
    }
    let oldKernels = 0;
    if (await commandAvailable('dnf')) {
      try {
        const text = await runCmd('dnf', ['repoquery', '--installonly', '--latest-limit=-1', '-q'], 25_000);
        oldKernels = text.trim().split('\n').filter(Boolean).length;
        rows.push({ category: 'old-kernels', path: 'rpm', bytes: null, count: oldKernels });
      } catch {
        // dnf query failed
      }
    }
    return { timestamp, ...parsePackageCacheBreakdown(rows) };
  }

  async getLogrotateInspector() {
    const timestamp = Date.now();
    const configs = [];
    try {
      const names = await fs.readdir('/etc/logrotate.d');
      for (const name of names) {
        const text = await fs.readFile(`/etc/logrotate.d/${name}`, 'utf8').catch(() => '');
        if (text) configs.push(parseLogrotateFile(name, text));
      }
    } catch {
      // no logrotate.d
    }
    const flagged = configs.filter(c => c.issues.length > 0);
    return { timestamp, configs: configs.slice(0, 60), flagged };
  }

  async getCronHealth() {
    const cron = await cronMigration.scanCronEntries();
    return {
      timestamp: Date.now(),
      count: cron.count,
      entries: cron.entries.slice(0, 40),
      note: 'Last-run status requires journal correlation — review failed units manually.',
    };
  }

  async getEnvironmentInspector() {
    const timestamp = Date.now();
    const vars = [];
    const sources = [
      { path: '/etc/environment', level: 'system' },
      ...((await fs.readdir('/etc/profile.d').catch(() => []))
        .filter(n => n.endsWith('.sh'))
        .map(n => ({ path: `/etc/profile.d/${n}`, level: 'system' }))),
      { path: path.join(HOME, '.bashrc'), level: 'user' },
      { path: path.join(HOME, '.profile'), level: 'user' },
      { path: path.join(HOME, '.bash_profile'), level: 'user' },
      { path: path.join(HOME, '.zshrc'), level: 'user' },
    ];
    for (const src of sources) {
      const text = await fs.readFile(src.path, 'utf8').catch(() => null);
      if (!text) continue;
      for (const line of text.split('\n')) {
        const row = parseEnvironmentLine(line, src.path);
        if (row) vars.push({ ...row, level: src.level });
      }
    }
    const waylandHints = [];
    if (!vars.some(v => v.name === 'MOZ_ENABLE_WAYLAND')) {
      waylandHints.push('MOZ_ENABLE_WAYLAND=1 not set — Firefox may use XWayland.');
    }
    if (!vars.some(v => v.name === 'QT_QPA_PLATFORM')) {
      waylandHints.push('QT_QPA_PLATFORM=wayland not set — Qt apps may default to xcb.');
    }
    return { timestamp, vars: vars.slice(0, 80), waylandHints };
  }

  async getLocaleTimezone() {
    const timestamp = Date.now();
    let locale = {};
    let time = {};
    if (await commandAvailable('localectl')) {
      try {
        locale = parseLocalectlStatus(await runCmd('localectl', ['status'], 5000));
      } catch {
        locale = {};
      }
    }
    if (await commandAvailable('timedatectl')) {
      try {
        time = parseTimedatectlStatus(await runCmd('timedatectl', ['status'], 5000));
      } catch {
        time = {};
      }
    }
    const localeConf = await fs.readFile('/etc/locale.conf', 'utf8').catch(() => '');
    const lang = /LANG=(\S+)/.exec(localeConf)?.[1] ?? locale.lang;
    const issues = [...(time.issues ?? [])];
    if (!lang) issues.push('LANG not configured in locale.conf.');
    return { timestamp, locale: { ...locale, lang }, time, issues };
  }

  async getDnsOverTlsWizard() {
    const timestamp = Date.now();
    const confText = await fs.readFile('/etc/systemd/resolved.conf', 'utf8').catch(() => '');
    const parsed = parseResolvedConf(confText);
    return { timestamp, ...parsed, providers: ['cloudflare', 'quad9', 'google'] };
  }

  async getSandboxAudit() {
    const timestamp = Date.now();
    const apps = [];
    if (!await commandAvailable('flatpak')) {
      return { timestamp, available: false, apps: [], note: 'Flatpak not installed — Firejail/bwrap tiers advisory only.' };
    }
    try {
      const text = await runCmd('flatpak', ['list', '--columns=application'], 10_000);
      const names = text.trim().split('\n').filter(Boolean).slice(0, 12);
      for (const app of names) {
        let overrides = [];
        try {
          const ov = await runCmd('flatpak', ['override', '--show', app], 5000);
          overrides = parseFlatpakOverrides(ov);
        } catch {
          overrides = [];
        }
        apps.push({ app, overrides });
      }
    } catch {
      // flatpak list failed
    }
    return {
      timestamp,
      available: true,
      apps,
      note: 'Tier 2 Firejail and Tier 3 bwrap require manual profiles — audit Flatpak overrides here.',
    };
  }

  async getTempCacheAnalyzer() {
    const timestamp = Date.now();
    const targets = [
      { name: '/tmp', path: '/tmp' },
      { name: '/var/tmp', path: '/var/tmp' },
      { name: 'mozilla', path: path.join(HOME, '.cache/mozilla') },
      { name: 'thumbnails', path: path.join(HOME, '.cache/thumbnails') },
      { name: 'lutris', path: path.join(HOME, '.cache/lutris') },
    ];
    const dirs = [];
    for (const t of targets) {
      const bytes = await dirSizeBytes(t.path, 2);
      let mtimeMs = null;
      try {
        const st = await fs.stat(t.path);
        mtimeMs = st.mtimeMs;
      } catch {
        mtimeMs = null;
      }
      if (bytes != null) dirs.push(analyzeCacheDirectory(t.name, bytes, mtimeMs));
    }
    let tmpfs = false;
    try {
      const mounts = await fs.readFile('/proc/mounts', 'utf8');
      tmpfs = /^tmpfs\s+\/tmp\s/m.test(mounts);
    } catch {
      tmpfs = false;
    }
    return { timestamp, dirs, tmpOnTmpfs: tmpfs };
  }

  async getTimerGantt() {
    const timers = await systemdAdmin.getTimers();
    const gantt = buildTimerGanttSlots(timers.timers ?? []);
    const collisions = timers.optimization?.collisions ?? [];
    return { timestamp: Date.now(), gantt, collisions, rawCount: timers.timers?.length ?? 0 };
  }

  async getServiceRestartAudit(limit = 30) {
    const timestamp = Date.now();
    const audited = [];
    try {
      const text = await runCmd('systemctl', ['list-units', '--type=service', '--state=active', '--no-pager', '--plain'], 12_000);
      const units = text.trim().split('\n').slice(1)
        .map(l => l.trim().split(/\s+/)[0])
        .filter(u => u?.endsWith('.service'))
        .slice(0, limit);
      for (const unit of units) {
        try {
          const show = await runCmd('systemctl', ['show', unit, '--property=Restart,RestartSec,StartLimitBurst'], 5000);
          const props = {};
          for (const line of show.split('\n')) {
            const [k, v] = line.split('=');
            if (k && v != null) props[k.trim()] = v.trim();
          }
          audited.push(analyzeServiceRestartPolicy(unit, props));
        } catch {
          // skip unit
        }
      }
    } catch {
      // systemctl failed
    }
    const flagged = audited.filter(a => a.issues.length > 0);
    return { timestamp, audited, flagged };
  }

  async getKernelRingBuffer(limit = 40) {
    const timestamp = Date.now();
    try {
      const text = await runCmd('journalctl', ['-k', '-n', String(limit), '--no-pager', '-p', 'warning'], 12_000);
      const lines = text.trim().split('\n').filter(Boolean);
      return { timestamp, messages: categorizeKernelMessages(lines) };
    } catch (error) {
      return { timestamp, messages: [], error: error?.message };
    }
  }

  async getDeepMetricsStatus() {
    const [bpftrace, bcc, perf, kpatch] = await Promise.all([
      commandAvailable('bpftrace'),
      commandAvailable('bcc-tools') || commandAvailable('python3-bcc'),
      commandAvailable('perf'),
      commandAvailable('kpatch') || commandAvailable('kpatchctl'),
    ]);
    return { timestamp: Date.now(), ...detectDeepMetricsTooling({ bpftrace, bcc, perf, kpatch }) };
  }

  async getSystemHealthSnapshot() {
    const [
      dns, journal, usb, coredump, smart, packages, logrotate, cron,
      environment, locale, dot, sandbox, tempCache, timerGantt, restartAudit,
      kernelRing, deepMetrics,
    ] = await Promise.all([
      this.getDnsCacheStats(),
      this.getJournalUsage(),
      this.getUsbAutosuspend(),
      this.getCoredumpUsage(),
      this.getSmartHealth(),
      this.getPackageCacheAnalyzer(),
      this.getLogrotateInspector(),
      this.getCronHealth(),
      this.getEnvironmentInspector(),
      this.getLocaleTimezone(),
      this.getDnsOverTlsWizard(),
      this.getSandboxAudit(),
      this.getTempCacheAnalyzer(),
      this.getTimerGantt(),
      this.getServiceRestartAudit(),
      this.getKernelRingBuffer(),
      this.getDeepMetricsStatus(),
    ]);

    const alerts = [];
    if (dns.slow) alerts.push(`DNS cache hit rate ${dns.hitRatePct?.toFixed?.(1)}% (<50%)`);
    if (dns.multiUpstream) alerts.push('Multiple upstream DNS servers configured');
    if (journal.level === 'warning') alerts.push(`Journal usage ${journal.human} (warn threshold)`);
    if (journal.level === 'critical') alerts.push(`Journal usage ${journal.human} (critical)`);
    if ((coredump.bytes ?? 0) > 500 * 1024 * 1024) alerts.push('Coredump storage exceeds 500 MB');
    for (const d of smart.devices ?? []) {
      if (d.level === 'warning') alerts.push(`Disk ${d.device} health warning`);
    }
    if (!tempCache.tmpOnTmpfs) alerts.push('/tmp is not tmpfs — consider tmpfs mount for faster I/O');
    for (const m of kernelRing.messages ?? []) {
      if (m.match) alerts.push(`${m.match.id}: ${m.match.fix}`);
    }

    let psiLine = null;
    try {
      const system = await psiService.readSystemPressure();
      psiLine = buildPsiMotdLine(system);
    } catch {
      psiLine = null;
    }

    const motdPreview = buildMotdHealthScript({ journal, dns, smart, alerts, psiLine });

    return {
      timestamp: Date.now(),
      dns,
      journal,
      usb,
      coredump,
      smart,
      packages,
      logrotate,
      cron,
      environment,
      locale,
      dot,
      sandbox,
      tempCache,
      timerGantt,
      restartAudit,
      kernelRing,
      deepMetrics,
      alerts,
      motdPreview,
      launchProfiler: { available: deepMetrics.perf, note: 'Use perf record on app start for flamegraphs — orchestration not automated.' },
      livepatch: { available: deepMetrics.kpatch, note: 'Run kpatch list after kernel updates to verify live patch stack.' },
    };
  }
}

export default new SystemHealthService();