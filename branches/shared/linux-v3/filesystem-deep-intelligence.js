// Filesystem deep intelligence — features 117–126.

import {
  cmd, readSys, makeFeature,
} from './helpers.js';

export function parseBtrfsFilesystemShow(text) {
  const volumes = [];
  let current = null;
  for (const line of String(text ?? '').split('\n')) {
    const label = /Label:\s*'([^']*)'/.exec(line);
    const uuid = /uuid:\s*(\S+)/i.exec(line);
    const dev = /devid\s+\d+\s+(\S+)/.exec(line);
    if (label || uuid) {
      if (current) volumes.push(current);
      current = { label: label?.[1] ?? null, uuid: uuid?.[1] ?? null, devices: [] };
    }
    if (current && dev) current.devices.push(dev[1]);
  }
  if (current) volumes.push(current);
  return volumes;
}

export function parseBtrfsDf(text) {
  const rows = [];
  for (const line of String(text ?? '').split('\n')) {
    const match = /^(\S+)\s+(\d+(?:\.\d+)?)([KMGTP]?i?B)\s+total,\s+(\d+(?:\.\d+)?)([KMGTP]?i?B)\s+used/.exec(line.trim());
    if (match) {
      rows.push({
        path: match[1],
        total: `${match[2]}${match[3]}`,
        used: `${match[4]}${match[5]}`,
      });
    }
  }
  return rows;
}

export function parseTune2fsReserved(text) {
  const reserved = /Reserved block count:\s*(\d+)/i.exec(text ?? '')?.[1];
  const blockSize = /Block size:\s*(\d+)/i.exec(text ?? '')?.[1];
  const mountOpts = /Default mount options:\s*(.+)/i.exec(text ?? '')?.[1]?.trim();
  return {
    reservedBlocks: Number.parseInt(reserved ?? '', 10) || null,
    blockSize: Number.parseInt(blockSize ?? '', 10) || null,
    defaultMountOptions: mountOpts ?? null,
  };
}

export function parseMountTable(text) {
  const mounts = [];
  for (const line of String(text ?? '').split('\n').filter(Boolean)) {
    const cols = line.split(/\s+/);
    if (cols.length < 4) continue;
    mounts.push({
      device: cols[0],
      mountpoint: cols[2],
      fstype: cols[4] ?? cols[3],
      options: (cols[5] ?? cols[3] ?? '').split(',').filter(Boolean),
    });
  }
  return mounts;
}

