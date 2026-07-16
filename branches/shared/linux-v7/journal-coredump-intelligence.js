// journal-coredump intelligence — features 51–60.
import {
  cmd, makeFeature, guidanceFeature, emptyCollector,
} from './helpers.js';

export async function collectJournalCoredumpIntelligence() {
  try {

  const jctl = await cmd('which', ['journalctl'], 1500);
  const recent = jctl ? await cmd('journalctl', ['-b', '-n', '30', '--no-pager', '-o', 'short-iso'], 8_000) : null;
  const kernel = jctl ? await cmd('journalctl', ['-k', '-b', '-n', '20', '--no-pager'], 6_000) : null;
  const prio = jctl ? await cmd('journalctl', ['-b', '-p', 'err', '-n', '25', '--no-pager'], 6_000) : null;
  const disks = jctl ? await cmd('journalctl', ['--disk-usage'], 5_000) : null;
  const cores = await cmd('coredumpctl', ['list'], 6_000);
  const features = {};
  features[51] = guidanceFeature('info', { filters: ['_SYSTEMD_UNIT','PRIORITY','BOOT_ID'] }, 'journalctl Query Builder (guidance)', []);
  features[52] = guidanceFeature('info', { cmd: 'journalctl --list-boots' }, 'Boot Log Comparator (guidance)', []);
  features[53] = makeFeature(recent ? 'ok' : 'info', { sample: (recent ?? '').slice(0, 800) }, recent ? 'Unit Log Timeline base sample' : 'journalctl unavailable', []);
  features[54] = guidanceFeature('info', { cmd: 'journalctl -o json-pretty' }, 'Journal Field Explorer (guidance)', []);
  features[55] = makeFeature(kernel ? 'ok' : 'info', { sample: (kernel ?? '').slice(0, 600) }, kernel ? 'Kernel Journal Filter sample' : 'no kernel journal', []);
  features[56] = makeFeature(prio ? (prio.split('\n').filter(Boolean).length > 10 ? 'warning' : 'ok') : 'info', { errors: (prio ?? '').split('\n').filter(Boolean).length }, prio ? 'Priority Heatmap sample (err+)' : 'no priority sample', []);
  features[57] = makeFeature(cores != null ? 'ok' : 'info', { list: (cores ?? '').slice(0, 800) }, cores != null ? 'coredumpctl Browser sample' : 'coredumpctl unavailable', []);
  features[58] = guidanceFeature('info', {}, 'Core-Dump Exporter (guidance)', []);
  features[59] = guidanceFeature('info', { cmd: 'coredumpctl gdb' }, 'Core-Dump Debug Launcher (guidance)', []);
  features[60] = makeFeature(disks ? 'ok' : 'info', { usage: (disks ?? '').trim() }, disks ? 'Journal Storage Auditor' : 'disk-usage unavailable', []);
  return { available: Boolean(jctl || cores), features };
  } catch {
    return emptyCollector();
  }
}
