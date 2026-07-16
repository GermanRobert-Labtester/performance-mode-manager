// memory-alloc intelligence — features 71–80.
import {
  cmd, makeFeature, guidanceFeature, emptyCollector,
} from './helpers.js';

export async function collectMemoryAllocIntelligence() {
  try {

  const vmstat = await cmd('vmstat', ['1', '2'], 5_000);
  const slab = await cmd('which', ['slabtop'], 1500);
  const smem = await cmd('which', ['smem'], 1500);
  const numa = await cmd('numastat', [], 4_000);
  const psi = await cmd('cat', ['/proc/pressure/memory'], 2_000);
  const ksm = await cmd('cat', ['/sys/kernel/mm/ksm/run'], 2_000);
  const oom = await cmd('journalctl', ['-b', '-k', '-g', 'Out of memory|Killed process', '-n', '20', '--no-pager'], 6_000);
  const features = {};
  features[71] = makeFeature(smem ? 'ok' : 'info', { present: Boolean(smem) }, smem ? 'smem Dashboard ready' : 'smem not installed', []);
  features[72] = makeFeature(vmstat ? 'ok' : 'info', { sample: (vmstat ?? '').slice(0, 400) }, vmstat ? 'vmstat Monitor sample' : 'vmstat unavailable', []);
  features[73] = makeFeature(slab ? 'ok' : 'info', { present: Boolean(slab) }, slab ? 'slabtop Viewer available' : 'slabtop missing', []);
  features[74] = makeFeature(numa ? 'ok' : 'info', { sample: (numa ?? '').slice(0, 500) }, numa ? 'numastat Inspector sample' : 'numastat unavailable', []);
  features[75] = guidanceFeature('info', { cmd: 'numactl --membind' }, 'mempolicy Editor (guidance)', []);
  features[76] = guidanceFeature('info', { path: '/proc/kpageflags' }, 'page-types Analyzer (guidance)', []);
  features[77] = guidanceFeature('info', { path: '/proc/<pid>/pagemap' }, 'pagemap Explorer (guidance)', []);
  features[78] = makeFeature(oom && /Killed process|Out of memory/i.test(oom) ? 'warning' : (oom ? 'ok' : 'info'), { events: (oom ?? '').slice(0, 600) }, oom ? 'OOM Event Timeline sample' : 'no OOM journal sample', []);
  features[79] = makeFeature(psi ? 'ok' : 'info', { psi: (psi ?? '').trim() }, psi ? 'PSI Memory Pressure Viewer' : 'PSI unavailable', []);
  features[80] = makeFeature(ksm != null ? 'ok' : 'info', { run: (ksm ?? '').trim() }, ksm != null ? `KSM Status Monitor: run=${(ksm ?? '').trim()}` : 'KSM sysfs missing', []);
  return { available: Boolean(vmstat || psi || numa), features };
  } catch {
    return emptyCollector();
  }
}
