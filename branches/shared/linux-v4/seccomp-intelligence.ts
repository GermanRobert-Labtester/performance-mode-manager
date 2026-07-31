// seccomp-BPF syscall filtering — features 13–22.
import {
  cmd, makeFeature, guidanceFeature, emptyCollector, listProcPids, readProcPid,
} from './helpers.js';
import {
  classifyProfile,
  diffSeccompProfiles,
  extractSyscallNames,
  buildSystemdSystemCallFilter,
  buildArgFilterExample,
  ARCH_SYSCALL_MAP,
  SECCOMP_PROFILE_REPO,
  classifySyscall,
  rawProfileNames,
} from './seccomp-pure.js';
export * from './seccomp-pure.js';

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
async function inspectContainerSeccomp(id: string) {
  let securityOpt: unknown = null;
  let seccompPath: string | null = null;
  const inspect = await cmd('podman', ['inspect', id, '--format', '{{json .HostConfig.SecurityOpt}}'], 6_000);
  if (!inspect) return { securityOpt, seccompPath };
  try {
    securityOpt = JSON.parse(inspect);
    const options = Array.isArray(securityOpt) ? securityOpt : [];
    const sc = options.find(s => typeof s === 'string' && s.startsWith('seccomp='));
    seccompPath = sc ? String(sc).slice('seccomp='.length) : null;
  } catch {
    securityOpt = inspect.trim();
  }
  return { securityOpt, seccompPath };
}

async function ociSeccompHook() {
  const out = await cmd('podman', ['ps', '-a', '--format', '{{.ID}}\t{{.Names}}\t{{.Status}}'], 8_000);
  const containers = [];
  if (out) {
    for (const line of out.split('\n').filter(Boolean).slice(0, 12)) {
      const [id, name, status] = line.split('\t');
      const { securityOpt, seccompPath } = await inspectContainerSeccomp(id);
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

