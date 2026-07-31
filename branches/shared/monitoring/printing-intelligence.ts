// CUPS/IPP printing diagnostics and ipp-usb conflict detection.

export interface PrinterRow {
  name: string;
  uri?: string;
  state?: string;
}

export function parseLpstatPrinters(text: unknown): PrinterRow[] {
  const printers: PrinterRow[] = [];
  for (const line of String(text ?? '').split('\n')) {
    const m = /^device for (\S+):\s*(.+)/.exec(line.trim());
    if (m?.[1] && m[2]) printers.push({ name: m[1], uri: m[2].trim() });
    const p = /^printer (\S+) is (idle|disabled|enabled)/.exec(line.trim());
    if (p?.[1] && p[2]) {
      const existing = printers.find((printer) => printer.name === p[1]);
      if (existing) existing.state = p[2];
      else printers.push({ name: p[1], state: p[2] });
    }
  }
  return printers;
}

export function classifyPrinterBackend(uri: unknown = '') {
  const u = String(uri);
  if (/ipp:\/\/|ipps:\/\//.test(u)) return { backend: 'network-ipp', driverless: true };
  if (/usb:\/\//.test(u) && /ipp\/print/.test(u)) return { backend: 'ipp-over-usb', driverless: true };
  if (/usb:\/\//.test(u)) return { backend: 'usb-raw', driverless: false };
  if (/socket:\/\//.test(u)) return { backend: 'socket', driverless: false };
  return { backend: 'unknown', driverless: false };
}

export function detectIppUsbConflict({
  printers = [],
  ippUsbRunning,
}: { printers?: readonly PrinterRow[]; ippUsbRunning?: unknown } = {}) {
  const conflicts: Array<{
    printer: string;
    issue: string;
    fix: string;
    confidence: number;
  }> = [];
  for (const printer of printers) {
    const backend = classifyPrinterBackend(printer.uri);
    if (ippUsbRunning && backend.backend === 'usb-raw') {
      conflicts.push({
        printer: printer.name,
        issue: 'ipp-usb daemon may intercept USB printer expected by vendor driver',
        fix: 'Disable ipp-usb for this device or switch queue to driverless ipp:// URI',
        confidence: 0.8,
      });
    }
    if (backend.backend === 'network-ipp' && !/\/ipp\/print/.test(printer.uri ?? '')) {
      conflicts.push({
        printer: printer.name,
        issue: 'IPP URI may be missing /ipp/print suffix',
        fix: `Verify URI ends with /ipp/print`,
        confidence: 0.7,
      });
    }
  }
  return conflicts;
}

export function buildQueueRepairSteps(printer: Pick<PrinterRow, 'name'>) {
  return [
    `lpstat -p ${printer.name} -l`,
    `lpinfo -v | grep -i ${printer.name ?? ''}`,
    'systemctl status cups ipp-usb',
    `Cancel stuck jobs: cancel -a ${printer.name}`,
  ];
}
