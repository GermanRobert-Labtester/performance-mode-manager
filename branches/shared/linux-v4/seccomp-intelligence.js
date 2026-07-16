// seccomp-BPF syscall filtering — features 13–22.

import {
  cmd, makeFeature, guidanceFeature, emptyCollector, listProcPids, readProcPid,
} from './helpers.js';

export const SYSCALL_RISK = Object.freeze({
  read: 'safe',
  write: 'safe',
  openat: 'elevated',
  close: 'safe',
  mmap: 'elevated',
  mprotect: 'elevated',
  clone: 'elevated',
  execve: 'elevated',
  socket: 'elevated',
  connect: 'elevated',
  bind: 'elevated',
  ptrace: 'dangerous',
  process_vm_readv: 'dangerous',
  process_vm_writev: 'dangerous',
  kexec_load: 'kernel-only',
  init_module: 'kernel-only',
  delete_module: 'kernel-only',
  mount: 'dangerous',
  reboot: 'kernel-only',
  bpf: 'dangerous',
  perf_event_open: 'dangerous',
  keyctl: 'elevated',
  setns: 'dangerous',
  unshare: 'dangerous',
});

/** Common multi-arch syscall numbers (subset). */
export const ARCH_SYSCALL_MAP = Object.freeze({
  read: { x86_64: 0, aarch64: 63, riscv64: 63, armhf: 3 },
  write: { x86_64: 1, aarch64: 64, riscv64: 64, armhf: 4 },
  openat: { x86_64: 257, aarch64: 56, riscv64: 56, armhf: 322 },
  close: { x86_64: 3, aarch64: 57, riscv64: 57, armhf: 6 },
  clone: { x86_64: 56, aarch64: 220, riscv64: 220, armhf: 120 },
  execve: { x86_64: 59, aarch64: 221, riscv64: 221, armhf: 11 },
  ptrace: { x86_64: 101, aarch64: 117, riscv64: 117, armhf: 26 },
  bpf: { x86_64: 321, aarch64: 280, riscv64: 280, armhf: 386 },
  kexec_load: { x86_64: 246, aarch64: 104, riscv64: 104, armhf: 347 },
});

export const SECCOMP_PROFILE_REPO = Object.freeze({
  nginx: ['read', 'write', 'openat', 'close', 'mmap', 'mprotect', 'socket', 'bind', 'listen', 'accept4', 'epoll_ctl', 'epoll_wait', 'rt_sigaction', 'exit_group'],
  postgres: ['read', 'write', 'openat', 'close', 'mmap', 'clone', 'futex', 'epoll_wait', 'socket', 'connect', 'bind', 'listen'],
  redis: ['read', 'write', 'openat', 'close', 'epoll_ctl', 'epoll_wait', 'socket', 'bind', 'listen', 'accept4', 'clone'],
  node: ['read', 'write', 'openat', 'close', 'mmap', 'mprotect', 'clone', 'futex', 'epoll_ctl', 'epoll_wait', 'socket', 'connect', 'bind'],
});

export function classifySyscall(name) {
  const key = String(name ?? '').toLowerCase().replace(/^sys_/, '');
  return SYSCALL_RISK[key] ?? 'elevated';
}

export function classifyProfile(syscalls = []) {
  const rows = syscalls.map(s => ({ name: s, risk: classifySyscall(s) }));
  const dangerous = rows.filter(r => r.risk === 'dangerous' || r.risk === 'kernel-only');
  return {
    rows,
    dangerous: dangerous.map(d => d.name),
    level: dangerous.length ? 'warning' : 'ok',
  };
}

export function diffSeccompProfiles(a = {}, b = {}) {
  const setA = new Set([...(a.syscalls ?? a.names ?? []), ...Object.keys(a.syscalls ?? {})].filter(x => typeof x === 'string'));
  const setB = new Set([...(b.syscalls ?? b.names ?? []), ...Object.keys(b.syscalls ?? {})].filter(x => typeof x === 'string'));
  // Also accept { defaultAction, syscalls: [{ name }] } OCI shape
  const namesA = extractSyscallNames(a);
  const namesB = extractSyscallNames(b);
  const A = namesA.length ? new Set(namesA) : setA;
  const B = namesB.length ? new Set(namesB) : setB;
  const added = [...B].filter(x => !A.has(x)).sort();
  const removed = [...A].filter(x => !B.has(x)).sort();
  return { added, removed, unchanged: [...A].filter(x => B.has(x)).length };
}

