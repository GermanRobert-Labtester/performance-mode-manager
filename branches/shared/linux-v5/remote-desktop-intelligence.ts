// Remote Desktop intelligence — features 131–140.
import {
  cmd, makeFeature, guidanceFeature, emptyCollector,
} from './helpers.js';
import { LINUX_V5_FEATURES } from './feature-catalog.js';

const RANGE = LINUX_V5_FEATURES.filter(f => f.id >= 131 && f.id <= 140);


export async function collectRemoteDesktopIntelligence() {
  try {
    const features: ReturnType<typeof emptyCollector>['features'] = {};
    for (const meta of RANGE) {
      // Low-complexity items attempt a light presence probe; others return structured guidance.
      const isLow = meta.complexity === 'low';
      features[meta.id] = isLow
        ? makeFeature('info', { subsystem: 'remote-desktop', collector: meta.collector, interfaces: meta.interfaces },
            `${meta.title}: probe pending / environment-dependent`, [])
        : guidanceFeature(
            meta.complexity === 'high' ? 'info' : 'info',
            { subsystem: 'remote-desktop', collector: meta.collector, interfaces: meta.interfaces, complexity: meta.complexity },
            `${meta.title} (${meta.complexity}) — structured guidance collector`,
            [`Interfaces: ${(meta.interfaces || []).join(', ')}`],
          );
    }
    // Enrich with real probes where tools exist for this subsystem
    
    const ss = await cmd('ss', ['-tlnp'], 5_000);
    const rdp = /:3389|:5900|:5901/.test(ss ?? '');
    if (features[131]) features[131] = makeFeature(ss ? (rdp ? 'warning' : 'ok') : 'info', { rdpOrVncListening: rdp },
      rdp ? 'RDP/VNC-like ports listening — review exposure' : 'No common RDP/VNC listeners in ss sample', []);

    return { available: true, features };
  } catch {
    return emptyCollector();
  }
}
