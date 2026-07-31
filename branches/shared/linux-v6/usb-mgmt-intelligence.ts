// usb-mgmt intelligence — features 1–10.
import { cmd, emptyCollector } from './helpers.js';
import { summarizeUsbSample } from './usb-mgmt-helpers.js';
import { buildUsbFeatures } from './usb-mgmt-features.js';

export async function collectUsbMgmtIntelligence() {
  try {
    const lsusb = await cmd('lsusb', [], 5_000);
    const tree = await cmd('lsusb', ['-t'], 5_000);
    const verbose = await cmd('lsusb', ['-v'], 8_000);
    const dmesg = await cmd('dmesg', ['-T'], 6_000);
    const journal = await cmd('journalctl', ['-k', '-b', '--no-pager', '-g', 'usb', '-n', '80'], 8_000);
    const summary = summarizeUsbSample({ lsusb, tree, verbose, journal, dmesg });
    const features = buildUsbFeatures(summary, { lsusb, tree, verbose });
    return {
      available: summary.devices.length > 0 || summary.usbLines.length > 0,
      features,
    };
  } catch {
    return emptyCollector();
  }
}
