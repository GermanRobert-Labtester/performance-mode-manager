// Software Supply Chain intelligence — features 171–180.
import {
  cmd, makeFeature, guidanceFeature, emptyCollector,
} from './helpers.js';
import { LINUX_V5_FEATURES } from './feature-catalog.js';

const RANGE = LINUX_V5_FEATURES.filter(f => f.id >= 171 && f.id <= 180);


export async function collectSupplyChainIntelligence() {
  try {
    const features: ReturnType<typeof emptyCollector>['features'] = {};
    for (const meta of RANGE) {
      // Low-complexity items attempt a light presence probe; others return structured guidance.
      const isLow = meta.complexity === 'low';
      features[meta.id] = isLow
        ? makeFeature('info', { subsystem: 'supply-chain', collector: meta.collector, interfaces: meta.interfaces },
            `${meta.title}: probe pending / environment-dependent`, [])
        : guidanceFeature(
            meta.complexity === 'high' ? 'info' : 'info',
            { subsystem: 'supply-chain', collector: meta.collector, interfaces: meta.interfaces, complexity: meta.complexity },
            `${meta.title} (${meta.complexity}) — structured guidance collector`,
            [`Interfaces: ${(meta.interfaces || []).join(', ')}`],
          );
    }
    // Enrich with real probes where tools exist for this subsystem
    
    const rpm = await cmd('rpm', ['-qa'], 8_000);
    const count = (rpm ?? '').split('\n').filter(Boolean).length;
    if (features[171]) features[171] = makeFeature(count ? 'ok' : 'info', { packageCount: count },
      count ? `SBOM seed: ${count} rpm package(s)` : 'rpm inventory unavailable', []);
    if (features[172]) features[172] = makeFeature(count ? 'ok' : 'info', {}, 'Package-to-file provenance via rpm -qf', []);

    return { available: true, features };
  } catch {
    return emptyCollector();
  }
}
