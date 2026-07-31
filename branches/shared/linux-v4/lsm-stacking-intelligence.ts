// LSM stacking & defence-in-depth — features 83–90.

import {
  cmd, readSys, makeFeature, guidanceFeature, emptyCollector, listProcPids, readProcPid,
} from './helpers.js';

export function parseLsmList(text = '') {
  return String(text).split(',').map(s => s.trim()).filter(Boolean);
}

export function explainLsmRoles(lsms: readonly string[] = []) {
  const roles: Readonly<Record<string, string>> = {
    capability: 'POSIX capability bounding',
    landlock: 'Unprivileged process sandbox (FS/net/signal)',
    lockdow: 'Kernel lockdown (integrity/confidentiality)',
    lockdown: 'Kernel lockdown (integrity/confidentiality)',
    yama: 'ptrace scope',
    selinux: 'Type enforcement MAC',
    apparmor: 'Path-based MAC profiles',
    smack: 'Simplified MAC labels',
    bpf: 'cgroup/LSM BPF hooks',
    ima: 'Integrity Measurement Architecture',
    evm: 'Extended Verification Module',
  };
  return lsms.map(name => ({
    name,
    role: roles[name] ?? 'LSM-specific access control',
  }));
}

export function yamaScopeMeaning(value: unknown) {
  const n = Number.parseInt(String(value ?? ''), 10);
  const map: Readonly<Record<number, string>> = {
    0: 'classic ptrace (any same-uid process)',
    1: 'restricted (parent/child dumpable only) — recommended default',
    2: 'admin-only (CAP_SYS_PTRACE)',
    3: 'ptrace fully disabled',
  };
  return {
    value: Number.isFinite(n) ? n : null,
    meaning: map[n] ?? 'unknown',
    debuggerImpact: n >= 2 ? 'gdb attach limited without privileges' : 'debuggers work for same-uid',
  };
}

export function lockdownMatrix(mode = 'none') {
  const m = String(mode).toLowerCase();
  const integrity = m.includes('integrity') || m.includes('confidentiality');
  const confidentiality = m.includes('confidentiality');
  return {
    mode: m || 'none',
    restricted: {
      kexec: integrity,
      kprobes: confidentiality,
      devMem: integrity,
      bpfUnpriv: integrity,
      hibernation: confidentiality,
      directPCI: confidentiality,
    },
  };
}

export function parseCapHex(hex: unknown) {
  try {
    const n = BigInt(`0x${String(hex).trim()}`);
    const names = [
      'CAP_CHOWN', 'CAP_DAC_OVERRIDE', 'CAP_DAC_READ_SEARCH', 'CAP_FOWNER',
      'CAP_FSETID', 'CAP_KILL', 'CAP_SETGID', 'CAP_SETUID', 'CAP_SETPCAP',
      'CAP_LINUX_IMMUTABLE', 'CAP_NET_BIND_SERVICE', 'CAP_NET_BROADCAST',
      'CAP_NET_ADMIN', 'CAP_NET_RAW', 'CAP_IPC_LOCK', 'CAP_IPC_OWNER',
      'CAP_SYS_MODULE', 'CAP_SYS_RAWIO', 'CAP_SYS_CHROOT', 'CAP_SYS_PTRACE',
      'CAP_SYS_PACCT', 'CAP_SYS_ADMIN', 'CAP_SYS_BOOT', 'CAP_SYS_NICE',
      'CAP_SYS_RESOURCE', 'CAP_SYS_TIME', 'CAP_SYS_TTY_CONFIG', 'CAP_MKNOD',
      'CAP_LEASE', 'CAP_AUDIT_WRITE', 'CAP_AUDIT_CONTROL', 'CAP_SETFCAP',
      'CAP_MAC_OVERRIDE', 'CAP_MAC_ADMIN', 'CAP_SYSLOG', 'CAP_WAKE_ALARM',
      'CAP_BLOCK_SUSPEND', 'CAP_AUDIT_READ', 'CAP_PERFMON', 'CAP_BPF',
      'CAP_CHECKPOINT_RESTORE',
    ];
    const held: string[] = [];
    for (let i = 0; i < names.length; i += 1) {
      if ((n >> BigInt(i)) & 1n) held.push(names[i]);
    }
    return held;
  } catch {
    return [];
  }
}

const DANGEROUS_CAPS = new Set([
  'CAP_SYS_ADMIN', 'CAP_SYS_PTRACE', 'CAP_SYS_MODULE', 'CAP_SYS_RAWIO',
  'CAP_BPF', 'CAP_PERFMON', 'CAP_NET_ADMIN', 'CAP_DAC_OVERRIDE',
]);

async function readActiveLockdown() {
  const lockdown = await readSys('/sys/kernel/security/lockdown')
    ?? await readSys('/sys/kernel/security/lockdown_mode');
  const activeLock = /\[([^\]]+)\]/.exec(lockdown ?? '')?.[1]
    ?? (lockdown?.includes('confidentiality') ? 'confidentiality'
      : lockdown?.includes('integrity') ? 'integrity' : 'none');
  return { lockdown, activeLock, matrix: lockdownMatrix(activeLock) };
}

