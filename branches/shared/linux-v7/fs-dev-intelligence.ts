// fs-dev intelligence — features 161–170.
import {
  cmd, makeFeature, guidanceFeature, emptyCollector,
} from './helpers.js';

export async function collectFsDevIntelligence() {
  try {

  const findmnt = await cmd('findmnt', ['-J'], 5_000);
  const mountinfo = await cmd('cat', ['/proc/self/mountinfo'], 3_000);
  const btrfs = await cmd('which', ['btrfs'], 1500);
  const getfattr = await cmd('which', ['getfattr'], 1500);
  const getfacl = await cmd('which', ['getfacl'], 1500);
  const features: ReturnType<typeof emptyCollector>['features'] = {};
  features[161] = makeFeature(findmnt ? 'ok' : 'info', { sample: (findmnt ?? '').slice(0, 700) }, findmnt ? 'findmnt Mount Explorer sample' : 'findmnt unavailable', []);
  features[162] = makeFeature(mountinfo ? 'ok' : 'info', { sample: (mountinfo ?? '').slice(0, 600) }, mountinfo ? 'mountinfo Parser sample' : 'mountinfo missing', []);
  features[163] = guidanceFeature('info', { api: 'inotify' }, 'inotify Event Monitor (guidance)', []);
  features[164] = guidanceFeature('info', { api: 'fanotify' }, 'fanotify Permission Monitor (guidance)', []);
  features[165] = makeFeature(getfattr ? 'ok' : 'info', { present: Boolean(getfattr) }, 'xattr Explorer readiness', []);
  features[166] = makeFeature(getfacl ? 'ok' : 'info', { present: Boolean(getfacl) }, 'ACL Editor readiness', []);
  features[167] = makeFeature(btrfs ? 'ok' : 'info', { present: Boolean(btrfs) }, 'Btrfs Subvolume Manager readiness', []);
  features[168] = guidanceFeature('info', { cmd: 'btrfs scrub status' }, 'Btrfs Scrub Dashboard (guidance)', []);
  features[169] = guidanceFeature('info', { cmd: 'xfs_repair -n' }, 'XFS Repair Workflow (guidance; dry-run first)', []);
  features[170] = guidanceFeature('info', { cmd: 'tune2fs -l' }, 'Ext4 Metadata Inspector (guidance)', []);
  return { available: Boolean(findmnt || mountinfo), features };
  } catch {
    return emptyCollector();
  }
}
