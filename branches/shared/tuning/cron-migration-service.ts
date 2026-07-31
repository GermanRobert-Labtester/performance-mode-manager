// Cron-to-systemd timer migration assistant.
import fs from 'fs/promises';
import { execFileAsync } from '../exec.js';
import { parseCronLine, buildCronMigrationUnits } from '../monitoring/systemd-intelligence.js';
import type { CronEntry } from '../monitoring/systemd-intelligence.js';
import { writePrivilegedFile } from './privileged-file-write.js';
import type { PrivilegedCommandRunner } from './privileged-file-write.js';
import { sanitizeErrorMessage } from '../safe-error.js';


const CRON_SOURCES = [
  { path: '/etc/crontab', type: 'system' },
  { path: '/etc/cron.d', type: 'cron.d', directory: true },
];

async function readFileSafe(filePath: string): Promise<string | null> {
  try {
    return await fs.readFile(filePath, 'utf8');
  } catch {
    return null;
  }
}

function collectCronLines(text: string, sourceId: string, entries: CronEntry[], user?: string): void {
  text.split('\n').forEach((line, idx) => {
    const parsed = parseCronLine(line, `${sourceId}:${idx}`);
    if (!parsed) return;
    if (user) parsed.user = user;
    entries.push(parsed);
  });
}

async function scanCronSourceFile(sourcePath: string, entries: CronEntry[]): Promise<void> {
  const text = await readFileSafe(sourcePath);
  if (text) collectCronLines(text, sourcePath, entries);
}

async function scanCronDirectory(sourcePath: string, entries: CronEntry[]): Promise<void> {
  let names: string[] = [];
  try {
    names = await fs.readdir(sourcePath);
  } catch {
    return;
  }
  for (const name of names) {
    const filePath = `${sourcePath}/${name}`;
    const text = await readFileSafe(filePath);
    if (text) collectCronLines(text, filePath, entries);
  }
}

async function scanSpoolCron(entries: CronEntry[]): Promise<void> {
  try {
    const { stdout } = await execFileAsync('ls', ['/var/spool/cron'], { timeout: 5000 });
    for (const user of stdout.trim().split('\n').filter(Boolean)) {
      const text = await readFileSafe(`/var/spool/cron/${user}`);
      if (text) collectCronLines(text, `crontab:${user}`, entries, user);
    }
  } catch {
    // spool cron may require root
  }
}

function unitNamesValid(serviceName: string, timerName: string): boolean {
  const unitRe = /^[a-zA-Z0-9@._-]+\.(service|timer)$/;
  return unitRe.test(serviceName) && unitRe.test(timerName);
}

export class CronMigrationService {
  async scanCronEntries() {
    const timestamp = Date.now();
    const entries: CronEntry[] = [];
    for (const source of CRON_SOURCES) {
      if (source.directory) await scanCronDirectory(source.path, entries);
      else await scanCronSourceFile(source.path, entries);
    }
    await scanSpoolCron(entries);
    return { timestamp, entries, count: entries.length };
  }

  previewMigration(entryId: unknown, entries: readonly CronEntry[] = []) {
    if (typeof entryId !== 'string') return { success: false, error: 'Cron entry not found' };
    const list = entries;
    const idx = list.findIndex(e => e.id === entryId);
    const entry = idx >= 0 ? list[idx] : null;
    if (!entry) return { success: false, error: 'Cron entry not found' };
    const units = buildCronMigrationUnits(entry, idx);
    return { success: true, entry, units };
  }

  async applyMigration(entryId: unknown, authSession: PrivilegedCommandRunner | null | undefined) {
    if (!authSession) return { success: false, error: 'Authentication required' };
    const { entries } = await this.scanCronEntries();
    const preview = this.previewMigration(entryId, entries);
    if (!preview.success || !preview.units) return preview;
    const { units } = preview;
    if (!unitNamesValid(units.serviceName, units.timerName)) {
      return { success: false, error: 'Invalid generated unit names' };
    }
    return installCronUnits(authSession, units);
  }
}

async function installCronUnits(
  authSession: PrivilegedCommandRunner,
  units: { serviceName: string; timerName: string; service: string; timer: string },
) {
  const servicePath = `/etc/systemd/system/${units.serviceName}`;
  const timerPath = `/etc/systemd/system/${units.timerName}`;
  const serviceWrite = await writePrivilegedFile(authSession, servicePath, `${units.service}\n`);
  if (serviceWrite.success === false) {
    return { success: false as const, error: serviceWrite.stderr || 'Failed to write service unit' };
  }
  const timerWrite = await writePrivilegedFile(authSession, timerPath, `${units.timer}\n`);
  if (timerWrite.success === false) {
    return { success: false as const, error: timerWrite.stderr || 'Failed to write timer unit' };
  }
  const reload = await authSession.runPrivileged('systemctl', ['daemon-reload']);
  if (reload.success === false) {
    return { success: false as const, error: reload.stderr ? sanitizeErrorMessage(reload.stderr) : 'daemon-reload failed' };
  }
  const enable = await authSession.runPrivileged('systemctl', ['enable', '--now', units.timerName]);
  if (enable.success === false) {
    return { success: false as const, error: enable.stderr ? sanitizeErrorMessage(enable.stderr) : 'Failed to enable timer' };
  }
  return {
    success: true as const,
    servicePath,
    timerPath,
    note: 'Verify timer with systemctl list-timers and journalctl.',
  };
}

export default new CronMigrationService();