export function extractSyscallNames(profile = {}) {
  if (Array.isArray(profile.syscalls)) {
    return profile.syscalls.flatMap(s => {
      if (typeof s === 'string') return [s];
      if (Array.isArray(s.names)) return s.names;
      if (s.name) return [s.name];
      return [];
    });
  }
  if (Array.isArray(profile.names)) return profile.names;
  return [];
}

export function buildSystemdSystemCallFilter(appName) {
  const list = SECCOMP_PROFILE_REPO[appName] ?? SECCOMP_PROFILE_REPO.node;
  return {
    appName,
    dropin: `[Service]
NoNewPrivileges=yes
SystemCallArchitectures=native
SystemCallFilter=@system-service
SystemCallFilter=~@privileged @resources
# Curated allow hints: ${list.join(' ')}
`,
    allowlist: list,
  };
}

export function buildArgFilterExample() {
  return {
    description: 'Allow openat only with O_RDONLY; block O_WRONLY/O_RDWR',
    libseccomp: [
      "seccomp_rule_add(ctx, SCMP_ACT_ALLOW, SCMP_SYS(openat), 1, SCMP_A2(SCMP_CMP_MASKED_EQ, O_ACCMODE, O_RDONLY))",
      "seccomp_rule_add(ctx, SCMP_ACT_ERRNO(EACCES), SCMP_SYS(openat), 1, SCMP_A2(SCMP_CMP_MASKED_EQ, O_ACCMODE, O_WRONLY))",
    ],
    jsonHint: {
      names: ['openat'],
      action: 'SCMP_ACT_ALLOW',
      args: [{ index: 2, value: 0, valueTwo: 3, op: 'SCMP_CMP_MASKED_EQ' }],
    },
  };
}

async function scanNoNewPrivs() {
  const pids = await listProcPids({ max: 120 });
  const missing = [];
  let checked = 0;
  for (const pid of pids.slice(0, 80)) {
    const status = await readProcPid(pid, 'status');
    if (!status) continue;
    checked += 1;
    const nnp = /NoNewPrivs:\s*(\d+)/i.exec(status)?.[1];
    const name = /Name:\s*(\S+)/i.exec(status)?.[1] ?? String(pid);
    const seccomp = Number.parseInt(/Seccomp:\s*(\d+)/i.exec(status)?.[1] ?? '0', 10);
    if (nnp !== '1' && seccomp === 0) {
      missing.push({ pid, name, NoNewPrivs: nnp, seccomp });
    }
  }
  return {
    available: checked > 0,
    features: {
      19: makeFeature(
        missing.length ? 'warning' : 'ok',
        { checked, missingNnp: missing.slice(0, 20), why: 'no_new_privs is required before installing seccomp filters that cannot be escaped via exec setuid' },
        `${missing.length} of ${checked} processes lack NoNewPrivs with no seccomp`,
        missing.slice(0, 3).map(m => `Set NoNewPrivileges=yes for ${m.name}`),
      ),
    },
  };
}

async function ociSeccompHook() {
  const out = await cmd('podman', ['ps', '-a', '--format', '{{.ID}}\t{{.Names}}\t{{.Status}}'], 8_000);
  const containers = [];
  if (out) {
    for (const line of out.split('\n').filter(Boolean).slice(0, 12)) {
      const [id, name, status] = line.split('\t');
      let securityOpt = null;
      let seccompPath = null;
      const inspect = await cmd('podman', ['inspect', id, '--format', '{{json .HostConfig.SecurityOpt}}'], 6_000);
      if (inspect) {
        try {
          securityOpt = JSON.parse(inspect);
          const sc = (securityOpt ?? []).find(s => String(s).startsWith('seccomp='));
          seccompPath = sc ? String(sc).slice('seccomp='.length) : null;
        } catch {
          securityOpt = inspect.trim();
        }
      }
      containers.push({
        id, name, status, securityOpt, seccompPath,
        isDefault: !seccompPath || seccompPath === 'default' || /default/i.test(String(seccompPath)),
      });
    }
  }
  const custom = containers.filter(c => !c.isDefault);
  return {
    available: out != null,
    features: {
      14: makeFeature(
        out == null ? 'unavailable' : (custom.length ? 'ok' : 'info'),
        {
          containers,
          dangerousStillCommon: ['ptrace', 'process_vm_writev', 'kexec_load', 'bpf'],
        },
        out == null
          ? 'podman not available for OCI seccomp inspection'
          : `${containers.length} container(s); ${custom.length} with custom seccomp path`,
        [],
      ),
    },
  };
}

