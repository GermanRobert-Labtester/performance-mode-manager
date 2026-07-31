// Kernel Lifecycle & Livepatch intelligence — features 181–190.
import {
  cmd, makeFeature, emptyCollector,
} from './helpers.js';
import { seedGuidanceFeatures } from './seed-features.js';
import { LINUX_V5_FEATURES } from './feature-catalog.js';

const RANGE = LINUX_V5_FEATURES.filter(f => f.id >= 181 && f.id <= 190);


export async function collectKernelLifecycleIntelligence() {
  try {
    const features = seedGuidanceFeatures(RANGE, 'kernel-lifecycle');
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
