// LVM & Device-Mapper intelligence — features 1–10.
import {
  cmd, makeFeature, guidanceFeature, emptyCollector,
} from './helpers.js';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function lvmRows(text: string | null, key: 'pv' | 'vg' | 'lv'): Record<string, unknown>[] {
  try {
    const parsed: unknown = JSON.parse(text ?? '{}');
    if (!isRecord(parsed) || !Array.isArray(parsed.report) || !isRecord(parsed.report[0])) return [];
    const rows = parsed.report[0][key];
    return Array.isArray(rows) ? rows.filter(isRecord).slice(0, 500) : [];
  } catch {
    return [];
  }
}

export async function collectLvmDmIntelligence() {
  try {
    const pvs = await cmd('pvs', ['--reportformat', 'json'], 8_000);
    const vgs = await cmd('vgs', ['--reportformat', 'json'], 8_000);
    const lvs = await cmd('lvs', ['--reportformat', 'json', '-a', '-o', '+devices,segtype,data_percent,metadata_percent'], 8_000);
    const dm = await cmd('dmsetup', ['ls', '--tree'], 5_000);
    const pvN = lvmRows(pvs, 'pv').length;
    const vgN = lvmRows(vgs, 'vg').length;
    const lvRows = lvmRows(lvs, 'lv');
    const lvN = lvRows.length;
    const thin = lvRows.filter(row => /thin|pool/i.test(`${String(row.segtype ?? '')} ${String(row.lv_attr ?? '')}`));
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
