// Filesystem deep intelligence — features 117–126.
import { cmd, readSys, makeFeature, collectMerged } from './helpers.js';
import type { CollectorResult, FeatureMap } from './helpers.js';
import {
  parseBtrfsFilesystemShow,
  parseBtrfsDf,
  parseTune2fsReserved,
  parseMountTable,
  auditMountOptions,
  detectOverlayMounts,
  parseFscryptStatus,
  summarizeTmpfsMounts,
} from './filesystem-deep-pure.js';
export * from './filesystem-deep-pure.js';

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
  const tune: ReturnType<typeof parseTune2fsReserved> = root?.device
    ? parseTune2fsReserved(await cmd('tune2fs', ['-l', root.device]) ?? '')
    : { reservedBlocks: null, blockSize: null, defaultMountOptions: null };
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
export async function collectFilesystemDeepIntelligence(): Promise<CollectorResult> {
  return collectMerged(
    btrfsHealth,
    ext4AndFscrypt,
    mountsOverlayTmpfs,
  );
}

