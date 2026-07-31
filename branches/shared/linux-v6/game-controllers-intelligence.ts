// game-controllers intelligence — features 171–180.
import {
  cmd, makeFeature, guidanceFeature, emptyCollector,
} from './helpers.js';

export async function collectGameControllersIntelligence() {
  try {
  const list = await cmd('libinput', ['list-devices'], 5_000);
  const joy = (list ?? '').split('\n').filter(l => /joystick|gamepad|controller|xbox|dualshock|steam/i.test(l));
  const steam = await cmd('which', ['steam'], 2_000);
  const proton = await cmd('ls', [process.env.HOME + '/.steam/steam/steamapps/common'], 4_000);
  const features: ReturnType<typeof emptyCollector>['features'] = {};
  features[171] = makeFeature(joy.length ? 'ok' : 'info',
    { controllers: joy.slice(0, 20) },
    joy.length ? `Game controller input tester inventory: ${joy.length} line(s)` : 'No controllers in libinput list', []);
  features[172] = guidanceFeature('info', {}, 'Controller calibration profiles (guidance)', []);
  features[173] = guidanceFeature('info', { stacks: ['SDL', 'Steam Input', 'AntiMicroX', 'sc-controller'] },
    'Controller mapping conflict detector (guidance)', []);
  features[174] = makeFeature(steam || proton ? 'ok' : 'info',
    { steam: Boolean(steam), prefixes: (proton ?? '').slice(0, 400) },
    'Game compatibility prefix manager inventory', []);
  features[175] = guidanceFeature('info', { env: ['WINEDLLOVERRIDES', 'DXVK_HUD'] },
    'Runtime library override viewer (guidance)', []);
  features[176] = guidanceFeature('info', { paths: ['~/.cache/mesa_shader_cache', 'steam shader cache'] },
    'Shader cache inventory (guidance)', []);
  features[177] = guidanceFeature('info', {}, 'Game launch environment diff (guidance)', []);
  features[178] = guidanceFeature('info', {}, 'Frame-pacing diagnostic capture (guidance)', []);
  features[179] = makeFeature(joy.length || list ? 'ok' : 'info',
    { note: 'Check /dev/input/js* and uaccess tags' },
    'Game device permission checker scaffold', []);
  features[180] = guidanceFeature('info', { path: '~/.config/performance-mode-manager/compat-notebook.json' },
    'Compatibility regression notebook (guidance)', []);
  return { available: Boolean(joy.length || steam), features };
  } catch {
    return emptyCollector();
  }
}
