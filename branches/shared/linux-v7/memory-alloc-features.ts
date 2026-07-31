import { makeFeature, guidanceFeature, type FeatureMap } from './helpers.js';

export function buildMemoryAllocFeatures(sample: {
  readonly vmstat: string | null;
  readonly slab: string | null;
  readonly smem: string | null;
  readonly numa: string | null;
  readonly psi: string | null;
  readonly ksm: string | null;
  readonly oom: string | null;
}): FeatureMap {
  const { vmstat, slab, smem, numa, psi, ksm, oom } = sample;
  const oomHit = Boolean(oom && /Killed process|Out of memory/i.test(oom));
  return {
    71: makeFeature(smem ? 'ok' : 'info', { present: Boolean(smem) }, smem ? 'smem Dashboard ready' : 'smem not installed', []),
    72: makeFeature(vmstat ? 'ok' : 'info', { sample: (vmstat ?? '').slice(0, 400) }, vmstat ? 'vmstat Monitor sample' : 'vmstat unavailable', []),
    73: makeFeature(slab ? 'ok' : 'info', { present: Boolean(slab) }, slab ? 'slabtop Viewer available' : 'slabtop missing', []),
    74: makeFeature(numa ? 'ok' : 'info', { sample: (numa ?? '').slice(0, 500) }, numa ? 'numastat Inspector sample' : 'numastat unavailable', []),
    75: guidanceFeature('info', { cmd: 'numactl --membind' }, 'mempolicy Editor (guidance)', []),
    76: guidanceFeature('info', { path: '/proc/kpageflags' }, 'page-types Analyzer (guidance)', []),
    77: guidanceFeature('info', { path: '/proc/<pid>/pagemap' }, 'pagemap Explorer (guidance)', []),
    78: makeFeature(oomHit ? 'warning' : (oom ? 'ok' : 'info'), { events: (oom ?? '').slice(0, 600) }, oom ? 'OOM Event Timeline sample' : 'no OOM journal sample', []),
    79: makeFeature(psi ? 'ok' : 'info', { psi: (psi ?? '').trim() }, psi ? 'PSI Memory Pressure Viewer' : 'PSI unavailable', []),
    80: makeFeature(ksm != null ? 'ok' : 'info', { run: (ksm ?? '').trim() }, ksm != null ? `KSM Status Monitor: run=${(ksm ?? '').trim()}` : 'KSM sysfs missing', []),
  };
}
