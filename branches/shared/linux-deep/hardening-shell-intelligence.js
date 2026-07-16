// Hardening / shell intelligence — features 126–150.

import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import {
  cmd, readSys, readProcPid, listProcPids, makeFeature, samplePids,
} from './helpers.js';

const SECRET_PATTERNS = [
  /API[_-]?KEY/i, /SECRET/i, /TOKEN/i, /PASSWORD/i, /AWS_/i, /PRIVATE[_-]?KEY/i,
];

export function parseSysctlHardening(values = {}) {
  const checks = [
    { key: 'kernel.kptr_restrict', want: '2', label: 'KPTR restrict' },
    { key: 'kernel.dmesg_restrict', want: '1', label: 'dmesg restrict' },
    { key: 'kernel.unprivileged_bpf_disabled', want: '1', label: 'unprivileged BPF disabled' },
    { key: 'kernel.yama.ptrace_scope', want: '1', label: 'ptrace scope' },
    { key: 'fs.protected_symlinks', want: '1', label: 'protected symlinks' },
  ];
  return checks.map(c => ({
    ...c,
    actual: values[c.key] ?? null,
    ok: values[c.key] === c.want,
  }));
}

export function parseFindSuid(lines = []) {
  return lines.map(l => l.trim()).filter(Boolean).slice(0, 40);
}

export function auditPathEntries(pathVar = '') {
  const entries = String(pathVar).split(':').filter(Boolean);
  const issues = [];
  for (const e of entries) {
    if (e === '.') issues.push({ entry: e, issue: 'CWD in PATH' });
    if (e.startsWith('~/') || e === '~') issues.push({ entry: e, issue: 'Home-relative PATH' });
    if (/^\s*$/.test(e)) issues.push({ entry: e, issue: 'Empty PATH segment' });
  }
  return { entries, issues };
}

export function scanEnvironSecrets(pairs = []) {
  const leaks = [];
  for (const [key, value] of pairs) {
    if (SECRET_PATTERNS.some(p => p.test(key))) {
      leaks.push({ key, preview: String(value).slice(0, 4) + '…' });
    }
  }
  return leaks;
}

export function auditShellHistory(lines = []) {
  const risks = [];
  for (const line of lines) {
    if (/curl.*\|.*sh|wget.*\|.*bash/i.test(line)) risks.push({ type: 'pipe-to-shell', line: line.trim() });
    if (/--password[=\s]|PASS=/.test(line)) risks.push({ type: 'inline-secret', line: line.trim().slice(0, 80) });
  }
  return risks;
}

export function checkXdgCompliance(env = {}) {
  const required = ['XDG_CONFIG_HOME', 'XDG_CACHE_HOME', 'XDG_DATA_HOME'];
  const missing = required.filter(k => !env[k]);
  return { missing, compliant: missing.length === 0 };
}

export async function kernelHardeningAdvisor() {
  const keys = [
    '/proc/sys/kernel/kptr_restrict',
    '/proc/sys/kernel/dmesg_restrict',
    '/proc/sys/kernel/unprivileged_bpf_disabled',
    '/proc/sys/kernel/yama/ptrace_scope',
    '/proc/sys/fs/protected_symlinks',
    '/proc/sys/kernel/core_pattern',
  ];
  const values = {};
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
  const find = await cmd('find', ['/usr', '/bin', '/sbin', '-perm', '/6000', '-type', 'f', '-ls'], 20_000);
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
  const find = await cmd('find', ['/tmp', '/var/tmp', os.homedir(), '-type', 'd', '-perm', '-0002', '-ls'], 15_000);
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
    const pairs = environ.split('\0').map(s => s.split('=')).filter(p => p.length === 2);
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

export async function tmuxInventory() {
  const ls = await cmd('tmux', ['list-sessions', '-F', '#{session_name} #{session_windows}']);
  const sessions = (ls ?? '').split('\n').filter(Boolean).map(line => {
    const [name, windows] = line.split(' ');
    return { name, windows: Number.parseInt(windows ?? '0', 10) };
  });
  const available = ls != null;
  return {
    available,
    features: {
      132: makeFeature(
        available ? 'ok' : 'unavailable',
        { sessions },
        available ? `${sessions.length} tmux sessions` : 'tmux not running or not installed',
        [],
      ),
    },
  };
}

export async function xdgCompliance() {
  const compliance = checkXdgCompliance(process.env);
  const portal = await cmd('systemctl', ['--user', 'is-active', 'xdg-desktop-portal']);
  const available = true;
  return {
    available,
    features: {
      133: makeFeature(
        compliance.compliant ? 'ok' : 'info',
        compliance,
        compliance.compliant ? 'XDG base dirs exported' : `Missing XDG vars: ${compliance.missing.join(', ')}`,
        compliance.missing.map(m => `Export ${m} per XDG spec`),
      ),
      143: makeFeature(
        portal != null ? 'ok' : 'unavailable',
        { portalActive: portal?.trim() },
        `xdg-desktop-portal: ${portal?.trim() ?? 'n/a'}`,
        [],
      ),
    },
  };
}

export async function systemdUserSession() {
  const sessions = await cmd('loginctl', ['list-sessions', '--no-legend']);
  const lingering = await cmd('loginctl', ['show-user', os.userInfo().username, '-p', 'Linger']);
  const available = sessions != null;
  return {
    available,
    features: {
      134: makeFeature(
        'ok',
        { sessions: (sessions ?? '').split('\n').filter(Boolean).length },
        'systemd user session map via loginctl',
        [],
      ),
      144: makeFeature(
        lingering != null ? 'info' : 'unavailable',
        { linger: lingering?.trim() },
        lingering?.trim() ?? 'Linger state unknown',
        [],
      ),
    },
  };
}

export async function wifiRegDomain() {
  const reg = await cmd('iw', ['reg', 'get']);
  const available = reg != null;
  return {
    available,
    features: {
      135: makeFeature(
        available ? 'ok' : 'unavailable',
        { regdom: reg?.trim().slice(0, 400) },
        available ? 'WiFi regulatory domain captured' : 'iw not available',
        [],
      ),
    },
  };
}

export async function rfkillState() {
  const rfkill = await cmd('rfkill', ['list']);
  const bt = await cmd('bluetoothctl', ['show']);
  const discoverable = /Discoverable:\s*yes/i.test(bt ?? '');
  const available = rfkill != null;
  return {
    available,
    features: {
      136: makeFeature(
        available ? 'ok' : 'unavailable',
        { rfkill: rfkill?.trim().slice(0, 500) },
        'rfkill switch state inventory',
        [],
      ),
      145: makeFeature(
        bt != null ? (discoverable ? 'warning' : 'ok') : 'unavailable',
        { discoverable },
        discoverable ? 'Bluetooth adapter discoverable' : 'Bluetooth discoverability off or unknown',
        discoverable ? ['Disable discoverable mode when not pairing'] : [],
      ),
    },
  };
}

export async function collectHardeningShellIntelligence() {
  const parts = await Promise.all([
    kernelHardeningAdvisor(), suidSgidAudit(), worldWritableScan(), pathIntegrityAudit(),
    envSecretLeakScan(), shellHistoryAudit(), tmuxInventory(), xdgCompliance(),
    systemdUserSession(), wifiRegDomain(), rfkillState(),
  ]);
  const features = {};
  let available = false;
  for (const p of parts) {
    if (p.available) available = true;
    Object.assign(features, p.features);
  }
  return { available, features };
}