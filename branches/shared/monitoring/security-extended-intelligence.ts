// Extended security: module signing, capabilities, LUKS, TPM, audit rules, Flatpak.

const CAP_NAMES = Object.freeze([
  'CAP_CHOWN', 'CAP_DAC_OVERRIDE', 'CAP_DAC_READ_SEARCH', 'CAP_FOWNER',
  'CAP_FSETID', 'CAP_KILL', 'CAP_SETGID', 'CAP_SETUID',
  'CAP_SETPCAP', 'CAP_LINUX_IMMUTABLE', 'CAP_NET_BIND_SERVICE',
  'CAP_NET_BROADCAST', 'CAP_NET_ADMIN', 'CAP_NET_RAW',
  'CAP_IPC_LOCK', 'CAP_IPC_OWNER', 'CAP_SYS_MODULE',
  'CAP_SYS_RAWIO', 'CAP_SYS_CHROOT', 'CAP_SYS_PTRACE',
  'CAP_SYS_PACCT', 'CAP_SYS_ADMIN', 'CAP_SYS_BOOT',
  'CAP_SYS_NICE', 'CAP_SYS_RESOURCE', 'CAP_SYS_TIME',
  'CAP_SYS_TTY_CONFIG', 'CAP_MKNOD', 'CAP_LEASE',
  'CAP_AUDIT_WRITE', 'CAP_AUDIT_CONTROL', 'CAP_SETFCAP',
] as const);

const EXCESSIVE_CAPS = new Set(['CAP_SYS_ADMIN', 'CAP_SYS_MODULE', 'CAP_SYS_PTRACE', 'CAP_DAC_OVERRIDE']);

export function parseCapabilityHex(hex: unknown): string[] {
  const normalized = String(hex ?? '').replace(/^0x/i, '');
  if (!/^[0-9a-f]{1,16}$/i.test(normalized)) return [];
  const caps: string[] = [];
  const value = BigInt(`0x${normalized}`);
  for (let i = 0; i < 64; i += 1) {
    if ((value >> BigInt(i)) & 1n) caps.push(CAP_NAMES[i] ?? `CAP_${i}`);
  }
  return caps;
}

export interface ProcessCapabilityInput {
  pid?: unknown;
  comm?: unknown;
  name?: unknown;
  capEff?: unknown;
  capPerm?: unknown;
}

export function auditProcessCapabilities(processes: readonly ProcessCapabilityInput[] = []) {
  return processes
    .map(proc => {
      const eff = parseCapabilityHex(proc.capEff);
      const perm = parseCapabilityHex(proc.capPerm);
      const excessive = eff.filter(c => EXCESSIVE_CAPS.has(c));
      return {
        pid: typeof proc.pid === 'number' && Number.isSafeInteger(proc.pid) ? proc.pid : null,
        comm: typeof proc.comm === 'string'
          ? proc.comm
          : (typeof proc.name === 'string' ? proc.name : 'unknown'),
        effective: eff,
        permitted: perm,
        excessive,
        flagged: excessive.length > 0,
      };
    })
    .filter(row => row.effective.length > 0)
    .sort((a, b) => b.excessive.length - a.excessive.length);
}

export function parseModinfoSignature(text: unknown) {
  const raw = String(text ?? '');
  const signer = /signer:\s*(.+)/i.exec(raw)?.[1]?.trim() ?? null;
  const sigKey = /sig_key:\s*(.+)/i.exec(raw)?.[1]?.trim() ?? null;
  const signature = /^signature:\s*(.+)$/im.exec(raw)?.[1]?.trim() ?? null;
  const signed = Boolean(signer || (signature && !/^(?:none|n\/a)$/i.test(signature)));
  return { signed, signer, sigKey };
}

export interface LoadedModuleInput {
  name?: unknown;
  signed?: unknown;
  signer?: unknown;
}

export function validateLoadedModules(modules: readonly LoadedModuleInput[] = []) {
  return modules.filter(mod => typeof mod.name === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(mod.name)).map(mod => ({
    name: typeof mod.name === 'string' ? mod.name : 'unknown',
    signed: mod.signed === true,
    signer: typeof mod.signer === 'string' ? mod.signer : null,
    risk: mod.signed === true ? 'low' : 'elevated',
    note: mod.signed === true ? null : 'Unsigned module — verify source before loading on production systems.',
  }));
}

