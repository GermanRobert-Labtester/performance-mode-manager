// System health snapshot: DNS cache, journal, USB, coredumps, SMART, packages, env, locale, timers, dmesg.
import { commandAvailable, execFileAsync } from '../exec.js';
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
import { sanitizeErrorMessage } from '../safe-error.js';
import type { PackageCacheRow } from './system-health-intelligence.js';
export const HOME = os.homedir();

export async function runCmd(binary: string, args: string[], timeout: number = 15_000): Promise<string> {
  const { stdout, stderr } = await execFileAsync(binary, args, {
    timeout,
    maxBuffer: 8 * 1024 * 1024,
    encoding: 'utf8',
  });
  return `${stdout}\n${stderr}`;
}

export async function dirSizeBytes(dirPath: string, maxDepth: number = 2): Promise<number | null> {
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
          total += await dirSizeBytes(full, maxDepth - 1) ?? 0;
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

export class SystemHealthCore {
  async getDnsCacheStats() {
    const timestamp = Date.now();
    const empty = parseResolvectlStatistics('');
    if (!await commandAvailable('resolvectl')) {
      return { timestamp, available: false, ...empty };
    }
    try {
      const text = await runCmd('resolvectl', ['statistics'], 8000);
      const stats = parseResolvectlStatistics(text);
      return { timestamp, available: true, ...stats };
    } catch (error) {
      return { timestamp, available: true, ...empty, error: sanitizeErrorMessage(error) };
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
      return { timestamp, bytes: null, human: null, level: 'info' as const, conf, error: sanitizeErrorMessage(error) };
    }
  }
  async getUsbAutosuspend() {
    const timestamp = Date.now();
    let lsusb: ReturnType<typeof parseLsusbDevices> = [];
    try {
      const text = await runCmd('lsusb', [], 8000);
      lsusb = parseLsusbDevices(text);
    } catch {
      lsusb = [];
    }
    const devices: Array<{
      readonly sysfsName: string;
      readonly path: string;
      readonly product: string | null;
      readonly manufacturer: string | null;
      readonly control: string | null;
      readonly enabled: boolean;
      readonly label: string;
    }> = [];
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
    let list: ReturnType<typeof parseCoredumpList> = { count: 0, entries: [] };
    try {
      const text = await runCmd('coredumpctl', ['list', '--no-pager'], 12_000);
      list = parseCoredumpList(text);
    } catch {
      // may need root
    }
    const bytes = await dirSizeBytes('/var/lib/systemd/coredump', 1);
    return { timestamp, conf, ...list, bytes };
  }

  protected async collectSmartctlDevices(): Promise<Array<Record<string, unknown>>> {
    const devices: Array<Record<string, unknown>> = [];
    if (!(await commandAvailable('smartctl'))) return devices;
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
    return devices;
  }

  protected async collectNvmeDevices(): Promise<Array<Record<string, unknown>>> {
    const devices: Array<Record<string, unknown>> = [];
    if (!(await commandAvailable('nvme'))) return devices;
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
    return devices;
  }

  async getSmartHealth() {
    const timestamp = Date.now();
    const devices = [
      ...(await this.collectSmartctlDevices()),
      ...(await this.collectNvmeDevices()),
    ];
    return { timestamp, available: devices.length > 0, devices };
  }
  async getPackageCacheAnalyzer() {
    const timestamp = Date.now();
    const rows: PackageCacheRow[] = [];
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
}
