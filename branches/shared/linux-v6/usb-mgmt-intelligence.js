// usb-mgmt intelligence — features 1–10.
import {
  cmd, makeFeature, guidanceFeature, emptyCollector,
} from './helpers.js';

export async function collectUsbMgmtIntelligence() {
  try {
  const lsusb = await cmd('lsusb', [], 5_000);
  const tree = await cmd('lsusb', ['-t'], 5_000);
  const verbose = await cmd('lsusb', ['-v'], 8_000);
  const dmesg = await cmd('dmesg', ['-T'], 6_000);
  const journal = await cmd('journalctl', ['-k', '-b', '--no-pager', '-g', 'usb', '-n', '80'], 8_000);
  const usbLines = ((journal || dmesg) ?? '').split('\n').filter(l => /usb|xhci|ehci|hub/i.test(l)).slice(-40);
  const devices = (lsusb ?? '').split('\n').filter(Boolean);
  const resets = usbLines.filter(l => /disconnect|reset|error|unable/i.test(l));
  const flapKeys = {};
  for (const l of usbLines) {
    const m = l.match(/usb\s+([\d.-]+)/i) || l.match(/idVendor=([0-9a-f]+).*idProduct=([0-9a-f]+)/i);
    const key = m ? m[0] : null;
    if (key && /disconnect|connect|new high-speed|new full-speed|new super/i.test(l)) {
      flapKeys[key] = (flapKeys[key] ?? 0) + 1;
    }
  }
  const flappers = Object.entries(flapKeys).filter(([, n]) => n >= 4).slice(0, 8);
  const speedHints = usbLines.filter(l => /new (full|high|super|super-speed)/i.test(l)).slice(-10);
  const unknown = devices.filter(d => /unknown|id [0-9a-f]{4}:[0-9a-f]{4}/i.test(d)).slice(0, 10);
  const powerHints = (verbose ?? '').split('\n').filter(l => /MaxPower|bMaxPower|Self Powered|Bus Powered/i.test(l)).slice(0, 20);
  const features = {};
  features[1] = makeFeature(usbLines.length ? (resets.length > 8 ? 'warning' : 'ok') : 'info',
    { events: usbLines.slice(-20), resetCount: resets.length },
    usbLines.length ? `USB connection timeline: ${usbLines.length} recent kernel events (${resets.length} reset/error)` : 'No USB kernel events in sample', []);
  features[2] = makeFeature(lsusb || verbose ? 'ok' : 'info',
    { deviceCount: devices.length, descriptorSample: (verbose ?? lsusb ?? '').slice(0, 1200) },
    devices.length ? `USB descriptor explorer: ${devices.length} device line(s)` : 'lsusb unavailable', []);
  features[3] = makeFeature(powerHints.length ? 'ok' : 'info',
    { powerLines: powerHints, note: 'Per-port budget from descriptors / hub reports' },
    powerHints.length ? `USB power budget sample: ${powerHints.length} MaxPower lines` : 'USB power attributes not sampled (need lsusb -v)', []);
  features[4] = makeFeature(flappers.length ? 'warning' : (usbLines.length ? 'ok' : 'info'),
    { flappers, threshold: 4 },
    flappers.length ? `Flapping USB detector: ${flappers.length} device path(s) reconnecting repeatedly` : 'No USB flapping pattern in sample',
    flappers.length ? ['Check cable, hub power, and USB autosuspend exceptions'] : []);
  features[5] = makeFeature(tree || lsusb ? 'ok' : 'info',
    { tree: (tree ?? '').slice(0, 1500), devices: devices.slice(0, 20) },
    tree ? 'USB port topology map from lsusb -t' : 'USB topology partial (lsusb -t unavailable)', []);
  features[6] = makeFeature(speedHints.length ? 'ok' : 'info',
    { negotiations: speedHints },
    speedHints.length ? 'USB speed negotiation sample for downgrade alerts' : 'No speed negotiation lines in sample',
    ['Compare bcdUSB/device class vs negotiated bus speed']);
  features[7] = guidanceFeature('info', { path: '/sys/bus/usb/devices/*/power/control' },
    'USB autosuspend exceptions — guidance (set power/control=on per device via udev)',
    ['Prefer udev ATTR{power/control}="on" for flaky devices']);
  features[8] = guidanceFeature('info', { unbind: '/sys/bus/usb/drivers/*/unbind' },
    'USB driver rebind tool — guidance only (unbind/bind requires elevated access)',
    ['echo <device> > unbind then bind; prefer udevadm trigger after fixes']);
  features[9] = makeFeature(unknown.length ? 'warning' : (devices.length ? 'ok' : 'info'),
    { candidates: unknown.length ? unknown : devices.filter(d => /:/i.test(d)).slice(0, 5) },
    unknown.length ? `Unknown USB advisor: ${unknown.length} poorly labeled device(s)` : 'USB devices carry readable names',
    ['Install linux-hardware-database / check vendor:product on linux-usb.org']);
  features[10] = makeFeature(devices.length || usbLines.length ? 'ok' : 'info',
    { lsusb: devices.slice(0, 15), kernelEvents: usbLines.slice(-15), tree: (tree ?? '').slice(0, 400) },
    'USB evidence snapshot bundle ready for export', []);
  return { available: devices.length > 0 || usbLines.length > 0, features };
  } catch {
    return emptyCollector();
  }
}
