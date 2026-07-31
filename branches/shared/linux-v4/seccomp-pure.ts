// seccomp-BPF syscall filtering — features 13–22.
// Pure + shared decls (async collectors live in seccomp-intelligence.ts).

import {
  cmd, makeFeature, guidanceFeature, emptyCollector, listProcPids, readProcPid,
} from './helpers.js';

export const SYSCALL_RISK: Readonly<Record<string, string>> = Object.freeze({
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

export const SECCOMP_PROFILE_REPO: Readonly<Record<string, readonly string[]>> = Object.freeze({
  nginx: ['read', 'write', 'openat', 'close', 'mmap', 'mprotect', 'socket', 'bind', 'listen', 'accept4', 'epoll_ctl', 'epoll_wait', 'rt_sigaction', 'exit_group'],
  postgres: ['read', 'write', 'openat', 'close', 'mmap', 'clone', 'futex', 'epoll_wait', 'socket', 'connect', 'bind', 'listen'],
  redis: ['read', 'write', 'openat', 'close', 'epoll_ctl', 'epoll_wait', 'socket', 'bind', 'listen', 'accept4', 'clone'],
  node: ['read', 'write', 'openat', 'close', 'mmap', 'mprotect', 'clone', 'futex', 'epoll_ctl', 'epoll_wait', 'socket', 'connect', 'bind'],
});

export function classifySyscall(name: unknown) {
  const key = String(name ?? '').toLowerCase().replace(/^sys_/, '');
  return SYSCALL_RISK[key] ?? 'elevated';
}

export function classifyProfile(syscalls: readonly string[] = []) {
  const rows = syscalls.map(s => ({ name: s, risk: classifySyscall(s) }));
  const dangerous = rows.filter(r => r.risk === 'dangerous' || r.risk === 'kernel-only');
  return {
    rows,
    dangerous: dangerous.map(d => d.name),
    level: dangerous.length ? 'warning' : 'ok',
  };
}

export interface SeccompProfile {
  readonly syscalls?: ReadonlyArray<string | { readonly names?: readonly string[]; readonly name?: string }> | Readonly<Record<string, unknown>>;
  readonly names?: readonly string[];
}

export function rawProfileNames(profile: SeccompProfile): string[] {
  if (Array.isArray(profile.syscalls)) {
    return profile.syscalls.filter((item): item is string => typeof item === 'string');
  }
  if (profile.syscalls && typeof profile.syscalls === 'object') return Object.keys(profile.syscalls);
  return [...(profile.names ?? [])];
}

export function diffSeccompProfiles(a: SeccompProfile = {}, b: SeccompProfile = {}) {
  const setA = new Set(rawProfileNames(a));
  const setB = new Set(rawProfileNames(b));
  // Also accept { defaultAction, syscalls: [{ name }] } OCI shape
  const namesA = extractSyscallNames(a);
  const namesB = extractSyscallNames(b);
  const A = namesA.length ? new Set(namesA) : setA;
  const B = namesB.length ? new Set(namesB) : setB;
  const added = [...B].filter(x => !A.has(x)).sort();
  const removed = [...A].filter(x => !B.has(x)).sort();
  return { added, removed, unchanged: [...A].filter(x => B.has(x)).length };
}

export function extractSyscallNames(profile: SeccompProfile = {}) {
  if (Array.isArray(profile.syscalls)) {
    return profile.syscalls.flatMap(s => {
      if (typeof s === 'string') return [s];
      if (Array.isArray(s.names)) return [...s.names];
      if (s.name) return [s.name];
      return [];
    });
  }
  if (Array.isArray(profile.names)) return profile.names;
  return [];
}

export function buildSystemdSystemCallFilter(appName: string) {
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

