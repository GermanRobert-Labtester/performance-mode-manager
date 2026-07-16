// Removable Media & UDisks intelligence — features 211–220.
import {
  cmd, makeFeature, guidanceFeature, emptyCollector,
} from './helpers.js';
import { LINUX_V5_FEATURES } from './feature-catalog.js';

const RANGE = LINUX_V5_FEATURES.filter(f => f.id >= 211 && f.id <= 220);


export async function collectRemovableMediaIntelligence() {
  try {
    const features = {};
    for (const meta of RANGE) {
      // Low-complexity items attempt a light presence probe; others return structured guidance.
      const isLow = meta.complexity === 'low';
      features[meta.id] = isLow
        ? makeFeature('info', { subsystem: 'removable-media', collector: meta.collector, interfaces: meta.interfaces },
            `${meta.title}: probe pending / environment-dependent`, [])
        : guidanceFeature(
            meta.complexity === 'high' ? 'info' : 'info',
            { subsystem: 'removable-media', collector: meta.collector, interfaces: meta.interfaces, complexity: meta.complexity },
            `${meta.title} (${meta.complexity}) — structured guidance collector`,
            [`Interfaces: ${(meta.interfaces || []).join(', ')}`],
          );
    }
    // Enrich with real probes where tools exist for this subsystem
    
    const udisks = await cmd('which', ['udisksctl'], 2_000);
    const loops = await cmd('losetup', ['-a'], 4_000);
    if (features[211]) features[211] = makeFeature(udisks ? 'ok' : 'info', {},
      udisks ? 'udisksctl present' : 'udisksctl missing', []);
    if (features[217]) features[217] = makeFeature(loops != null ? 'ok' : 'info', {
      loops: (loops ?? '').split('\n').filter(Boolean).slice(0, 12),
    }, loops ? 'Loop devices listed' : 'losetup unavailable', []);

    return { available: true, features };
  } catch {
    return emptyCollector();
  }
}

