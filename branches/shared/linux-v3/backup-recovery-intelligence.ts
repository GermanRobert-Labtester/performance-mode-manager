// Backup / recovery intelligence — features 137–144.

import fs from 'fs/promises';
import { cmd, readSys, makeFeature, collectMerged } from './helpers.js';
import type { CollectorResult, FeatureMap } from './helpers.js';

interface ResticSnapshot { readonly id: string; readonly time: string; readonly hostname: string; readonly paths: string }
interface BorgArchive { readonly name: string; readonly time: string; readonly id: string; readonly comment: string }
interface BtrfsSubvolume { readonly id: string; readonly path: string }

export function parseResticSnapshots(text: unknown): ResticSnapshot[] {
  const snaps: ResticSnapshot[] = [];
  for (const line of String(text ?? '').split('\n')) {
    const match = /^([0-9a-f-]+)\s+(\S+\s+\S+)\s+(\S+)\s+(.+)/i.exec(line.trim());
    if (match) {
      snaps.push({
        id: match[1] ?? '',
        time: match[2] ?? '',
        hostname: match[3] ?? '',
        paths: (match[4] ?? '').trim(),
      });
    }
  }
  return snaps;
}

export function parseResticStats(text: unknown) {
  const raw = String(text ?? '');
  const totalSize = /total size:\s*([\d.]+\s*\S+)/i.exec(raw)?.[1];
  const totalFile = /total file count:\s*(\d+)/i.exec(raw)?.[1];
  return {
    totalSize: totalSize ?? null,
    totalFileCount: Number.parseInt(totalFile ?? '', 10) || null,
  };
}

export function parseBorgList(text: unknown): BorgArchive[] {
  const archives: BorgArchive[] = [];
  for (const line of String(text ?? '').split('\n')) {
    const match = /^(\S+)\s+(\S+)\s+(\S+)\s+(\S+)\s+(\S+)/.exec(line.trim());
    if (match) {
      archives.push({
        name: match[1] ?? '',
        time: `${match[2] ?? ''} ${match[3] ?? ''}`,
        id: match[4] ?? '',
        comment: match[5] ?? '',
      });
    }
  }
  return archives;
}

export function parseBorgInfo(text: unknown) {
  const raw = String(text ?? '');
  const chunks = /Number of files:\s*(\d+)/i.exec(raw)?.[1];
  const size = /Original size:\s*([\d.]+\s*\S+)/i.exec(raw)?.[1];
  const dedup = /Deduplicated size:\s*([\d.]+\s*\S+)/i.exec(raw)?.[1];
  return {
    fileCount: Number.parseInt(chunks ?? '', 10) || null,
    originalSize: size ?? null,
    deduplicatedSize: dedup ?? null,
  };
}

export function parseBtrfsSubvolumes(text: unknown): BtrfsSubvolume[] {
  const subvols: BtrfsSubvolume[] = [];
  for (const line of String(text ?? '').split('\n')) {
    const match = /^ID\s+(\d+)\s+gen\s+\d+\s+top level\s+\d+\s+path\s+(.+)/.exec(line.trim());
    if (match) subvols.push({ id: match[1] ?? '', path: (match[2] ?? '').trim() });
  }
  return subvols;
}

export function parseGrubCfg(text: unknown) {
  const entries: string[] = [];
  const raw = String(text ?? '');
  const defaultEntry = /^GRUB_DEFAULT=(.+)/m.exec(raw)?.[1]?.trim();
  const timeout = /^GRUB_TIMEOUT=(\d+)/m.exec(raw)?.[1];
  for (const line of String(text ?? '').split('\n')) {
    const menu = /^menuentry\s+'([^']+)'/.exec(line.trim());
    if (menu?.[1]) entries.push(menu[1]);
  }
  return { entries, defaultEntry, timeout: Number.parseInt(timeout ?? '', 10) || null };
}

export function adviseBorgRetention({ archiveCount = 0 }: { readonly archiveCount?: number } = {}): string[] {
  const suggestions: string[] = [];
  if (archiveCount > 100) suggestions.push('Consider borg prune --keep-daily 7 --keep-weekly 4 --keep-monthly 6');
  if (archiveCount === 0) suggestions.push('Initialize borg repo: borg init -e repokey /path/to/repo');
  return suggestions;
}

