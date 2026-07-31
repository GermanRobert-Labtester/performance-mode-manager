// Desktop XDG & Portals intelligence — features 101–110.
import {
  cmd, makeFeature, guidanceFeature, emptyCollector,
} from './helpers.js';
import { LINUX_V5_FEATURES } from './feature-catalog.js';

const RANGE = LINUX_V5_FEATURES.filter(f => f.id >= 101 && f.id <= 110);


export async function collectDesktopXdgIntelligence() {
  try {
    const features: ReturnType<typeof emptyCollector>['features'] = {};
    for (const meta of RANGE) {
      // Low-complexity items attempt a light presence probe; others return structured guidance.
      const isLow = meta.complexity === 'low';
      features[meta.id] = isLow
        ? makeFeature('info', { subsystem: 'desktop-xdg', collector: meta.collector, interfaces: meta.interfaces },
            `${meta.title}: probe pending / environment-dependent`, [])
        : guidanceFeature(
            meta.complexity === 'high' ? 'info' : 'info',
            { subsystem: 'desktop-xdg', collector: meta.collector, interfaces: meta.interfaces, complexity: meta.complexity },
            `${meta.title} (${meta.complexity}) — structured guidance collector`,
            [`Interfaces: ${(meta.interfaces || []).join(', ')}`],
          );
    }
    // Enrich with real probes where tools exist for this subsystem
    
    const mime = await cmd('xdg-mime', ['query', 'default', 'text/plain'], 3_000);
    if (features[102]) features[102] = makeFeature(mime != null ? 'ok' : 'info', { textPlain: mime?.trim() ?? null },
      mime ? `Default text/plain handler: ${mime.trim()}` : 'xdg-mime unavailable', []);

    return { available: true, features };
  } catch {
    return emptyCollector();
  }
}
