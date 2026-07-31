// Hardening / shell intelligence — features 126–150.
// Async collectors extracted from hardening-shell-intelligence.ts.
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import {
  cmd, cmdAllowingPartial, readSys, readProcPid, listProcPids, makeFeature, samplePids, type FeatureMap,
} from './helpers.js';
import {
  parseSysctlHardening,
  parseFindSuid,
  auditPathEntries,
  scanEnvironSecrets,
  auditShellHistory,
  checkXdgCompliance,
} from './hardening-shell-pure.js';

export async function kernelHardeningAdvisor() {
  const keys = [
    '/proc/sys/kernel/kptr_restrict',
    '/proc/sys/kernel/dmesg_restrict',
    '/proc/sys/kernel/unprivileged_bpf_disabled',
    '/proc/sys/kernel/yama/ptrace_scope',
    '/proc/sys/fs/protected_symlinks',
    '/proc/sys/kernel/core_pattern',
  ];
  const values: Record<string, string | null> = {};
  for (const p of keys) {
    const key = p.replace('/proc/sys/', '').replace(/\//g, '.');
    values[key] = await readSys(p);
  }
  const checks = parseSysctlHardening(values);
  const lockdown = await readSys('/sys/kernel/security/lockdown');
  const kaslr = (await readSys('/proc/cpuinfo'))?.includes('nx') ?? null;
  const available = checks.some(c => c.actual != null);
  const failed = checks.filter(c => c.actual != null && !c.ok);
  return {
    available,
    features: {
      126: makeFeature(
        failed.length ? 'warning' : 'ok',
        { checks },
        `${failed.length} sysctl hardening gaps`,
        failed.map(f => `Set ${f.key}=${f.want} (${f.label})`),
      ),
      137: makeFeature('info', { kaslrHint: kaslr }, 'KASLR/KPTI — verify CPU nx flag and cmdline nopti', []),
      138: makeFeature(
        values['kernel.unprivileged_bpf_disabled'] === '1' ? 'ok' : 'warning',
        { unprivileged_bpf_disabled: values['kernel.unprivileged_bpf_disabled'] },
        'Unprivileged BPF lockdown state',
        values['kernel.unprivileged_bpf_disabled'] !== '1' ? ['Set kernel.unprivileged_bpf_disabled=1'] : [],
      ),
      146: makeFeature(
        'info',
        { core_pattern: values['kernel.core_pattern'] },
        `core_pattern=${values['kernel.core_pattern'] ?? 'n/a'}`,
        [],
      ),
      150: makeFeature(
        lockdown != null ? 'ok' : 'unavailable',
        { lockdown: lockdown?.trim() },
        lockdown ? `Kernel lockdown: ${lockdown.trim()}` : 'Lockdown sysfs unavailable',
        [],
      ),
    },
  };
}
export async function suidSgidAudit() {
  // `find` exits 1 on the first unreadable directory under /usr, so `cmd` used
  // to discard a complete result and this audit reported zero setuid binaries.
  const find = await cmdAllowingPartial('find', ['/usr', '/bin', '/sbin', '-perm', '/6000', '-type', 'f', '-ls'], 20_000);
  const suid = parseFindSuid((find ?? '').split('\n'));
  const caps = [];
  for (const pid of samplePids(await listProcPids({ max: 200 }), 0.1, 5, 15)) {
    const status = await readProcPid(pid, 'status');
    const cap = /CapEff:\s*([0-9a-f]+)/i.exec(status ?? '')?.[1];
    if (cap && cap !== '0') {
      const comm = /Name:\s*(\S+)/.exec(status ?? '')?.[1];
      caps.push({ pid, comm, capEff: cap });
    }
  }
  const available = find != null;
  return {
    available,
    features: {
      127: makeFeature(
        suid.length > 80 ? 'warning' : 'ok',
        { suidCount: suid.length, sample: suid.slice(0, 10) },
        `${suid.length} setuid/setgid binaries under /usr,/bin,/sbin`,
        [],
      ),
      147: makeFeature(
        caps.length ? 'info' : 'ok',
        { capabilities: caps.slice(0, 10) },
        `${caps.length} processes with non-zero CapEff in sample`,
        [],
      ),
    },
  };
}
export async function worldWritableScan() {
  // Same exit-code caveat as the SUID audit above.
  const find = await cmdAllowingPartial('find', ['/tmp', '/var/tmp', os.homedir(), '-type', 'd', '-perm', '-0002', '-ls'], 15_000);
  const rows = parseFindSuid((find ?? '').split('\n'));
  const sticky = rows.filter(r => /tmp/.test(r));
  const available = find != null;
  return {
    available,
    features: {
      128: makeFeature(
        rows.length > 25 ? 'warning' : 'ok',
        { worldWritable: rows.length, sample: rows.slice(0, 8) },
        `${rows.length} world-writable directories in scan paths`,
        rows.length > 25 ? ['Remove unnecessary world-writable dirs'] : [],
      ),
      139: makeFeature(
        'info',
        { stickyTmp: sticky.length },
        'Sticky bit directories in tmp paths',
        [],
      ),
    },
  };
}
export async function pathIntegrityAudit() {
  const pathVar = process.env.PATH ?? '';
  const audit = auditPathEntries(pathVar);
  const ld = Object.entries(process.env).filter(([k]) => /^LD_/.test(k));
  const available = true;
  return {
    available,
    features: {
      129: makeFeature(
        audit.issues.length ? 'warning' : 'ok',
        audit,
        audit.issues.length ? `${audit.issues.length} PATH integrity issues` : 'PATH entries look sane',
        audit.issues.map(i => i.issue),
      ),
      140: makeFeature(
        ld.length ? 'warning' : 'ok',
        { ldVars: ld.map(([k]) => k) },
        ld.length ? `LD_* variables set: ${ld.map(([k]) => k).join(', ')}` : 'No LD_* hijack vars in environment',
        ld.length ? ['Unset LD_PRELOAD/LD_LIBRARY_PATH for production services'] : [],
      ),
      149: makeFeature(
        'info',
        { firejailHint: 'Use firejail profiles for untrusted apps' },
        'Firejail/profile hardening hint',
        [],
      ),
    },
  };
}
export async function envSecretLeakScan() {
  const leaks = scanEnvironSecrets(Object.entries(process.env));
  const sshAuth = process.env.SSH_AUTH_SOCK ?? null;
  const pids = samplePids(await listProcPids({ max: 128 }), 0.05, 6, 20);
  const procLeaks = [];
  for (const pid of pids) {
    const environ = await readProcPid(pid, 'environ');
    if (!environ) continue;
    const pairs: Array<readonly [string, string]> = environ.split('\0').flatMap(entry => {
      const separator = entry.indexOf('=');
      return separator > 0 ? [[entry.slice(0, separator), entry.slice(separator + 1)] as const] : [];
    });
    const found = scanEnvironSecrets(pairs);
    if (found.length) procLeaks.push({ pid, found: found.slice(0, 3) });
  }
  const available = true;
  return {
    available,
    features: {
      130: makeFeature(
        leaks.length || procLeaks.length ? 'warning' : 'ok',
        { self: leaks, processes: procLeaks.slice(0, 8) },
        `${leaks.length} secret-like env vars in self; ${procLeaks.length} processes flagged`,
        leaks.length ? ['Move secrets to credential helpers or systemd credentials'] : [],
      ),
      142: makeFeature(
        sshAuth ? 'info' : 'ok',
        { sshAuthSock: sshAuth },
        sshAuth ? 'SSH agent socket exposed in environment' : 'No SSH agent socket in environment',
        sshAuth ? ['Avoid agent forwarding to untrusted hosts'] : [],
      ),
    },
  };
}
export async function shellHistoryAudit() {
  const home = os.homedir();
  const files = ['.bash_history', '.zsh_history'];
  const risks = [];
  for (const f of files) {
    try {
      const text = await fs.readFile(path.join(home, f), 'utf8');
      risks.push(...auditShellHistory(text.split('\n')).map(r => ({ ...r, file: f })));
    } catch { /* optional */ }
  }
  const umask = await readSys('/etc/profile');
  const available = true;
  return {
    available,
    features: {
      131: makeFeature(
        risks.length ? 'warning' : 'ok',
        { risks: risks.slice(0, 15) },
        `${risks.length} shell history risks`,
        risks.length ? ['Avoid piping remote scripts; use package managers'] : [],
      ),
      141: makeFeature('info', { dotfiles: ['.bashrc', '.profile'] }, 'Review dotfiles for injection', []),
      148: makeFeature(
        umask != null ? 'info' : 'unavailable',
        { profileUmask: /umask\s+(\d+)/.exec(umask ?? '')?.[1] ?? null },
        'Secure umask defaults from /etc/profile',
        [],
      ),
    },
  };
}

export {
  tmuxInventory,
  xdgCompliance,
  systemdUserSession,
  wifiRegDomain,
  rfkillState,
} from './hardening-shell-collectors-part2.js';
