// Cron migration units, MAC detection, AppArmor, and critical chain parsing.
import type { CronEntry } from './systemd-timers-cron.js';

import {
  isRecord,
  finiteNumber,
  integerValue,
  parseCronFields,
  parseCronLine,
  cronScheduleToOnCalendar,
} from './systemd-cron-parse.js';

export function buildCronMigrationUnits(entry: CronEntry, index = 0) {
  const safeName = `pmm-cron-${index}-${(entry.user ?? 'root').replace(/[^a-z0-9]/gi, '')}`;
  const calendar = cronScheduleToOnCalendar(entry);
  const service = [
    '# Migrated from cron by Performance Mode Manager',
    `[Unit]`,
    `Description=PMM migrated cron: ${entry.command.slice(0, 80)}`,
    `After=network-online.target`,
    '',
    '[Service]',
    `Type=oneshot`,
    `User=${entry.user ?? 'root'}`,
    `ExecStart=${entry.command}`,
  ].join('\n');
  const timer = [
    '# Migrated from cron by Performance Mode Manager',
    `[Unit]`,
    `Description=Timer for ${safeName}`,
    '',
    '[Timer]',
    calendar.startsWith('OnBootSec') ? calendar : `${calendar}`,
    'RandomizedDelaySec=90',
    'Persistent=true',
    '',
    '[Install]',
    'WantedBy=timers.target',
  ].join('\n');
  return { serviceName: `${safeName}.service`, timerName: `${safeName}.timer`, service, timer };
}

export interface AppArmorStatusRow {
  readonly name: string;
  readonly mode: 'enforce' | 'complain' | 'kill' | 'unconfined';
}

export function detectMacFromFiles({
  selinuxEnforce = null,
  apparmorProfiles = [],
}: {
  selinuxEnforce?: string | null;
  apparmorProfiles?: readonly AppArmorStatusRow[];
} = {}) {
  if (selinuxEnforce === 'enforcing' || selinuxEnforce === 'permissive') {
    return { mac: 'selinux', enforcing: selinuxEnforce === 'enforcing' };
  }
  if (apparmorProfiles.length) return { mac: 'apparmor', enforcing: apparmorProfiles.some(p => p.mode === 'enforce') };
  return { mac: 'none', enforcing: false };
}

export function parseAppArmorStatus(text: unknown): AppArmorStatusRow[] {
  const profiles: AppArmorStatusRow[] = [];
  for (const line of String(text ?? '').split('\n')) {
    const match = /^\s*(\S+)\s+\((enforce|complain|kill|unconfined)\)/.exec(line);
    if (!match) continue;
    const mode = match[2];
    if (mode === 'enforce' || mode === 'complain' || mode === 'kill' || mode === 'unconfined') {
      profiles.push({ name: match[1], mode });
    }
  }
  return profiles;
}

export function parseCriticalChain(text: unknown) {
  const chain: Array<{ unit: string; durationSec: number }> = [];
  for (const line of String(text ?? '').split('\n')) {
    const match = /^\s*([├└]─\s*)?(\S+\.target|[^\s]+\.service)\s+-\s*([\d.]+)(ms|s)/.exec(line);
    if (match) {
      chain.push({
        unit: match[2],
        durationSec: match[4] === 'ms' ? Number.parseFloat(match[3]) / 1000 : Number.parseFloat(match[3]),
      });
    }
  }
  return chain;
}

export {
  parseCronFields,
  parseCronLine,
  cronScheduleToOnCalendar,
} from './systemd-cron-parse.js';
