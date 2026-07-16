// Android & Mobile Integration intelligence — features 231–240.
import {
  cmd, makeFeature, guidanceFeature, emptyCollector,
} from './helpers.js';
import { LINUX_V5_FEATURES } from './feature-catalog.js';

const RANGE = LINUX_V5_FEATURES.filter(f => f.id >= 231 && f.id <= 240);


export async function collectAndroidMobileIntelligence() {
  try {
    const features = {};
    for (const meta of RANGE) {
      // Low-complexity items attempt a light presence probe; others return structured guidance.
      const isLow = meta.complexity === 'low';
      features[meta.id] = isLow
        ? makeFeature('info', { subsystem: 'android-mobile', collector: meta.collector, interfaces: meta.interfaces },
            `${meta.title}: probe pending / environment-dependent`, [])
        : guidanceFeature(
            meta.complexity === 'high' ? 'info' : 'info',
            { subsystem: 'android-mobile', collector: meta.collector, interfaces: meta.interfaces, complexity: meta.complexity },
            `${meta.title} (${meta.complexity}) — structured guidance collector`,
            [`Interfaces: ${(meta.interfaces || []).join(', ')}`],
          );
    }
    // Enrich with real probes where tools exist for this subsystem
    
    const adb = await cmd('which', ['adb'], 2_000);
    const waydroid = await cmd('which', ['waydroid'], 2_000);
    const scrcpy = await cmd('which', ['scrcpy'], 2_000);
    let devices = null;
    if (adb) devices = await cmd('adb', ['devices', '-l'], 5_000);
    if (features[231]) features[231] = makeFeature(adb ? 'ok' : 'info', {
      devices: devices?.slice(0, 400) ?? null,
    }, adb ? 'adb present' : 'adb not installed', []);
    if (features[235]) features[235] = makeFeature(waydroid ? 'ok' : 'info', {},
      waydroid ? 'waydroid present' : 'waydroid not installed', []);
    if (features[237]) features[237] = makeFeature(scrcpy ? 'ok' : 'info', {},
      scrcpy ? 'scrcpy present' : 'scrcpy not installed', []);

    return { available: true, features };
  } catch {
    return emptyCollector();
  }
}

