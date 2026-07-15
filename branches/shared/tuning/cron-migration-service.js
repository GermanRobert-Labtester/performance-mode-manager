// Cron-to-systemd timer migration assistant.
import fs from 'fs/promises';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { parseCronLine, buildCronMigrationUnits } from '../monitoring/systemd-intelligence.js';
import { writePrivilegedFile } from './privileged-file-write.js';

const execFileAsync = promisify(execFile);

const CRON_SOURCES = [
  { path: '/etc/crontab', type: 'system' },
  { path: '/etc/cron.d', type: 'cron.d', directory: true },
];

async function readFileSafe(filePath) {
  try {
    return await fs.readFile(filePath, 'utf8');
  } catch {
    return null;
  }
}

export class CronMigrationService {
  async scanCronEntries() {
    const timestamp = Date.now();
    const entries = [];
    for (const source of CRON_SOURCES) {
      if (source.directory) {
        let names = [];
        try {
          names = await fs.readdir(source.path);
        } catch {
          continue;
        }
        for (const name of names) {
          const text = await readFileSafe(`${source.path}/${name}`);
          if (!text) continue;
          text.split('\n').forEach((line, idx) => {
            const parsed = parseCronLine(line, `${source.path}/${name}:${idx}`);
            if (parsed) entries.push(parsed);
          });
        }
        continue;
      }
      const text = await readFileSafe(source.path);
      if (!text) continue;
      text.split('\n').forEach((line, idx) => {
        const parsed = parseCronLine(line, `${source.path}:${idx}`);
        if (parsed) entries.push(parsed);
      });
    }

    try {
      const { stdout } = await execFileAsync('ls', ['/var/spool/cron'], { timeout: 5000 });
      for (const user of stdout.trim().split('\n').filter(Boolean)) {
        const text = await readFileSafe(`/var/spool/cron/${user}`);
        if (!text) continue;
        text.split('\n').forEach((line, idx) => {
          const parsed = parseCronLine(line, `crontab:${user}:${idx}`);
          if (parsed) {
            parsed.user = user;
            entries.push(parsed);
          }
        });
      }
    } catch {
      // spool cron may require root
    }

    return { timestamp, entries, count: entries.length };
  }

  previewMigration(entryId, entries = null) {
    const list = entries ?? [];
    const idx = list.findIndex(e => e.id === entryId);
    const entry = idx >= 0 ? list[idx] : null;
    if (!entry) return { success: false, error: 'Cron entry not found' };
    const units = buildCronMigrationUnits(entry, idx);
    return { success: true, entry, units };
  }

  async applyMigration(entryId, authSession) {
    if (!authSession) return { success: false, error: 'Authentication required' };
    const { entries } = await this.scanCronEntries();
    const preview = this.previewMigration(entryId, entries);
    if (!preview.success) return preview;
    const { units } = preview;
    if (!/^[a-zA-Z0-9@._-]+\.(service|timer)$/.test(units.serviceName)
      || !/^[a-zA-Z0-9@._-]+\.(service|timer)$/.test(units.timerName)) {
      return { success: false, error: 'Invalid generated unit names' };
    }
    const servicePath = `/etc/systemd/system/${units.serviceName}`;
    const timerPath = `/etc/systemd/system/${units.timerName}`;
    const serviceWrite = await writePrivilegedFile(authSession, servicePath, `${units.service}\n`);
    if (serviceWrite.success === false) {
      return { success: false, error: serviceWrite.stderr || 'Failed to write service unit' };
    }
    const timerWrite = await writePrivilegedFile(authSession, timerPath, `${units.timer}\n`);
    if (timerWrite.success === false) {
      return { success: false, error: timerWrite.stderr || 'Failed to write timer unit' };
    }
    const reload = await authSession.runPrivileged('systemctl', ['daemon-reload']);
    if (reload.success === false) return { success: false, error: reload.stderr || 'daemon-reload failed' };
    const enable = await authSession.runPrivileged('systemctl', ['enable', '--now', units.timerName]);
    if (enable.success === false) return { success: false, error: enable.stderr || 'Failed to enable timer' };
    return { success: true, servicePath, timerPath, note: 'Verify timer with systemctl list-timers and journalctl.' };
  }
}

export default new CronMigrationService();