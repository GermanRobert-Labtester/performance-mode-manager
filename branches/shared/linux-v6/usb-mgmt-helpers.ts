// Helpers for USB management intelligence.

export function filterUsbKernelLines(text: string): string[] {
  return text.split('\n').filter(l => /usb|xhci|ehci|hub/i.test(l)).slice(-40);
}

export function detectUsbFlappers(usbLines: readonly string[], threshold = 4) {
  const flapKeys: Record<string, number> = {};
  for (const l of usbLines) {
    const m = l.match(/usb\s+([\d.-]+)/i) || l.match(/idVendor=([0-9a-f]+).*idProduct=([0-9a-f]+)/i);
    const key = m ? m[0] : null;
    if (key && /disconnect|connect|new high-speed|new full-speed|new super/i.test(l)) {
      flapKeys[key] = (flapKeys[key] ?? 0) + 1;
    }
  }
  return Object.entries(flapKeys).filter(([, n]) => n >= threshold).slice(0, 8);
}

export function summarizeUsbSample(args: {
  readonly lsusb: string | null;
  readonly tree: string | null;
  readonly verbose: string | null;
  readonly journal: string | null;
  readonly dmesg: string | null;
}) {
  const usbLines = filterUsbKernelLines(((args.journal || args.dmesg) ?? ''));
  const devices = (args.lsusb ?? '').split('\n').filter(Boolean);
  const resets = usbLines.filter(l => /disconnect|reset|error|unable/i.test(l));
  const flappers = detectUsbFlappers(usbLines);
  const speedHints = usbLines.filter(l => /new (full|high|super|super-speed)/i.test(l)).slice(-10);
  const unknown = devices.filter(d => /unknown|id [0-9a-f]{4}:[0-9a-f]{4}/i.test(d)).slice(0, 10);
  const powerHints = (args.verbose ?? '').split('\n').filter(l => /MaxPower|bMaxPower|Self Powered|Bus Powered/i.test(l)).slice(0, 20);
  return { usbLines, devices, resets, flappers, speedHints, unknown, powerHints };
}