async function violationLogHint() {
  const audit = await cmd('journalctl', ['-k', '-n', '40', '--no-pager'], 6_000);
  const lines = (audit ?? '').split('\n').filter(l => /seccomp|SIGSYS|audit.*seccomp/i.test(l));
  return {
    available: true,
    features: {
      16: makeFeature(
        lines.length ? 'warning' : 'ok',
        { recent: lines.slice(0, 15), sources: ['journal -k', 'auditd', 'bpftrace seccomp:seccomp_entry'] },
        lines.length
          ? `${lines.length} recent kernel/journal lines mention seccomp/SIGSYS`
          : 'No recent seccomp/SIGSYS lines in kernel journal sample',
        lines.length ? ['Group by syscall number; map with ausyscall or ARCH_SYSCALL_MAP'] : [],
      ),
    },
  };
}

export async function collectSeccompIntelligence() {
  try {
    const [nnp, oci, viol] = await Promise.all([
      scanNoNewPrivs(),
      ociSeccompHook(),
      violationLogHint(),
    ]);

    const demoA = { syscalls: [{ names: ['read', 'write', 'openat', 'close'] }] };
    const demoB = { syscalls: [{ names: ['read', 'write', 'openat', 'close', 'ptrace', 'clone'] }] };
    const diff = diffSeccompProfiles(demoA, demoB);
    const risk = classifyProfile(extractSyscallNames(demoB));
    const nginxDropin = buildSystemdSystemCallFilter('nginx');
    const argFilter = buildArgFilterExample();

    const features = {
      13: guidanceFeature(
        'info',
        { tools: ['bpftrace raw_syscalls:sys_enter', 'sandprint', 'oci-seccomp-bpf-hook'], output: 'OCI seccomp JSON allowlist' },
        'Syscall profile auto-generator: trace target under eBPF then emit minimal allowlist JSON (guidance)',
        ['Prefer oci-seccomp-bpf-hook for containers; reduce with risk classifier before deploy'],
      ),
      ...oci.features,
      15: makeFeature(
        'ok',
        { demoDiff: diff, note: 'Pass two OCI seccomp profile objects to diffSeccompProfiles()' },
        `Allowlist diff demo: +${diff.added.join(',')} −${diff.removed.join(',') || '∅'}`,
        diff.added.includes('ptrace') ? ['Regression: ptrace newly allowed'] : [],
      ),
      ...viol.features,
      17: guidanceFeature(
        'info',
        {
          flag: 'SECCOMP_FILTER_FLAG_NEW_LISTENER',
          action: 'SECCOMP_RET_USER_NOTIF',
          use: 'supervisor inspects blocked syscalls without hard kill',
        },
        'seccomp notify mode manager: USER_NOTIF listener for policy development (guidance)',
        ['Requires libseccomp notify API and a userspace agent holding the listener FD'],
      ),
      18: makeFeature(
        risk.level === 'warning' ? 'warning' : 'ok',
        risk,
        risk.dangerous.length
          ? `Risk classifier flags: ${risk.dangerous.join(', ')}`
          : 'No dangerous syscalls in sample profile',
        risk.dangerous.map(s => `Consider removing ${s} from allowlist`),
      ),
      ...nnp.features,
      20: makeFeature(
        'ok',
        { repo: Object.keys(SECCOMP_PROFILE_REPO), sample: nginxDropin },
        `Seccomp profile repository: ${Object.keys(SECCOMP_PROFILE_REPO).join(', ')}`,
        ['Deploy as systemd SystemCallFilter= drop-in after dry-run'],
      ),
      21: guidanceFeature(
        'info',
        argFilter,
        'Argument-level syscall filter builder: openat O_RDONLY allow example (libseccomp)',
        ['Generate SCMP_CMP_MASKED_EQ rules for flag bits; test with seccomp notify first'],
      ),
      22: makeFeature(
        'ok',
        { map: ARCH_SYSCALL_MAP, arches: ['x86_64', 'aarch64', 'riscv64', 'armhf'] },
        'Cross-architecture syscall number map for multi-arch seccomp profiles',
        ['Prefer SystemCallArchitectures=native or name-based OCI profiles over raw numbers'],
      ),
    };

    return {
      available: nnp.available || oci.available || true,
      features,
    };
  } catch {
    return emptyCollector();
  }
}
