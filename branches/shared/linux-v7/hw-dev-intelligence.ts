// hw-dev intelligence — features 181–190.
import {
  cmd, makeFeature, guidanceFeature, emptyCollector,
} from './helpers.js';

export async function collectHwDevIntelligence() {
  try {

  const udevadm = await cmd('udevadm', ['info', '--version'], 3_000);
  const lspci = await cmd('lspci', [], 5_000);
  const lsusb = await cmd('lsusb', [], 4_000);
  const libinput = await cmd('libinput', ['list-devices'], 5_000);
  const i2c = await cmd('which', ['i2cdetect'], 1500);
  const gpio = await cmd('which', ['gpiodetect'], 1500) || await cmd('which', ['gpioinfo'], 1500);
  const features: ReturnType<typeof emptyCollector>['features'] = {};
  features[181] = makeFeature(udevadm ? 'ok' : 'info', { version: (udevadm ?? '').trim() }, udevadm ? 'udevadm Event Monitor ready' : 'udevadm missing', []);
  features[182] = guidanceFeature('info', {}, 'Udev Rule Generator (guidance; never auto-write)', []);
  features[183] = guidanceFeature('info', { path: '/sys' }, 'sysfs Device Browser (guidance)', []);
  features[184] = makeFeature(lspci ? 'ok' : 'info', { sample: (lspci ?? '').slice(0, 700) }, lspci ? 'PCI Device Inspector sample' : 'lspci unavailable', []);
  features[185] = makeFeature(lsusb ? 'ok' : 'info', { sample: (lsusb ?? '').slice(0, 600) }, lsusb ? 'USB Descriptor Viewer base' : 'lsusb unavailable', []);
  features[186] = guidanceFeature('info', { cmd: 'evtest' }, 'Input Event Tester (guidance)', []);
  features[187] = makeFeature(libinput ? 'ok' : 'info', { sample: (libinput ?? '').slice(0, 600) }, libinput ? 'libinput Debug Viewer inventory' : 'libinput missing', []);
  features[188] = guidanceFeature('info', {}, 'HID Report Descriptor Parser (guidance)', []);
  features[189] = makeFeature(i2c ? 'ok' : 'info', { present: Boolean(i2c) }, 'I²C Bus Explorer readiness', []);
  features[190] = makeFeature(gpio ? 'ok' : 'info', { present: Boolean(gpio) }, 'GPIO Line Inspector readiness', []);
  return { available: Boolean(udevadm || lspci || lsusb || libinput), features };
  } catch {
    return emptyCollector();
  }
}
