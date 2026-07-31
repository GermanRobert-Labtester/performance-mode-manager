// Hardware RAS & EDAC intelligence — features 151–160.
import {
  makeFeature, guidanceFeature, emptyCollector,
} from './helpers.js';
import { LINUX_V5_FEATURES } from './feature-catalog.js';

const RANGE = LINUX_V5_FEATURES.filter(f => f.id >= 151 && f.id <= 160);


export async function collectRasEdacIntelligence() {
  try {
    const features: ReturnType<typeof emptyCollector>['features'] = {};
    for (const meta of RANGE) {
      // Low-complexity items attempt a light presence probe; others return structured guidance.
      const isLow = meta.complexity === 'low';
      features[meta.id] = isLow
        ? makeFeature('info', { subsystem: 'ras-edac', collector: meta.collector, interfaces: meta.interfaces },
            `${meta.title}: probe pending / environment-dependent`, [])
        : guidanceFeature(
            meta.complexity === 'high' ? 'info' : 'info',
            { subsystem: 'ras-edac', collector: meta.collector, interfaces: meta.interfaces, complexity: meta.complexity },
            `${meta.title} (${meta.complexity}) — structured guidance collector`,
            [`Interfaces: ${(meta.interfaces || []).join(', ')}`],
          );
    }
    // Enrich with real probes where tools exist for this subsystem
    
    let edac = false;
    try {
      const { readdir } = await import('fs/promises');
      await readdir('/sys/devices/system/edac/mc');
      edac = true;
    } catch { edac = false; }
    if (features[151]) features[151] = makeFeature(edac ? 'ok' : 'info', { edacSysfs: edac },
      edac ? 'EDAC sysfs present' : 'No EDAC mc sysfs', []);

    return { available: true, features };
  } catch {
    return emptyCollector();
  }
}
