// media-automount intelligence — features 81–90.
import {
  cmd, makeFeature, guidanceFeature, emptyCollector,
} from './helpers.js';

export async function collectMediaAutomountIntelligence() {
  try {
  const lsblk = await cmd('lsblk', ['-o', 'NAME,LABEL,UUID,FSTYPE,MOUNTPOINT,RM,HOTPLUG,TRAN', '-J'], 6_000);
  const findmnt = await cmd('findmnt', ['-J'], 5_000);
  const journal = await cmd('journalctl', ['-b', '--no-pager', '-u', 'udisks2', '-n', '40'], 8_000);
  const lines = (journal ?? '').split('\n').filter(Boolean);
  const fails = lines.filter(l => /fail|error|denied|timeout/i.test(l));
  let labels = [];
  try {
    const j = lsblk ? JSON.parse(lsblk) : null;
    const walk = (arr) => {
      for (const d of arr ?? []) {
        if (d.label) labels.push(d.label);
        if (d.children) walk(d.children);
      }
    };
    walk(j?.blockdevices);
  } catch { /* ignore */ }
  const dupes = labels.filter((l, i) => labels.indexOf(l) !== i);
  const features = {};
  features[81] = guidanceFeature('info', {}, 'Removable media policy manager — per-device automount (guidance)', []);
  features[82] = guidanceFeature('info', { note: 'Check dirty writeback / lsof on mount' },
    'Unsafe removal risk indicator — pending writes before eject', []);
  features[83] = makeFeature(fails.length ? 'warning' : (lines.length ? 'ok' : 'info'),
    { failures: fails.slice(-10), sample: lines.slice(-10) },
    fails.length ? `Automount failure explainer: ${fails.length} udisks2 issue line(s)` : 'No automount failures in sample', []);
  features[84] = guidanceFeature('info', {}, 'Stable mount-point manager — predictable paths (guidance)', []);
  features[85] = guidanceFeature('info', { flag: 'ro,noexec,nodev,nosuid' },
    'Read-only mount shortcut for untrusted media (guidance)', []);
  features[86] = guidanceFeature('info', {}, 'Foreign filesystem compatibility check — NTFS/exFAT features (guidance)', []);
  features[87] = guidanceFeature('info', {}, 'Removable media performance test — sustained R/W (guidance)', []);
  features[88] = makeFeature(dupes.length ? 'warning' : 'ok',
    { labels: [...new Set(labels)].slice(0, 20), duplicates: [...new Set(dupes)] },
    dupes.length ? `Duplicate volume labels: ${[...new Set(dupes)].join(', ')}` : 'No duplicate volume labels detected', []);
  features[89] = makeFeature(lines.length ? 'ok' : 'info',
    { events: lines.slice(-12) }, 'Media usage history sample (udisks2 journal)', []);
  features[90] = guidanceFeature('info', { tools: ['udisksctl power-off', 'eject', 'umount'] },
    'Device ejection orchestrator — unmount dependents then power-off', []);
  return { available: Boolean(lsblk || findmnt || lines.length), features };
  } catch {
    return emptyCollector();
  }
}