async function sampleDangerousCaps() {
  const pids = await listProcPids({ max: 60 });
  const capSamples: Array<{
    readonly pid: number;
    readonly name: string;
    readonly held: string[];
    readonly dangerous: string[];
  }> = [];
  for (const pid of pids.slice(0, 40)) {
    const status = await readProcPid(pid, 'status');
    if (!status) continue;
    const name = /Name:\s*(\S+)/i.exec(status)?.[1] ?? String(pid);
    const capEff = /CapEff:\s*([0-9a-fA-F]+)/i.exec(status)?.[1];
    if (!capEff) continue;
    const held = parseCapHex(capEff);
    const dangerous = held.filter(c => DANGEROUS_CAPS.has(c));
    if (dangerous.length || held.length > 8) {
      capSamples.push({ pid, name, held: held.slice(0, 16), dangerous });
    }
  }
  return capSamples.sort((a, b) => b.dangerous.length - a.dangerous.length);
}

export async function collectLsmStackingIntelligence() {
  try {
    const lsmText = await readSys('/sys/kernel/security/lsm');
    const lsms = parseLsmList(lsmText ?? '');
    const roles = explainLsmRoles(lsms);
    const yama = await readSys('/proc/sys/kernel/yama/ptrace_scope');
    const yamaInfo = yamaScopeMeaning(yama);
    const { matrix } = await readActiveLockdown();
    let imaExists = false;
    try {
      imaExists = (await readSys('/sys/kernel/security/ima/policy')) != null;
    } catch {
      imaExists = false;
    }
    const sebool = await cmd('getsebool', ['-a'], 8_000);
    const seboolLines = (sebool ?? '').split('\n').filter(Boolean).slice(0, 20);
    const aaStatus = await cmd('aa-status', [], 6_000);
    const capSamples = await sampleDangerousCaps();

    const features = {
      83: makeFeature(
        lsms.length ? 'ok' : 'warning',
        { lsms, roles, order: 'boot lsm= stacking order' },
        lsms.length
          ? `Active LSM stack: ${lsms.join(' → ')}`
          : 'Could not read /sys/kernel/security/lsm',
        [],
      ),
      84: makeFeature(
        yama != null ? (yamaInfo.value === 0 ? 'warning' : 'ok') : 'info',
        yamaInfo,
        yama != null
          ? `Yama ptrace_scope=${yamaInfo.value}: ${yamaInfo.meaning}`
          : 'Yama ptrace_scope not available',
        yamaInfo.value === 0 ? ['Consider kernel.yama.ptrace_scope=1'] : [],
      ),
      85: makeFeature(
        'info',
        {
          sources: ['ausearch -m AVC', 'journalctl _TRANSPORT=audit', 'aa-status', 'sealert'],
          note: 'Correlate denials across all active LSMs when access fails',
          activeMac: lsms.filter(l => ['selinux', 'apparmor', 'smack', 'landlock'].includes(l)),
        },
        'LSM denial cross-correlator: check audit/AVC + AppArmor logs together',
        ['When debugging denials, query SELinux AVC and AppArmor logs in the same window'],
      ),
      86: guidanceFeature(
        imaExists || lsms.includes('ima') ? 'ok' : 'info',
        {
          samplePolicy: 'measure func=BPRM_CHECK mask=MAY_EXEC\nmeasure func=FILE_MMAP mask=MAY_EXEC\n',
          tradeoff: 'Integrity logging vs boot/runtime overhead',
          imaPolicyPresent: imaExists || lsms.includes('ima'),
        },
        'IMA/EVM policy builder: measure executed files & libraries (guidance)',
        ['Load policy via /sys/kernel/security/ima/policy when CONFIG_IMA_WRITE_POLICY=y'],
      ),
      87: makeFeature(
        'ok',
        matrix,
        `Kernel lockdown mode: ${matrix.mode}`,
        matrix.mode === 'none' ? ['Enable integrity lockdown on security-sensitive hosts'] : [],
      ),
      88: makeFeature(
        sebool ? 'ok' : 'info',
        {
          sample: seboolLines,
          tools: ['semanage boolean -l', 'sesearch --allow -b <bool>'],
        },
        sebool
          ? `SELinux booleans available (${seboolLines.length} sample lines)`
          : 'getsebool unavailable (SELinux not enforcing or not installed)',
        [],
      ),
      89: guidanceFeature(
        aaStatus ? 'ok' : 'info',
        {
          workflow: ['aa-genprof <binary>', 'exercise app', 'aa-logprof', 'apparmor_parser -r'],
          aaStatus: aaStatus?.slice(0, 400) ?? null,
        },
        'AppArmor profile generation assistant (aa-genprof workflow)',
        ['Start in complain mode; promote to enforce after review'],
      ),
      90: makeFeature(
        capSamples.length ? 'warning' : 'ok',
        {
          samples: capSamples.slice(0, 15),
          dangerousCaps: [...DANGEROUS_CAPS],
        },
        capSamples.length
          ? `${capSamples.length} process(es) with elevated/dangerous capabilities`
          : 'No high-capability processes in sample (or CapEff empty)',
        capSamples.slice(0, 3).map(s => `Review caps on ${s.name}: ${s.dangerous.join(', ')}`),
      ),
    };

    return {
      available: lsms.length > 0 || yama != null,
      features,
    };
  } catch {
    return emptyCollector();
  }
}
