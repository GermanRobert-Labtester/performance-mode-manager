// Environment, locale, sandbox, cache, timer, and kernel health methods.
import { SystemHealthCore, runCmd, dirSizeBytes, HOME } from './system-health-core.js';
import { commandAvailable, execFileAsync } from '../exec.js';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import systemdAdmin from './systemd-admin-service.js';
import {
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
  parseLogrotateFile,
} from './system-health-intelligence.js';
import cronMigration from '../tuning/cron-migration-service.js';
import { sanitizeErrorMessage } from '../safe-error.js';

export class SystemHealthEnv extends SystemHealthCore {
  async getEnvironmentInspector() {
    const timestamp = Date.now();
    const vars: Array<ReturnType<typeof parseEnvironmentLine> & { readonly level: string }> = [];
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
    const waylandHints: string[] = [];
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
    let locale = parseLocalectlStatus('');
    let time = parseTimedatectlStatus('');
    if (await commandAvailable('localectl')) {
      try {
        locale = parseLocalectlStatus(await runCmd('localectl', ['status'], 5000));
      } catch {
        locale = parseLocalectlStatus('');
      }
    }
    if (await commandAvailable('timedatectl')) {
      try {
        time = parseTimedatectlStatus(await runCmd('timedatectl', ['status'], 5000));
      } catch {
        time = parseTimedatectlStatus('');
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
    const apps: Array<{ readonly app: string; readonly overrides: ReturnType<typeof parseFlatpakOverrides> }> = [];
    if (!await commandAvailable('flatpak')) {
      return { timestamp, available: false, apps: [], note: 'Flatpak not installed — Firejail/bwrap tiers advisory only.' };
    }
    try {
      const text = await runCmd('flatpak', ['list', '--columns=application'], 10_000);
      const names = text.trim().split('\n').filter(Boolean).slice(0, 12);
      for (const app of names) {
        let overrides: ReturnType<typeof parseFlatpakOverrides> = [];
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
    const dirs: Array<ReturnType<typeof analyzeCacheDirectory>> = [];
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
    const gantt = buildTimerGanttSlots((timers.timers ?? []).map(timer => ({
      ...timer,
      unit: timer.unit ?? undefined,
    })));
    const collisions = timers.optimization?.collisions ?? [];
    return { timestamp: Date.now(), gantt, collisions, rawCount: timers.timers?.length ?? 0 };
  }
  async getServiceRestartAudit(limit: number = 30) {
    const timestamp = Date.now();
    const audited: Array<ReturnType<typeof analyzeServiceRestartPolicy>> = [];
    try {
      const text = await runCmd('systemctl', ['list-units', '--type=service', '--state=active', '--no-pager', '--plain'], 12_000);
      const units = text.trim().split('\n').slice(1)
        .map(l => l.trim().split(/\s+/)[0])
        .filter(u => u?.endsWith('.service'))
        .slice(0, limit);
      for (const unit of units) {
        try {
          const show = await runCmd('systemctl', ['show', unit, '--property=Restart,RestartSec,StartLimitBurst'], 5000);
          const props: Record<string, string> = {};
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
  async getKernelRingBuffer(limit: number = 40) {
    const timestamp = Date.now();
    try {
      const text = await runCmd('journalctl', ['-k', '-n', String(limit), '--no-pager', '-p', 'warning'], 12_000);
      const lines = text.trim().split('\n').filter(Boolean);
      return { timestamp, messages: categorizeKernelMessages(lines) };
    } catch (error) {
      return { timestamp, messages: [], error: sanitizeErrorMessage(error) };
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
  async getLogrotateInspector() {
    const timestamp = Date.now();
    const configs: Array<ReturnType<typeof parseLogrotateFile>> = [];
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

}