export function parseLuksDump(text: unknown) {
  const raw = String(text ?? '');
  const version = /Version:\s*(\d+)/.exec(raw)?.[1] ?? null;
  const cipher = /Cipher:\s*(.+)/.exec(raw)?.[1]?.trim() ?? null;
  const keyslots = new Set([
    ...(raw.match(/^\s*(\d+):\s+luks\d*/gim) ?? []).map(line => /^\s*(\d+)/.exec(line)?.[1]),
    ...(raw.match(/Keyslot:\s*(\d+)/gi) ?? []).map(line => /Keyslot:\s*(\d+)/i.exec(line)?.[1]),
    ...(raw.match(/Key Slot\s+(\d+):\s+ENABLED/gi) ?? []).map(line => /Key Slot\s+(\d+)/i.exec(line)?.[1]),
  ].filter((slot): slot is string => typeof slot === 'string')).size;
  const weakCipher = Boolean(cipher && /aes-cbc|des/i.test(cipher));
  return {
    version,
    cipher,
    keyslots,
    weakCipher,
    headerBackupRecommended: keyslots < 2,
    level: weakCipher ? 'warning' : 'ok',
  };
}

export function parseTpm2PcrRead(text: unknown) {
  const pcrs: Array<{ index: number; value: string }> = [];
  for (const line of String(text ?? '').split('\n')) {
    const match = /^\s*(\d+)\s*:\s*(?:0x)?([0-9A-Fa-f]+)\s*$/.exec(line);
    if (match?.[1] && match[2]) pcrs.push({ index: Number.parseInt(match[1], 10), value: match[2] });
  }
  return {
    pcrs,
    pcr7Present: pcrs.some(p => p.index === 7),
    clevisHint: 'PCR 7 (Secure Boot state) is the usual Clevis binding for LUKS auto-unlock.',
    kernelUpdateRisk: 'PCR 9 may change after kernel updates — avoid binding unless you accept re-enrollment.',
  };
}

export function parseAuditRules(text: unknown) {
  const rules = String(text ?? '').split('\n').map(line => line.trim()).filter(line => line && !line.startsWith('#'));
  const redundant: string[] = [];
  const seen = new Set<string>();
  for (const rule of rules) {
    const key = rule.replace(/\s+/g, ' ').trim();
    if (seen.has(key)) redundant.push(rule);
    seen.add(key);
  }
  return {
    total: rules.length,
    rules: rules.slice(0, 20),
    redundant,
    suggestion: redundant.length
      ? 'Consolidate duplicate audit rules to reduce journal volume.'
      : rules.length > 50 ? 'Large audit rule set — consider grouping by syscall class.' : null,
  };
}

export function parseFlatpakPermissions(text: unknown) {
  const raw = String(text ?? '');
  const permissions: Record<string, string> = {};
  for (const line of raw.split('\n')) {
    const trimmed = line.trim();
    const colon = /^(\S+):\s*(.+)/.exec(trimmed);
    const equals = /^(\S+)=(.+)/.exec(trimmed);
    const match = colon ?? equals;
    const key = match?.[1];
    const value = match?.[2];
    if (!key || !value) continue;
    const lengthOk = key.length <= 80 && value.length <= 4096;
    const notProto = key !== '__proto__' && key !== 'constructor';
    const notPrototype = key !== 'prototype';
    if (lengthOk && notProto && notPrototype) {
      permissions[key] = value;
    }
  }
  const risky: string[] = [];
  if (permissions.filesystem?.includes('home')) risky.push('home filesystem access');
  if (permissions.sockets?.includes('session-bus')) risky.push('session D-Bus');
  if (permissions.devices?.includes('all')) risky.push('all devices');
  return { permissions, risky, appId: /app\/([^\s]+)/.exec(raw)?.[1] ?? null };
}

export function suggestFlatpakOverrideDiff(
  before: Readonly<Record<string, string | null | undefined>> = {},
  after: Readonly<Record<string, string | null | undefined>> = {},
) {
  const changed: Array<{ key: string; before: string | null; after: string | null }> = [];
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (before[key] !== after[key]) changed.push({ key, before: before[key] ?? null, after: after[key] ?? null });
  }
  return { changed, revertCommand: changed.length ? 'flatpak override --reset <app-id>' : null };
}

export function suggestModuleBlacklist(unusedModules: readonly unknown[] = []) {
  return unusedModules
    .filter((name): name is string => typeof name === 'string' && /^[A-Za-z0-9_][A-Za-z0-9_-]{0,63}$/.test(name))
    .slice(0, 10)
    .map(name => ({
      module: name,
      dropinPath: `/etc/modprobe.d/pmm-blacklist-${name}.conf`,
      contents: `blacklist ${name}\n`,
      reason: 'Module loaded historically but not required by current hardware — reduces attack surface.',
    }));
}
