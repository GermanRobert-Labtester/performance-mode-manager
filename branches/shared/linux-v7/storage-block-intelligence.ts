// storage-block intelligence — features 141–150.
import {
  cmd, makeFeature, guidanceFeature, emptyCollector,
} from './helpers.js';

export async function collectStorageBlockIntelligence() {
  try {

  const lsblk = await cmd('lsblk', ['-o', 'NAME,SIZE,TYPE,FSTYPE,MOUNTPOINT,PKNAME', '-J'], 6_000);
  const blkid = await cmd('blkid', [], 5_000);
  const iostat = await cmd('iostat', ['-xz', '1', '1'], 5_000);
  const dmsetup = await cmd('dmsetup', ['ls'], 4_000);
  const multipath = await cmd('multipath', ['-ll'], 4_000);
  const fio = await cmd('which', ['fio'], 1500);
  const features: ReturnType<typeof emptyCollector>['features'] = {};
  features[141] = makeFeature(lsblk ? 'ok' : 'info', { sample: (lsblk ?? '').slice(0, 800) }, lsblk ? 'lsblk Topology Viewer sample' : 'lsblk unavailable', []);
  features[142] = makeFeature(blkid ? 'ok' : 'info', { sample: (blkid ?? '').slice(0, 600) }, blkid ? 'blkid Metadata Inspector sample' : 'blkid unavailable', []);
  features[143] = guidanceFeature('info', { cmd: 'blockdev --getbsz' }, 'blockdev Parameter Editor (guidance)', []);
  features[144] = makeFeature(iostat ? 'ok' : 'info', { sample: (iostat ?? '').slice(0, 600) }, iostat ? 'iostat Storage Dashboard sample' : 'iostat unavailable', []);
  features[145] = guidanceFeature('info', { cmd: 'blktrace' }, 'blktrace Capture Tool (guidance)', []);
  features[146] = guidanceFeature('info', { cmd: 'blkparse' }, 'blkparse Timeline Viewer (guidance)', []);
  features[147] = makeFeature(fio ? 'ok' : 'info', { present: Boolean(fio) }, 'fio Workload Builder readiness', []);
  features[148] = makeFeature(dmsetup != null ? 'ok' : 'info', { sample: (dmsetup ?? '').slice(0, 400) }, dmsetup != null ? 'Device-Mapper Tree Viewer base' : 'dmsetup unavailable', []);
  features[149] = makeFeature(dmsetup != null ? 'ok' : 'info', {}, 'dmsetup Frontend inventory', []);
  features[150] = makeFeature(multipath != null ? 'ok' : 'info', { sample: (multipath ?? '').slice(0, 400) }, multipath != null ? 'Multipath Status Monitor sample' : 'multipath unavailable', []);
  return { available: Boolean(lsblk || blkid || iostat), features };
  } catch {
    return emptyCollector();
  }
}