export function auditMountOptions(mounts = []) {
  const risks = [];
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

export function detectOverlayMounts(mounts = []) {
  return mounts.filter(m => m.fstype === 'overlay' || m.device === 'overlay');
}

export function parseFscryptStatus(text) {
  const policies = [];
  for (const line of String(text ?? '').split('\n')) {
    if (!/POLICY|DIRECTORY|protected/i.test(line)) continue;
    policies.push(line.trim());
  }
  return { lines: policies, count: policies.length };
}

export function summarizeTmpfsMounts(mounts = []) {
  return mounts
    .filter(m => m.fstype === 'tmpfs')
    .map(m => ({
      mountpoint: m.mountpoint,
      options: m.options,
      sizeOpt: m.options.find(o => /^size=/i.test(o)) ?? null,
    }));
}

async function btrfsHealth() {
  const show = parseBtrfsFilesystemShow(await cmd('btrfs', ['filesystem', 'show']) ?? '');
  const df = parseBtrfsDf(await cmd('btrfs', ['filesystem', 'df', '/']) ?? '');
  const scrub = await cmd('btrfs', ['scrub', 'status', '/']);
  const balance = await cmd('btrfs', ['balance', 'status', '/']);
  const available = show.length > 0 || df.length > 0;
  const scrubRunning = /running|active/i.test(scrub ?? '');
  return {
    available,
    features: {
      117: makeFeature(
        show.length ? 'ok' : 'unavailable',
        { volumes: show, usage: df.slice(0, 8) },
        show.length ? `${show.length} btrfs volume(s) detected` : 'No btrfs filesystem found',
        [],
      ),
      118: makeFeature(
        scrub != null ? (scrubRunning ? 'warning' : 'ok') : 'unavailable',
        { scrub: scrub?.trim().slice(0, 400), balance: balance?.trim().slice(0, 200) },
        scrubRunning ? 'btrfs scrub in progress' : 'btrfs scrub/balance status sampled',
        scrubRunning ? ['Scrub increases IO — defer heavy builds until complete'] : [],
      ),
      125: makeFeature(
        'info',
        { compressionHint: 'btrfs property get / compression zstd' },
        'btrfs compression ratio — check compsize or btrfs fi df for savings',
        ['Enable zstd compression on cold data sets to reduce write amplification'],
      ),
    },
  };
}

async function ext4AndFscrypt() {
  const mounts = parseMountTable(await readSys('/proc/mounts') ?? '');
  const root = mounts.find(m => m.mountpoint === '/') ?? mounts[0];
  const tune = root?.device
    ? parseTune2fsReserved(await cmd('tune2fs', ['-l', root.device]) ?? '')
    : {};
  const fscrypt = parseFscryptStatus(await cmd('fscrypt', ['status']) ?? '');
  const ext4Mounts = mounts.filter(m => m.fstype === 'ext4');
  const available = mounts.length > 0;
  return {
    available,
    features: {
      119: makeFeature(
        tune.reservedBlocks != null ? 'ok' : 'unavailable',
        tune,
        tune.reservedBlocks != null
          ? `ext4 reserved blocks: ${tune.reservedBlocks}`
          : 'tune2fs unavailable for root device',
        tune.reservedBlocks != null && tune.reservedBlocks > 1_000_000
          ? ['High reserved block count — tune2fs -m to reclaim space on full disks']
          : [],
      ),
      120: makeFeature(
        ext4Mounts.length ? 'ok' : 'info',
        { ext4Mounts: ext4Mounts.slice(0, 12).map(m => ({ mountpoint: m.mountpoint, options: m.options })) },
        `${ext4Mounts.length} ext4 mount(s) audited`,
        [],
      ),
      121: makeFeature(
        fscrypt.count ? 'ok' : 'info',
        fscrypt,
        fscrypt.count ? `${fscrypt.count} fscrypt policy entries` : 'fscrypt not configured or unavailable',
        [],
      ),
    },
  };
}

async function mountsOverlayTmpfs() {
  const mounts = parseMountTable(await readSys('/proc/mounts') ?? '');
  const risks = auditMountOptions(mounts);
  const overlays = detectOverlayMounts(mounts);
  const tmpfs = summarizeTmpfsMounts(mounts);
  const available = mounts.length > 0;
  const smallTmpfs = tmpfs.filter(t => {
    const size = t.sizeOpt?.match(/size=(\d+)/i)?.[1];
    return size && Number.parseInt(size, 10) < 256 * 1024;
  });
  return {
    available,
    features: {
      122: makeFeature(
        tmpfs.length ? 'ok' : 'info',
        { tmpfs: tmpfs.slice(0, 16) },
        `${tmpfs.length} tmpfs mount(s)`,
        smallTmpfs.length ? ['Some tmpfs mounts have small size= limits — /tmp exhaustion risk'] : [],
      ),
      123: makeFeature(
        risks.length ? 'warning' : 'ok',
        { risks: risks.slice(0, 16) },
        risks.length ? `${risks.length} mount option performance risks` : 'No high-latency mount options detected',
        risks.map(r => `${r.mountpoint}: ${r.issue}`),
      ),
      124: makeFeature(
        overlays.length ? 'info' : 'ok',
        { overlays: overlays.slice(0, 12) },
        overlays.length ? `${overlays.length} overlay filesystem stack(s)` : 'No overlay mounts detected',
        overlays.length ? ['Container overlay stacks add metadata overhead on heavy churn'] : [],
      ),
      126: makeFeature(
        'info',
        { hint: 'e2freefrag for ext4; btrfs fi usage for btrfs' },
        'Filesystem fragmentation signal — run periodic e2freefrag or btrfs balance',
        [],
      ),
    },
  };
}

export async function collectFilesystemDeepIntelligence() {
  const parts = await Promise.all([
    btrfsHealth(),
    ext4AndFscrypt(),
    mountsOverlayTmpfs(),
  ]);
  const features = {};
  let available = false;
  for (const p of parts) {
    if (p.available) available = true;
    Object.assign(features, p.features);
  }
  return { available, features };
}