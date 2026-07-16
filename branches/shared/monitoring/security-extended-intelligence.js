// Extended security: module signing, capabilities, LUKS, TPM, audit rules, Flatpak.

const CAP_NAMES = Object.freeze({
  0: 'CAP_CHOWN', 1: 'CAP_DAC_OVERRIDE', 2: 'CAP_DAC_READ_SEARCH', 3: 'CAP_FOWNER',
  4: 'CAP_FSETID', 5: 'CAP_KILL', 6: 'CAP_SETGID', 7: 'CAP_SETUID',
  8: 'CAP_SETPCAP', 9: 'CAP_LINUX_IMMUTABLE', 10: 'CAP_NET_BIND_SERVICE',
  11: 'CAP_NET_BROADCAST', 12: 'CAP_NET_ADMIN', 13: 'CAP_NET_RAW',
  14: 'CAP_IPC_LOCK', 15: 'CAP_IPC_OWNER', 16: 'CAP_SYS_MODULE',
  17: 'CAP_SYS_RAWIO', 18: 'CAP_SYS_CHROOT', 19: 'CAP_SYS_PTRACE',
  20: 'CAP_SYS_PACCT', 21: 'CAP_SYS_ADMIN', 22: 'CAP_SYS_BOOT',
  23: 'CAP_SYS_NICE', 24: 'CAP_SYS_RESOURCE', 25: 'CAP_SYS_TIME',
  26: 'CAP_SYS_TTY_CONFIG', 27: 'CAP_MKNOD', 28: 'CAP_LEASE',
  29: 'CAP_AUDIT_WRITE', 30: 'CAP_AUDIT_CONTROL', 31: 'CAP_SETFCAP',
});

const EXCESSIVE_CAPS = new Set(['CAP_SYS_ADMIN', 'CAP_SYS_MODULE', 'CAP_SYS_PTRACE', 'CAP_DAC_OVERRIDE']);

export function parseCapabilityHex(hex) {
  const caps = [];
  const value = BigInt(`0x${String(hex ?? '0').replace(/^0x/i, '')}`);
  for (let i = 0; i < 32; i += 1) {
    if ((value >> BigInt(i)) & 1n) caps.push(CAP_NAMES[i] ?? `CAP_${i}`);
  }
  return caps;
}

export function auditProcessCapabilities(processes = []) {
  return processes
    .map(proc => {
      const eff = parseCapabilityHex(proc.capEff);
      const perm = parseCapabilityHex(proc.capPerm);
      const excessive = eff.filter(c => EXCESSIVE_CAPS.has(c));
      return {
        pid: proc.pid,
        comm: proc.comm ?? proc.name,
        effective: eff,
        permitted: perm,
        excessive,
        flagged: excessive.length > 0,
      };
    })
    .filter(row => row.effective.length > 0)
    .sort((a, b) => b.excessive.length - a.excessive.length);
}

export function parseModinfoSignature(text) {
  const raw = String(text ?? '');
  const signer = /signer:\s*(.+)/i.exec(raw)?.[1]?.trim() ?? null;
  const sigKey = /sig_key:\s*(.+)/i.exec(raw)?.[1]?.trim() ?? null;
  const signed = Boolean(signer || /signature/i.test(raw));
  return { signed, signer, sigKey };
}

export function validateLoadedModules(modules = []) {
  return modules.map(mod => ({
    name: mod.name,
    signed: mod.signed ?? false,
    signer: mod.signer ?? null,
    risk: mod.signed ? 'low' : 'elevated',
    note: mod.signed ? null : 'Unsigned module — verify source before loading on production systems.',
  }));
}

export function parseLuksDump(text) {
  const raw = String(text ?? '');
  const version = /Version:\s*(\d+)/.exec(raw)?.[1] ?? null;
  const cipher = /Cipher:\s*(.+)/.exec(raw)?.[1]?.trim() ?? null;
  const keyslots = (raw.match(/Keyslot:\s*\d+/g) ?? []).length;
  const weakCipher = cipher && /aes-cbc|des/i.test(cipher);
  return {
    version,
    cipher,
    keyslots,
    weakCipher,
    headerBackupRecommended: keyslots < 2,
    level: weakCipher ? 'warning' : 'ok',
  };
}

export function parseTpm2PcrRead(text) {
  const pcrs = [];
  for (const line of String(text ?? '').split('\n')) {
    const match = /(\d+):\s*([0-9A-Fa-f]+)/.exec(line);
    if (match) pcrs.push({ index: Number.parseInt(match[1], 10), value: match[2] });
  }
  return {
    pcrs,
    pcr7Present: pcrs.some(p => p.index === 7),
    clevisHint: 'PCR 7 (Secure Boot state) is the usual Clevis binding for LUKS auto-unlock.',
    kernelUpdateRisk: 'PCR 9 may change after kernel updates — avoid binding unless you accept re-enrollment.',
  };
}

export function parseAuditRules(text) {
  const rules = String(text ?? '').split('\n').filter(l => l.trim() && !l.startsWith('#'));
  const redundant = [];
  const seen = new Set();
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

export function parseFlatpakPermissions(text) {
  const raw = String(text ?? '');
  const perms = {};
  for (const line of raw.split('\n')) {
    const trimmed = line.trim();
    const colon = /^(\S+):\s*(.+)/.exec(trimmed);
    const equals = /^(\S+)=(.+)/.exec(trimmed);
    const match = colon ?? equals;
    if (match) perms[match[1]] = match[2];
  }
  const risky = [];
  if (perms['filesystem']?.includes('home')) risky.push('home filesystem access');
  if (perms['sockets']?.includes('session-bus')) risky.push('session D-Bus');
  if (perms['devices']?.includes('all')) risky.push('all devices');
  return { permissions: perms, risky, appId: /app\/([^\s]+)/.exec(raw)?.[1] ?? null };
}

export function suggestFlatpakOverrideDiff(before = {}, after = {}) {
  const changed = [];
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (before[key] !== after[key]) changed.push({ key, before: before[key] ?? null, after: after[key] ?? null });
  }
  return { changed, revertCommand: changed.length ? 'flatpak override --reset <app-id>' : null };
}

export function suggestModuleBlacklist(unusedModules = []) {
  return unusedModules.slice(0, 10).map(name => ({
    module: name,
    dropinPath: `/etc/modprobe.d/pmm-blacklist-${name}.conf`,
    contents: `blacklist ${name}\n`,
    reason: 'Module loaded historically but not required by current hardware — reduces attack surface.',
  }));
}