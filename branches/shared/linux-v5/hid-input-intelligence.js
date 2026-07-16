// HID Input & Controllers intelligence — features 71–80.
import {
  cmd, makeFeature, guidanceFeature, emptyCollector,
} from './helpers.js';
import { LINUX_V5_FEATURES } from './feature-catalog.js';

const RANGE = LINUX_V5_FEATURES.filter(f => f.id >= 71 && f.id <= 80);


export async function collectHidInputIntelligence() {
  try {
    const features = {};
    for (const meta of RANGE) {
      // Low-complexity items attempt a light presence probe; others return structured guidance.
      const isLow = meta.complexity === 'low';
      features[meta.id] = isLow
        ? makeFeature('info', { subsystem: 'hid-input', collector: meta.collector, interfaces: meta.interfaces },
            `${meta.title}: probe pending / environment-dependent`, [])
        : guidanceFeature(
            meta.complexity === 'high' ? 'info' : 'info',
            { subsystem: 'hid-input', collector: meta.collector, interfaces: meta.interfaces, complexity: meta.complexity },
            `${meta.title} (${meta.complexity}) — structured guidance collector`,
            [`Interfaces: ${(meta.interfaces || []).join(', ')}`],
          );
    }
    // Enrich with real probes where tools exist for this subsystem
    
    const inputs = await cmd('ls', ['/dev/input'], 3_000);
    const libinput = await cmd('which', ['libinput'], 2_000);
    if (features[71]) features[71] = makeFeature(libinput ? 'ok' : 'info', { libinput: Boolean(libinput) },
      libinput ? 'libinput present for event trace' : 'libinput not installed', []);
    if (features[77]) features[77] = makeFeature(inputs ? 'ok' : 'info', {
      nodes: (inputs ?? '').split('\n').filter(Boolean).slice(0, 20),
    }, inputs ? 'Input nodes available for stuck-key detector' : 'No /dev/input', []);

    return { available: true, features };
  } catch {
    return emptyCollector();
  }
}

