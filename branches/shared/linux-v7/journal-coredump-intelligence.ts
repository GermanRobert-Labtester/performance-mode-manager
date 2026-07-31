// journal-coredump intelligence — features 51–60.
import {
  cmd, makeFeature, guidanceFeature, emptyCollector,
} from './helpers.js';

async function sampleJournal() {
  const jctl = await cmd('which', ['journalctl'], 1500);
  if (!jctl) {
    return { jctl: null as string | null, recent: null as string | null, kernel: null as string | null, prio: null as string | null, disks: null as string | null };
  }
  const [recent, kernel, prio, disks] = await Promise.all([
    cmd('journalctl', ['-b', '-n', '30', '--no-pager', '-o', 'short-iso'], 8_000),
    cmd('journalctl', ['-k', '-b', '-n', '20', '--no-pager'], 6_000),
    cmd('journalctl', ['-b', '-p', 'err', '-n', '25', '--no-pager'], 6_000),
    cmd('journalctl', ['--disk-usage'], 5_000),
  ]);
  return { jctl, recent, kernel, prio, disks };
}

export async function collectJournalCoredumpIntelligence() {
  try {
    const { jctl, recent, kernel, prio, disks } = await sampleJournal();
    const cores = await cmd('coredumpctl', ['list'], 6_000);
    const errCount = (prio ?? '').split('\n').filter(Boolean).length;
    const features: ReturnType<typeof emptyCollector>['features'] = {};
    features[51] = guidanceFeature('info', { filters: ['_SYSTEMD_UNIT','PRIORITY','BOOT_ID'] }, 'journalctl Query Builder (guidance)', []);
    features[52] = guidanceFeature('info', { cmd: 'journalctl --list-boots' }, 'Boot Log Comparator (guidance)', []);
    features[53] = makeFeature(recent ? 'ok' : 'info', { sample: (recent ?? '').slice(0, 800) }, recent ? 'Unit Log Timeline base sample' : 'journalctl unavailable', []);
    features[54] = guidanceFeature('info', { cmd: 'journalctl -o json-pretty' }, 'Journal Field Explorer (guidance)', []);
    features[55] = makeFeature(kernel ? 'ok' : 'info', { sample: (kernel ?? '').slice(0, 600) }, kernel ? 'Kernel Journal Filter sample' : 'no kernel journal', []);
    features[56] = makeFeature(prio ? (errCount > 10 ? 'warning' : 'ok') : 'info', { errors: errCount }, prio ? 'Priority Heatmap sample (err+)' : 'no priority sample', []);
    features[57] = makeFeature(cores != null ? 'ok' : 'info', { list: (cores ?? '').slice(0, 800) }, cores != null ? 'coredumpctl Browser sample' : 'coredumpctl unavailable', []);
    features[58] = guidanceFeature('info', {}, 'Core-Dump Exporter (guidance)', []);
    features[59] = guidanceFeature('info', { cmd: 'coredumpctl gdb' }, 'Core-Dump Debug Launcher (guidance)', []);
    features[60] = makeFeature(disks ? 'ok' : 'info', { usage: (disks ?? '').trim() }, disks ? 'Journal Storage Auditor' : 'disk-usage unavailable', []);
    return { available: Boolean(jctl || cores), features };
  } catch {
    return emptyCollector();
  }
}
