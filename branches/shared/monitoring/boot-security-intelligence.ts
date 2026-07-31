// Bootloader, Secure Boot, and trust-chain diagnostics.

export interface EfiBootEntry {
  id: string;
  label: string;
  current: boolean;
}

export function parseEfiBootEntries(efibootmgrText: unknown): EfiBootEntry[] {
  const entries: EfiBootEntry[] = [];
  for (const line of String(efibootmgrText ?? '').split('\n')) {
    const m = /Boot([0-9A-F]{4})\*\s+(.+)/i.exec(line.trim());
    if (m?.[1] && m[2]) entries.push({ id: m[1], label: m[2].trim(), current: true });
    const m2 = /Boot([0-9A-F]{4})\s+(.+)/i.exec(line.trim());
    if (m2?.[1] && m2[2] && !m) entries.push({ id: m2[1], label: m2[2].trim(), current: false });
  }
  return entries;
}

export function detectBootloader({
  cmdline,
  efiVars,
  bootEntries = [],
}: { cmdline?: unknown; efiVars?: unknown; bootEntries?: readonly EfiBootEntry[] } = {}) {
  const grub = /GRUB|grub/i.test(String(cmdline ?? '')) || bootEntries.some((entry) => /grub|fedora|linux/i.test(entry.label));
  const systemdBoot = bootEntries.some((entry) => /systemd-boot|Boot Loader/i.test(entry.label));
  return {
    primary: systemdBoot && !grub ? 'systemd-boot' : grub ? 'grub' : 'unknown',
    efiMode: Boolean(efiVars),
    entryCount: bootEntries.length,
  };
}

export function assessSecureBoot({
  mokutil,
  firmwareMode,
}: { mokutil?: unknown; firmwareMode?: unknown } = {}) {
  const text = String(mokutil ?? '');
  const enabled = /SecureBoot enabled/i.test(text);
  const disabled = /SecureBoot disabled/i.test(text);
  const uefi = /firmware mode:\s*UEFI/i.test(String(firmwareMode ?? ''));
  const risks: string[] = [];
  if (uefi && disabled) risks.push('Secure Boot disabled — custom kernels load without trust verification');
  if (uefi && enabled) risks.push('Custom unsigned modules require MOK enrollment or shim signing');
  return {
    uefi,
    secureBoot: enabled ? 'enabled' : disabled ? 'disabled' : 'unknown',
    risks,
    level: enabled ? 'ok' : uefi ? 'info' : 'warning',
  };
}

export function detectStaleBootEntries(
  entries: readonly EfiBootEntry[] = [],
  installedKernels: ReadonlyArray<string | { version?: string }> = [],
) {
  const stale: Array<{ entry: EfiBootEntry; reason: string }> = [];
  const kernelSet = new Set(installedKernels.flatMap((kernel) => {
    if (typeof kernel === 'string') return [kernel];
    return typeof kernel.version === 'string' ? [kernel.version] : [];
  }));
  for (const entry of entries) {
    const version = /(\d+\.\d+\.\d+[^,\s]*)/.exec(entry.label)?.[1];
    if (version && kernelSet.size && ![...kernelSet].some((kernel) => kernel.includes(version) || version.includes(kernel))) {
      stale.push({ entry, reason: 'Kernel version in boot entry may be removed' });
    }
  }
  return stale;
}
