// lvm-crypt-dm intelligence — features 151–160.
import {
  cmd, makeFeature, guidanceFeature, emptyCollector,
} from './helpers.js';

export async function collectLvmCryptDmIntelligence() {
  try {

  const vgs = await cmd('vgs', ['--reportformat', 'json'], 5_000);
  const lvs = await cmd('lvs', ['--reportformat', 'json'], 5_000);
  const dm = await cmd('dmsetup', ['table'], 5_000);
  const clevis = await cmd('which', ['clevis'], 1500);
  const features: ReturnType<typeof emptyCollector>['features'] = {};
  features[151] = makeFeature(vgs || lvs ? 'ok' : 'info', { vgs: (vgs ?? '').slice(0, 400), lvs: (lvs ?? '').slice(0, 400) }, vgs || lvs ? 'LVM Volume Designer inventory' : 'LVM tools unavailable', []);
  features[152] = guidanceFeature('info', {}, 'LVM Snapshot Manager (guidance)', []);
  features[153] = makeFeature(lvs && /thin|pool/i.test(lvs) ? 'ok' : 'info', {}, 'Thin-Pool Monitor scaffold', []);
  features[154] = makeFeature(dm && /crypt/i.test(dm || '') ? 'ok' : 'info', { sample: (dm ?? '').slice(0, 400) }, 'dm-crypt Inspector sample', []);
  features[155] = guidanceFeature('info', { cmd: 'cryptsetup' }, 'cryptsetup Workflow Builder (guidance)', []);
  features[156] = guidanceFeature('info', { cmd: 'cryptsetup luksDump' }, 'LUKS Metadata Viewer (guidance)', []);
  features[157] = makeFeature(clevis ? 'ok' : 'info', { present: Boolean(clevis) }, 'Clevis Enrollment Manager readiness', []);
  features[158] = guidanceFeature('info', { cmd: 'vdostats' }, 'VDO Statistics Viewer (guidance)', []);
  features[159] = guidanceFeature('info', {}, 'dm-integrity Monitor (guidance)', []);
  features[160] = makeFeature(dm != null ? 'ok' : 'info', { sample: (dm ?? '').slice(0, 500) }, 'Device-Mapper Dependency Graph base', []);
  return { available: Boolean(vgs || lvs || dm), features };
  } catch {
    return emptyCollector();
  }
}