async function resticHealth() {
  const repos = [
    process.env.RESTIC_REPOSITORY,
    `${process.env.HOME}/.restic-repo`,
    '/var/backups/restic',
  ].filter((repo): repo is string => typeof repo === 'string' && repo.length > 0);
  let snapshots: ResticSnapshot[] = [];
  let stats: ReturnType<typeof parseResticStats> | null = null;
  let repoPath: string | null = null;
  for (const repo of repos) {
    try {
      await fs.access(repo);
      const list = await cmd('restic', ['-r', repo, 'snapshots'], 20_000);
      if (list) {
        snapshots = parseResticSnapshots(list);
        stats = parseResticStats(await cmd('restic', ['-r', repo, 'stats', '--mode', 'raw-data'], 20_000) ?? '');
        repoPath = repo;
        break;
      }
    } catch { /* try next */ }
  }
  const available = snapshots.length > 0 || repoPath != null;
  const stale = snapshots.length
    ? Date.now() - Date.parse(snapshots[snapshots.length - 1]?.time ?? '') > 7 * 86400_000
    : null;
  return {
    available,
    features: {
      137: makeFeature(
        snapshots.length ? 'ok' : 'info',
        { repo: repoPath, snapshots: snapshots.slice(-8), stats },
        snapshots.length ? `${snapshots.length} restic snapshots` : 'No restic repository detected',
        snapshots.length ? [] : ['Configure RESTIC_REPOSITORY and schedule restic backup'],
      ),
      138: makeFeature(
        stale ? 'warning' : 'info',
        { stale, cronHint: 'systemctl list-timers | grep -i restic' },
        stale ? 'Latest restic snapshot older than 7 days' : 'restic schedule — check systemd timers or cron',
        stale ? ['Run restic backup and verify timer unit is active'] : [],
      ),
    },
  };
}

async function borgHealth() {
  const list = await cmd('borg', ['list', '/var/backups/borg']);
  const info = parseBorgInfo(await cmd('borg', ['info', '/var/backups/borg']) ?? '');
  const archives = parseBorgList(list ?? '');
  const available = archives.length > 0 || list != null;
  const retention = adviseBorgRetention({ archiveCount: archives.length });
  return {
    available,
    features: {
      139: makeFeature(
        archives.length ? 'ok' : 'info',
        { archives: archives.slice(0, 12), info },
        archives.length ? `${archives.length} borg archives` : 'borg repository not found at /var/backups/borg',
        archives.length ? [] : ['Create borg repo for encrypted deduplicated backups'],
      ),
      140: makeFeature(
        archives.length > 50 ? 'warning' : 'ok',
        { archiveCount: archives.length, retention },
        `borg prune/retention advisor — ${archives.length} archives`,
        retention,
      ),
    },
  };
}

async function btrfsGrubRecovery() {
  const subvols = parseBtrfsSubvolumes(await cmd('btrfs', ['subvolume', 'list', '/']) ?? '');
  const sendCapable = subvols.length > 1;
  const grubCfg = parseGrubCfg(await readSys('/etc/default/grub') ?? '');
  const grubEntries = parseGrubCfg(await readSys('/boot/grub2/grub.cfg') ?? await readSys('/boot/grub/grub.cfg') ?? '');
  const recoveryPart = await cmd('lsblk', ['-o', 'NAME,SIZE,TYPE,PARTLABEL,MOUNTPOINT']);
  const recoveryHint = (recoveryPart ?? '').split('\n').filter(l => /recovery|EFI|boot/i.test(l));
  const available = subvols.length > 0 || grubCfg.entries.length > 0 || recoveryPart != null;
  return {
    available,
    features: {
      141: makeFeature(
        subvols.length ? 'ok' : 'unavailable',
        { subvols: subvols.slice(0, 16) },
        subvols.length ? `${subvols.length} btrfs subvolumes` : 'No btrfs subvolumes on /',
        subvols.length ? ['Use read-only snapshots before risky upgrades'] : [],
      ),
      142: makeFeature(
        sendCapable ? 'ok' : 'info',
        { sendCapable, hint: 'btrfs send/receive for off-host replication' },
        sendCapable ? 'Multiple subvolumes — btrfs send/receive ready' : 'Single subvolume — create snapshot for send',
        [],
      ),
      143: makeFeature(
        grubEntries.entries.length ? 'ok' : 'warning',
        {
          defaultGrub: grubCfg,
          bootEntries: grubEntries.entries.slice(0, 8),
        },
        grubEntries.entries.length
          ? `${grubEntries.entries.length} GRUB menu entries`
          : 'GRUB config missing or unreadable',
        !grubEntries.entries.length ? ['Verify grub.cfg exists after kernel updates'] : [],
      ),
      144: makeFeature(
        recoveryHint.length ? 'ok' : 'info',
        { partitions: recoveryHint.slice(0, 8) },
        recoveryHint.length ? 'Boot/recovery partitions detected' : 'No dedicated recovery partition label found',
        recoveryHint.length ? [] : ['Maintain rescue USB and document EFI/recovery partition paths'],
      ),
    },
  };
}

export async function collectBackupRecoveryIntelligence(): Promise<CollectorResult> {
  return collectMerged(
    resticHealth,
    borgHealth,
    btrfsGrubRecovery,
  );
}
