// Gaming Wine & Proton intelligence — features 121–130.
import {
  cmd, makeFeature, guidanceFeature, emptyCollector,
} from './helpers.js';
import { LINUX_V5_FEATURES } from './feature-catalog.js';

const RANGE = LINUX_V5_FEATURES.filter(f => f.id >= 121 && f.id <= 130);


export async function collectGamingIntelligence() {
  try {
    const features: ReturnType<typeof emptyCollector>['features'] = {};
    for (const meta of RANGE) {
      // Low-complexity items attempt a light presence probe; others return structured guidance.
      const isLow = meta.complexity === 'low';
      features[meta.id] = isLow
        ? makeFeature('info', { subsystem: 'gaming', collector: meta.collector, interfaces: meta.interfaces },
            `${meta.title}: probe pending / environment-dependent`, [])
        : guidanceFeature(
            meta.complexity === 'high' ? 'info' : 'info',
            { subsystem: 'gaming', collector: meta.collector, interfaces: meta.interfaces, complexity: meta.complexity },
            `${meta.title} (${meta.complexity}) — structured guidance collector`,
            [`Interfaces: ${(meta.interfaces || []).join(', ')}`],
          );
    }
    // Enrich with real probes where tools exist for this subsystem
    
    const gamemode = await cmd('which', ['gamemoded'], 2_000);
    if (features[125]) features[125] = makeFeature(gamemode ? 'ok' : 'info', {},
      gamemode ? 'gamemoded present' : 'GameMode not installed', []);

    return { available: true, features };
  } catch {
    return emptyCollector();
  }
}
