// USB Topology & Type-C intelligence — features 61–70.
import {
  cmd, makeFeature, guidanceFeature, emptyCollector,
} from './helpers.js';


export async function collectUsbIntelligence() {
  try {
    
    const lsusb = await cmd('lsusb', [], 5_000);
    const tree = await cmd('lsusb', ['-t'], 5_000);
    const dmesg = await cmd('dmesg', ['-T'], 6_000);
    const usbLines = (dmesg ?? '').split('\n').filter(l => /usb|xhci|ehci|typec|ucsi/i.test(l)).slice(-30);
    const devices = (lsusb ?? '').split('\n').filter(Boolean);
    const features: ReturnType<typeof emptyCollector>['features'] = {};
    features[61] = makeFeature(tree || lsusb ? 'ok' : 'info', { tree: tree?.slice(0, 800), count: devices.length },
      devices.length ? `${devices.length} USB device line(s)` : 'lsusb unavailable', []);
    features[62] = makeFeature(lsusb ? 'ok' : 'info', { sample: devices.slice(0, 15) }, 'USB descriptor decode ready via lsusb -v', []);
    features[63] = makeFeature(usbLines.length ? (usbLines.filter(l => /reset|error|disconnect/i.test(l)).length ? 'warning' : 'ok') : 'info',
      { recent: usbLines.slice(-10) },
      usbLines.length ? 'USB kernel event sample for reset storms' : 'No USB dmesg lines', []);
    features[64] = guidanceFeature('info', {}, 'USB autosuspend wake failure correlator (guidance)', []);
    features[65] = guidanceFeature('info', { sysfs: '/sys/class/typec' }, 'USB role-switch monitor (guidance)', []);
    features[66] = guidanceFeature('info', { configfs: '/sys/kernel/config/usb_gadget' }, 'USB gadget composite profile builder (guidance)', []);
    features[67] = guidanceFeature('info', {}, 'USB Type-C alternate mode inspector (guidance)', []);
    features[68] = guidanceFeature('info', {}, 'USB PD contract timeline (guidance)', []);
    {
      const usbguard = await cmd('which', ['usbguard'], 2_000);
      features[69] = makeFeature(usbguard ? 'ok' : 'info', { usbguard: Boolean(usbguard) },
        usbguard ? 'USB authorization policy (usbguard present)' : 'usbguard not installed', []);
    }
    features[70] = guidanceFeature('info', {}, 'USB hub error budget monitor (guidance)', []);
    return { available: devices.length > 0, features };

  } catch {
    return emptyCollector();
  }
}
