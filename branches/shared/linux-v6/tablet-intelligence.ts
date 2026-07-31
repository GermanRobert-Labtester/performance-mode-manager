// tablets intelligence — features 41–50.
import {
  cmd, makeFeature, guidanceFeature, emptyCollector,
} from './helpers.js';

export async function collectTabletIntelligence() {
  try {
  const libwacom = await cmd('which', ['libwacom-list-local-devices'], 2_000);
  const lw = libwacom ? await cmd('libwacom-list-local-devices', [], 5_000) : null;
  const otd = await cmd('which', ['otd-daemon'], 2_000) || await cmd('which', ['OpenTabletDriver.Daemon'], 2_000);
  const list = await cmd('libinput', ['list-devices'], 5_000);
  const tabletLines = (list ?? '').split('\n').filter(l => /tablet|stylus|pad|wacom|huion|xp-pen/i.test(l));
  const features: ReturnType<typeof emptyCollector>['features'] = {};
  features[41] = guidanceFeature('info', { libwacom: Boolean(libwacom) }, 'Tablet mapping calibrator — map surface to displays (guidance)', []);
  features[42] = guidanceFeature('info', {}, 'Stylus pressure visualizer — curve/sensitivity test (guidance)', []);
  features[43] = guidanceFeature('info', {}, 'Stylus button mapper — pen/eraser actions (guidance)', []);
  features[44] = guidanceFeature('info', {}, 'Tablet profile auto-switching — per-application mappings (guidance)', []);
  features[45] = guidanceFeature('info', {}, 'Tablet rotation synchronizer — match display rotation (guidance)', []);
  features[46] = guidanceFeature('info', {}, 'Multi-stylus identity manager — per-pen settings (guidance)', []);
  features[47] = guidanceFeature('info', {}, 'Express-key layout editor — pad buttons visual config (guidance)', []);
  features[48] = guidanceFeature('info', {}, 'Tablet latency monitor — event-to-pointer delay (guidance)', []);
  features[49] = makeFeature(lw || tabletLines.length || otd ? 'ok' : 'info',
    { libwacom: (lw ?? '').slice(0, 800), tabletHints: tabletLines.slice(0, 15), openTabletDriver: Boolean(otd) },
    lw || tabletLines.length ? 'Creative device compatibility report inventory' : 'No tablet devices detected', []);
  features[50] = guidanceFeature('info', { path: '~/.config/performance-mode-manager/tablet-profiles.json' },
    'Tablet configuration backup — export/restore profiles (guidance)', []);
  return { available: Boolean(lw || tabletLines.length || otd), features };
  } catch {
    return emptyCollector();
  }
}
