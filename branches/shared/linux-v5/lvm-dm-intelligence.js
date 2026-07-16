// LVM & Device-Mapper intelligence — features 1–10.
import {
  cmd, makeFeature, guidanceFeature, emptyCollector,
} from './helpers.js';


export async function collectLvmDmIntelligence() {
  try {
    const pvs = await cmd('pvs', ['--reportformat', 'json'], 8_000);
    const vgs = await cmd('vgs', ['--reportformat', 'json'], 8_000);
    const lvs = await cmd('lvs', ['--reportformat', 'json', '-a', '-o', '+devices,segtype,data_percent,metadata_percent'], 8_000);
    const dm = await cmd('dmsetup', ['ls', '--tree'], 5_000);
    let pvN = 0, vgN = 0, lvN = 0, thin = [];
    try { pvN = JSON.parse(pvs ?? '{}')?.report?.[0]?.pv?.length ?? 0; } catch { /* */ }
    try { vgN = JSON.parse(vgs ?? '{}')?.report?.[0]?.vg?.length ?? 0; } catch { /* */ }
    try {
      const rows = JSON.parse(lvs ?? '{}')?.report?.[0]?.lv ?? [];
      lvN = rows.length;
      thin = rows.filter(l => /thin|pool/i.test(`${l.segtype ?? ''} ${l.lv_attr ?? ''}`));
    } catch { /* */ }
    const live = Boolean(pvs || vgs || lvs || dm);
    const features = {
      1: makeFeature(pvN ? 'ok' : 'info', { count: pvN }, pvN ? `${pvN} PV(s)` : 'No LVM PVs', []),
      2: makeFeature(vgN ? 'ok' : 'info', { count: vgN }, vgN ? `${vgN} VG(s)` : 'No VGs', []),
      3: makeFeature(lvN || dm ? 'ok' : 'info', { lvCount: lvN, dm: Boolean(dm) }, lvN ? `${lvN} LV(s)` : 'No LVs', []),
      4: makeFeature(thin.length ? 'ok' : 'info', { thin: thin.slice(0, 8) }, thin.length ? `${thin.length} thin-related LV(s)` : 'No thin pools', []),
      5: guidanceFeature('info', { model: 'overcommit forecast' }, 'Thin overcommit forecaster (guidance)', []),
      6: guidanceFeature('info', { cmd: 'lvconvert --test --merge' }, 'Snapshot merge preflight (guidance)', []),
      7: guidanceFeature('info', { tools: ['lvextend', 'resize2fs', 'xfs_growfs'] }, 'Online LV resize safety wizard (guidance)', []),
      8: makeFeature(dm ? 'ok' : 'info', {}, dm ? 'dm-cache advisor: dmsetup present' : 'dmsetup unavailable', []),
      9: guidanceFeature('info', {}, 'dm-integrity journal health (guidance)', []),
      10: guidanceFeature('info', { tools: ['vgcfgbackup'] }, 'LVM metadata recovery drill (guidance)', []),
    };
    return { available: live, features };
  } catch { return emptyCollector(); }
}

