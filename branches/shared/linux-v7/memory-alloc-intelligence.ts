// memory-alloc intelligence — features 71–80.
import { cmd, emptyCollector } from './helpers.js';
import { buildMemoryAllocFeatures } from './memory-alloc-features.js';

async function sampleMemoryTools() {
  const [vmstat, slab, smem, numa, psi, ksm, oom] = await Promise.all([
    cmd('vmstat', ['1', '2'], 5_000),
    cmd('which', ['slabtop'], 1500),
    cmd('which', ['smem'], 1500),
    cmd('numastat', [], 4_000),
    cmd('cat', ['/proc/pressure/memory'], 2_000),
    cmd('cat', ['/sys/kernel/mm/ksm/run'], 2_000),
    cmd('journalctl', ['-b', '-k', '-g', 'Out of memory|Killed process', '-n', '20', '--no-pager'], 6_000),
  ]);
  return { vmstat, slab, smem, numa, psi, ksm, oom };
}

export async function collectMemoryAllocIntelligence() {
  try {
    const sample = await sampleMemoryTools();
    const features = buildMemoryAllocFeatures(sample);
    return {
      available: Boolean(sample.vmstat || sample.psi || sample.numa),
      features,
    };
  } catch {
    return emptyCollector();
  }
}
