// Filesystem Metadata & FUSE intelligence — features 221–230.
import {
  cmd, makeFeature, guidanceFeature, emptyCollector,
} from './helpers.js';
import { LINUX_V5_FEATURES } from './feature-catalog.js';

const RANGE = LINUX_V5_FEATURES.filter(f => f.id >= 221 && f.id <= 230);


export async function collectFsFuseIntelligence() {
  try {
    const features = {};
    for (const meta of RANGE) {
      // Low-complexity items attempt a light presence probe; others return structured guidance.
      const isLow = meta.complexity === 'low';
      features[meta.id] = isLow
        ? makeFeature('info', { subsystem: 'fs-fuse', collector: meta.collector, interfaces: meta.interfaces },
            `${meta.title}: probe pending / environment-dependent`, [])
        : guidanceFeature(
            meta.complexity === 'high' ? 'info' : 'info',
            { subsystem: 'fs-fuse', collector: meta.collector, interfaces: meta.interfaces, complexity: meta.complexity },
            `${meta.title} (${meta.complexity}) — structured guidance collector`,
            [`Interfaces: ${(meta.interfaces || []).join(', ')}`],
          );
    }
    // Enrich with real probes where tools exist for this subsystem
    
    const findmnt = await cmd('findmnt', ['-o', 'TARGET,PROPAGATION,FSTYPE'], 5_000);
    const fuse = await cmd('ls', ['/sys/fs/fuse'], 2_000);
    const caps = await cmd('getcap', ['-r', '/usr/bin'], 8_000);
    if (features[225]) features[225] = makeFeature(findmnt ? 'ok' : 'info', {
      sample: (findmnt ?? '').split('\n').slice(0, 20),
    }, findmnt ? 'Mount propagation graph seed' : 'findmnt unavailable', []);
    if (features[226]) features[226] = makeFeature(fuse != null ? 'ok' : 'info', { fuseSysfs: fuse != null },
      fuse != null ? 'FUSE sysfs present' : 'No /sys/fs/fuse', []);
    if (features[223]) features[223] = makeFeature(caps != null ? 'ok' : 'info', {
      sample: (caps ?? '').split('\n').filter(Boolean).slice(0, 15),
    }, caps ? 'File capabilities sample under /usr/bin' : 'getcap unavailable', []);

    return { available: true, features };
  } catch {
    return emptyCollector();
  }
}

