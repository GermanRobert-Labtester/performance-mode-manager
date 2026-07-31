// Graphics & Video Acceleration intelligence — features 91–100.
import {
  cmd, makeFeature, emptyCollector,
} from './helpers.js';
import { seedGuidanceFeatures } from './seed-features.js';
import { LINUX_V5_FEATURES } from './feature-catalog.js';

const RANGE = LINUX_V5_FEATURES.filter(f => f.id >= 91 && f.id <= 100);


export async function collectGraphicsIntelligence() {
  try {
    const features = seedGuidanceFeatures(RANGE, 'graphics');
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
