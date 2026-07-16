// Bootloader, Secure Boot, and trust-chain diagnostics.

export function parseEfiBootEntries(efibootmgrText) {
  const entries = [];
  for (const line of String(efibootmgrText ?? '').split('\n')) {
    const m = /Boot([0-9A-F]{4})\*\s+(.+)/i.exec(line.trim());
    if (m) entries.push({ id: m[1], label: m[2].trim(), current: true });
    const m2 = /Boot([0-9A-F]{4})\s+(.+)/i.exec(line.trim());
    if (m2 && !m) entries.push({ id: m2[1], label: m2[2].trim(), current: false });
  }
  return entries;
}

export function detectBootloader({ cmdline, efiVars, bootEntries = [] } = {}) {
  const grub = /GRUB|grub/i.test(String(cmdline ?? '')) || bootEntries.some(e => /grub|fedora|linux/i.test(e.label));
  const systemdBoot = bootEntries.some(e => /systemd-boot|Boot Loader/i.test(e.label));
  return {
    primary: systemdBoot && !grub ? 'systemd-boot' : grub ? 'grub' : 'unknown',
    efiMode: Boolean(efiVars),
    entryCount: bootEntries.length,
  };
}

export function assessSecureBoot({ mokutil, firmwareMode } = {}) {
  const text = String(mokutil ?? '');
  const enabled = /SecureBoot enabled/i.test(text);
  const disabled = /SecureBoot disabled/i.test(text);
  const uefi = /firmware mode:\s*UEFI/i.test(String(firmwareMode ?? ''));
  const risks = [];
  if (uefi && disabled) risks.push('Secure Boot disabled — custom kernels load without trust verification');
  if (uefi && enabled) risks.push('Custom unsigned modules require MOK enrollment or shim signing');
  return {
    uefi,
    secureBoot: enabled ? 'enabled' : disabled ? 'disabled' : 'unknown',
    risks,
    level: enabled ? 'ok' : uefi ? 'info' : 'warning',
  };
}

export function detectStaleBootEntries(entries = [], installedKernels = []) {
  const stale = [];
  const kernelSet = new Set(installedKernels.map(k => k.version ?? k));
  for (const e of entries) {
    const ver = /(\d+\.\d+\.\d+[^,\s]*)/.exec(e.label)?.[1];
    if (ver && kernelSet.size && ![...kernelSet].some(k => k.includes(ver) || ver.includes(k))) {
      stale.push({ entry: e, reason: 'Kernel version in boot entry may be removed' });
    }
  }
  return stale;
}