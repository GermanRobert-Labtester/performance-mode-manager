// HID Input & Controllers intelligence — features 71–80.
import {
  cmd, makeFeature, emptyCollector,
} from './helpers.js';
import { seedGuidanceFeatures } from './seed-features.js';
import { LINUX_V5_FEATURES } from './feature-catalog.js';

const RANGE = LINUX_V5_FEATURES.filter(f => f.id >= 71 && f.id <= 80);


export async function collectHidInputIntelligence() {
  try {
    const features = seedGuidanceFeatures(RANGE, 'hid-input');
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
