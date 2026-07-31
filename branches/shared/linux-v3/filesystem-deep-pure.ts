// Filesystem deep intelligence — features 117–126.
// Pure + shared decls (async collectors live in filesystem-deep-intelligence.ts).

import {
  cmd, readSys, makeFeature,
} from './helpers.js';
import type { CollectorResult, FeatureMap } from './helpers.js';

export interface BtrfsVolume { readonly label: string | null; readonly uuid: string | null; readonly devices: string[] }
export interface MountRow { readonly device: string; readonly mountpoint: string; readonly fstype: string; readonly options: string[] }

export function parseBtrfsFilesystemShow(text: unknown): BtrfsVolume[] {
  const volumes: BtrfsVolume[] = [];
  let current: BtrfsVolume | null = null;
  for (const line of String(text ?? '').split('\n')) {
    const label = /Label:\s*'([^']*)'/.exec(line);
    const uuid = /uuid:\s*(\S+)/i.exec(line);
    const dev = /devid\s+\d+\s+(\S+)/.exec(line);
    if (label || uuid) {
      if (current) volumes.push(current);
      current = { label: label?.[1] ?? null, uuid: uuid?.[1] ?? null, devices: [] };
    }
    if (current && dev?.[1]) current.devices.push(dev[1]);
  }
  if (current) volumes.push(current);
  return volumes;
}

export function parseBtrfsDf(text: unknown) {
  const rows: Array<{ path: string; total: string; used: string }> = [];
  for (const line of String(text ?? '').split('\n')) {
    const match = /^(\S+)\s+(\d+(?:\.\d+)?)([KMGTP]?i?B)\s+total,\s+(\d+(?:\.\d+)?)([KMGTP]?i?B)\s+used/.exec(line.trim());
    if (match) {
      rows.push({
        path: match[1] ?? '',
        total: `${match[2] ?? ''}${match[3] ?? ''}`,
        used: `${match[4] ?? ''}${match[5] ?? ''}`,
      });
    }
  }
  return rows;
}

export function parseTune2fsReserved(text: unknown) {
  const raw = String(text ?? '');
  const reserved = /Reserved block count:\s*(\d+)/i.exec(raw)?.[1];
  const blockSize = /Block size:\s*(\d+)/i.exec(raw)?.[1];
  const mountOpts = /Default mount options:\s*(.+)/i.exec(raw)?.[1]?.trim();
  return {
    reservedBlocks: Number.parseInt(reserved ?? '', 10) || null,
    blockSize: Number.parseInt(blockSize ?? '', 10) || null,
    defaultMountOptions: mountOpts ?? null,
  };
}

export function parseMountTable(text: unknown): MountRow[] {
  const mounts: MountRow[] = [];
  for (const line of String(text ?? '').split('\n').filter(Boolean)) {
    const cols = line.split(/\s+/);
    if (cols.length < 4) continue;
    mounts.push({
      device: cols[0] ?? '',
      mountpoint: cols[2] ?? '',
      fstype: cols[4] ?? cols[3] ?? '',
      options: (cols[5] ?? cols[3] ?? '').split(',').filter(Boolean),
    });
  }
  return mounts;
}

export function auditMountOptions(mounts: readonly MountRow[] = []) {
  const risks: Array<{ mountpoint: string; issue: string }> = [];
  for (const m of mounts) {
    const opts = new Set(m.options.map(o => o.toLowerCase()));
    if (opts.has('sync')) risks.push({ mountpoint: m.mountpoint, issue: 'sync — high latency' });
    if (opts.has('dirsync')) risks.push({ mountpoint: m.mountpoint, issue: 'dirsync — metadata sync overhead' });
    if (m.fstype === 'ext4' && opts.has('discard')) {
      risks.push({ mountpoint: m.mountpoint, issue: 'discard on ext4 — TRIM latency spikes' });
    }
    if (m.fstype === 'btrfs' && opts.has('autodefrag')) {
      risks.push({ mountpoint: m.mountpoint, issue: 'autodefrag — background IO during writes' });
    }
  }
  return risks;
}

export function detectOverlayMounts(mounts: readonly MountRow[] = []): MountRow[] {
  return mounts.filter(m => m.fstype === 'overlay' || m.device === 'overlay');
}

export function parseFscryptStatus(text: unknown) {
  const policies: string[] = [];
  for (const line of String(text ?? '').split('\n')) {
    if (!/POLICY|DIRECTORY|protected/i.test(line)) continue;
    policies.push(line.trim());
  }
  return { lines: policies, count: policies.length };
}

export function summarizeTmpfsMounts(mounts: readonly MountRow[] = []) {
  return mounts
    .filter(m => m.fstype === 'tmpfs')
    .map(m => ({
      mountpoint: m.mountpoint,
      options: m.options,
      sizeOpt: m.options.find(o => /^size=/i.test(o)) ?? null,
    }));
}

