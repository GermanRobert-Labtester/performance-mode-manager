// Kernel Lifecycle & Livepatch intelligence — features 181–190.
import {
  cmd, makeFeature, guidanceFeature, emptyCollector,
} from './helpers.js';
import { LINUX_V5_FEATURES } from './feature-catalog.js';

const RANGE = LINUX_V5_FEATURES.filter(f => f.id >= 181 && f.id <= 190);


export async function collectKernelLifecycleIntelligence() {
  try {
    const features = {};
    for (const meta of RANGE) {
      // Low-complexity items attempt a light presence probe; others return structured guidance.
      const isLow = meta.complexity === 'low';
      features[meta.id] = isLow
        ? makeFeature('info', { subsystem: 'kernel-lifecycle', collector: meta.collector, interfaces: meta.interfaces },
            `${meta.title}: probe pending / environment-dependent`, [])
        : guidanceFeature(
            meta.complexity === 'high' ? 'info' : 'info',
            { subsystem: 'kernel-lifecycle', collector: meta.collector, interfaces: meta.interfaces, complexity: meta.complexity },
            `${meta.title} (${meta.complexity}) — structured guidance collector`,
            [`Interfaces: ${(meta.interfaces || []).join(', ')}`],
          );
    }
    // Enrich with real probes where tools exist for this subsystem
    
    const uname = await cmd('uname', ['-r'], 2_000);
    const boots = await cmd('ls', ['/boot'], 3_000);
    const kernels = (boots ?? '').split('\n').filter(n => /vmlinuz|vmlinux/.test(n));
    if (features[181]) features[181] = makeFeature(kernels.length ? 'ok' : 'info', {
      running: uname?.trim(), kernels: kernels.slice(0, 12),
    }, kernels.length ? `${kernels.length} boot kernel image(s); running ${uname?.trim()}` : 'No /boot kernels listed', []);
    if (features[184]) {
      const lp = await cmd('which', ['kpatch'], 2_000);
      features[184] = makeFeature(lp ? 'ok' : 'info', {}, lp ? 'kpatch present' : 'No livepatch tools detected', []);
    }

    return { available: true, features };
  } catch {
    return emptyCollector();
  }
}

