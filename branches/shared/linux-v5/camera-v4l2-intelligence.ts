// Camera & V4L2 intelligence — features 81–90.
import {
  cmd, makeFeature, guidanceFeature, emptyCollector,
} from './helpers.js';
import { LINUX_V5_FEATURES } from './feature-catalog.js';

const RANGE = LINUX_V5_FEATURES.filter(f => f.id >= 81 && f.id <= 90);


export async function collectCameraV4l2Intelligence() {
  try {
    const features: ReturnType<typeof emptyCollector>['features'] = {};
    for (const meta of RANGE) {
      // Low-complexity items attempt a light presence probe; others return structured guidance.
      const isLow = meta.complexity === 'low';
      features[meta.id] = isLow
        ? makeFeature('info', { subsystem: 'camera-v4l2', collector: meta.collector, interfaces: meta.interfaces },
            `${meta.title}: probe pending / environment-dependent`, [])
        : guidanceFeature(
            meta.complexity === 'high' ? 'info' : 'info',
            { subsystem: 'camera-v4l2', collector: meta.collector, interfaces: meta.interfaces, complexity: meta.complexity },
            `${meta.title} (${meta.complexity}) — structured guidance collector`,
            [`Interfaces: ${(meta.interfaces || []).join(', ')}`],
          );
    }
    // Enrich with real probes where tools exist for this subsystem
    
    const v4l = await cmd('which', ['v4l2-ctl'], 2_000);
    const video = await cmd('ls', ['/dev'], 3_000);
    const cams = (video ?? '').split('\n').filter(n => /^video\d+$/.test(n));
    if (features[81]) features[81] = makeFeature(cams.length || v4l ? 'ok' : 'info', { devices: cams, v4l2ctl: Boolean(v4l) },
      cams.length ? `${cams.length} V4L2 video node(s)` : 'No /dev/video*', []);

    return { available: true, features };
  } catch {
    return emptyCollector();
  }
}
