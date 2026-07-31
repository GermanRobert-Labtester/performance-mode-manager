// libinput-input intelligence — features 31–40.
import {
  cmd, makeFeature, guidanceFeature, emptyCollector,
} from './helpers.js';

export async function collectLibinputIntelligence() {
  try {
  const list = await cmd('libinput', ['list-devices'], 6_000);
  const whichLi = await cmd('which', ['libinput'], 2_000);
  const xinput = await cmd('xinput', ['list'], 4_000);
  const whichX = await cmd('which', ['xinput'], 2_000);
  const remappers = [];
  for (const name of ['input-remapper-gtk', 'keyd', 'xcape', 'xmodmap', 'kanata', 'mouseless']) {
    const w = await cmd('which', [name], 1500);
    if (w) remappers.push(name);
  }
  const features: ReturnType<typeof emptyCollector>['features'] = {};
  features[31] = makeFeature(whichLi || list ? 'ok' : 'info',
    { devices: (list ?? '').slice(0, 1500) },
    list ? 'Input device event viewer inventory via libinput list-devices' : 'libinput CLI unavailable', []);
  features[32] = guidanceFeature('info', {}, 'Touchpad gesture studio — libinput gestures / DE settings (guidance)', []);
  features[33] = guidanceFeature('info', {}, 'Palm-rejection tester — visualize disable-while-typing / palm detect', []);
  features[34] = guidanceFeature('info', {}, 'Pointer acceleration visualizer — compare flat vs adaptive profiles', []);
  features[35] = guidanceFeature('info', {}, 'Mouse polling-rate monitor — measure EV_REL frequency (guidance)', []);
  features[36] = guidanceFeature('info', {}, 'Keyboard rollover tester — NKRO/6KRO matrix limits', []);
  features[37] = guidanceFeature('info', {}, 'Stuck-key detector — repeated press without release (guidance)', []);
  features[38] = guidanceFeature('info', { path: '~/.config/performance-mode-manager/input-profiles.json' },
    'Per-device input profiles — save/restore libinput props (guidance)', []);
  features[39] = makeFeature(remappers.length > 1 ? 'warning' : 'ok',
    { remappers, xinput: Boolean(whichX) },
    remappers.length > 1 ? `Input remapping conflict risk: ${remappers.join(', ')}` : (remappers.length ? `Remapper present: ${remappers[0]}` : 'No overlapping remappers detected'),
    remappers.length > 1 ? ['Disable all but one remapping stack'] : []);
  features[40] = makeFeature(list || xinput ? 'ok' : 'info',
    { libinput: Boolean(list), x11: Boolean(xinput) },
    'Input device health report scaffold', []);
  return { available: Boolean(list || xinput || remappers.length), features };
  } catch {
    return emptyCollector();
  }
}
