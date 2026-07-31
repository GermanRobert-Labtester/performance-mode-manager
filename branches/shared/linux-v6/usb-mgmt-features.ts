import { makeFeature, guidanceFeature, type FeatureMap } from './helpers.js';

type UsbSummary = {
  readonly usbLines: string[];
  readonly devices: string[];
  readonly resets: string[];
  readonly flappers: Array<[string, number]>;
  readonly speedHints: string[];
  readonly unknown: string[];
  readonly powerHints: string[];
};

type Probes = { readonly lsusb: string | null; readonly tree: string | null; readonly verbose: string | null };

function buildTimelineAndDescriptors(summary: UsbSummary, probes: Probes): FeatureMap {
  const { usbLines, devices, resets, powerHints } = summary;
  const { lsusb, verbose } = probes;
  return {
    1: makeFeature(usbLines.length ? (resets.length > 8 ? 'warning' : 'ok') : 'info',
      { events: usbLines.slice(-20), resetCount: resets.length },
      usbLines.length ? `USB connection timeline: ${usbLines.length} recent kernel events (${resets.length} reset/error)` : 'No USB kernel events in sample', []),
    2: makeFeature(lsusb || verbose ? 'ok' : 'info',
      { deviceCount: devices.length, descriptorSample: (verbose ?? lsusb ?? '').slice(0, 1200) },
      devices.length ? `USB descriptor explorer: ${devices.length} device line(s)` : 'lsusb unavailable', []),
    3: makeFeature(powerHints.length ? 'ok' : 'info',
      { powerLines: powerHints, note: 'Per-port budget from descriptors / hub reports' },
      powerHints.length ? `USB power budget sample: ${powerHints.length} MaxPower lines` : 'USB power attributes not sampled (need lsusb -v)', []),
  };
}

function buildTopologyAndHealth(summary: UsbSummary, probes: Probes): FeatureMap {
  const { usbLines, devices, flappers, speedHints, unknown } = summary;
  const { lsusb, tree } = probes;
  return {
    4: makeFeature(flappers.length ? 'warning' : (usbLines.length ? 'ok' : 'info'),
      { flappers, threshold: 4 },
      flappers.length ? `Flapping USB detector: ${flappers.length} device path(s) reconnecting repeatedly` : 'No USB flapping pattern in sample',
      flappers.length ? ['Check cable, hub power, and USB autosuspend exceptions'] : []),
    5: makeFeature(tree || lsusb ? 'ok' : 'info',
      { tree: (tree ?? '').slice(0, 1500), devices: devices.slice(0, 20) },
      tree ? 'USB port topology map from lsusb -t' : 'USB topology partial (lsusb -t unavailable)', []),
    6: makeFeature(speedHints.length ? 'ok' : 'info',
      { negotiations: speedHints },
      speedHints.length ? 'USB speed negotiation sample for downgrade alerts' : 'No speed negotiation lines in sample',
      ['Compare bcdUSB/device class vs negotiated bus speed']),
    7: guidanceFeature('info', { path: '/sys/bus/usb/devices/*/power/control' },
      'USB autosuspend exceptions — guidance (set power/control=on per device via udev)',
      ['Prefer udev ATTR{power/control}="on" for flaky devices']),
    8: guidanceFeature('info', { unbind: '/sys/bus/usb/drivers/*/unbind' },
      'USB driver rebind tool — guidance only (unbind/bind requires elevated access)',
      ['echo <device> > unbind then bind; prefer udevadm trigger after fixes']),
    9: makeFeature(unknown.length ? 'warning' : (devices.length ? 'ok' : 'info'),
      { candidates: unknown.length ? unknown : devices.filter(d => /:/i.test(d)).slice(0, 5) },
      unknown.length ? `Unknown USB advisor: ${unknown.length} poorly labeled device(s)` : 'USB devices carry readable names',
      ['Install linux-hardware-database / check vendor:product on linux-usb.org']),
    10: makeFeature(devices.length || usbLines.length ? 'ok' : 'info',
      { lsusb: devices.slice(0, 15), kernelEvents: usbLines.slice(-15), tree: (tree ?? '').slice(0, 400) },
      'USB evidence snapshot bundle ready for export', []),
  };
}

export function buildUsbFeatures(summary: UsbSummary, probes: Probes): FeatureMap {
  return {
    ...buildTimelineAndDescriptors(summary, probes),
    ...buildTopologyAndHealth(summary, probes),
  };
}
