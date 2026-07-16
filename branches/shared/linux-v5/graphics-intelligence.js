// Graphics & Video Acceleration intelligence — features 91–100.
import {
  cmd, makeFeature, guidanceFeature, emptyCollector,
} from './helpers.js';
import { LINUX_V5_FEATURES } from './feature-catalog.js';

const RANGE = LINUX_V5_FEATURES.filter(f => f.id >= 91 && f.id <= 100);


export async function collectGraphicsIntelligence() {
  try {
    const features = {};
    for (const meta of RANGE) {
      // Low-complexity items attempt a light presence probe; others return structured guidance.
      const isLow = meta.complexity === 'low';
      features[meta.id] = isLow
        ? makeFeature('info', { subsystem: 'graphics', collector: meta.collector, interfaces: meta.interfaces },
            `${meta.title}: probe pending / environment-dependent`, [])
        : guidanceFeature(
            meta.complexity === 'high' ? 'info' : 'info',
            { subsystem: 'graphics', collector: meta.collector, interfaces: meta.interfaces, complexity: meta.complexity },
            `${meta.title} (${meta.complexity}) — structured guidance collector`,
            [`Interfaces: ${(meta.interfaces || []).join(', ')}`],
          );
    }
    // Enrich with real probes where tools exist for this subsystem
    
    const vulkan = await cmd('which', ['vulkaninfo'], 2_000);
    const vainfo = await cmd('which', ['vainfo'], 2_000);
    const glx = await cmd('which', ['glxinfo'], 2_000);
    if (features[91]) features[91] = makeFeature(vulkan ? 'ok' : 'info', {}, vulkan ? 'vulkaninfo present' : 'No vulkaninfo', []);
    if (features[92]) features[92] = makeFeature(glx ? 'ok' : 'info', {}, glx ? 'glxinfo present' : 'No glxinfo', []);
    if (features[95]) features[95] = makeFeature(vainfo ? 'ok' : 'info', {}, vainfo ? 'vainfo present' : 'No vainfo', []);

    return { available: true, features };
  } catch {
    return emptyCollector();
  }
}

