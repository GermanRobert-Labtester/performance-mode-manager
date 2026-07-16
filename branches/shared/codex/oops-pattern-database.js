// Kernel oops pattern database with version ranges and CVE references.

export function parseKernelVersion(version = '') {
  const m = /^(\d+)\.(\d+)\.(\d+)/.exec(String(version));
  if (!m) return { major: 0, minor: 0, patch: 0, raw: version };
  return {
    major: Number.parseInt(m[1], 10),
    minor: Number.parseInt(m[2], 10),
    patch: Number.parseInt(m[3], 10),
    raw: version,
  };
}

export function kernelInRange(version, { min = null, max = null } = {}) {
  const v = parseKernelVersion(version);
  const toNum = k => k.major * 1_000_000 + k.minor * 1_000 + k.patch;
  const n = toNum(v);
  if (min) {
    const lo = parseKernelVersion(min);
    if (n < toNum(lo)) return false;
  }
  if (max) {
    const hi = parseKernelVersion(max);
    if (n > toNum(hi)) return false;
  }
  return true;
}

export function hashOopsSignature(frames = []) {
  return frames.slice(0, 3).join('|');
}

export const KERNEL_OOPS_PATTERNS = Object.freeze([
  {
    id: 'amdgpu-gfx-timeout',
    frames: ['amdgpu_job_timedout', 'drm_sched_run_job'],
    kernelMin: '5.15', kernelMax: null,
    description: 'AMDGPU GFX job timeout — driver or firmware hang',
    action: 'Update amdgpu firmware + kernel; check dmesg for GPU resets',
    cve: null,
    fixedIn: '6.13',
  },
  {
    id: 'nvme-timeout',
    frames: ['nvme_timeout', 'blk_mq_timeout'],
    kernelMin: '4.0', kernelMax: null,
    description: 'NVMe command timeout',
    action: 'Check SMART, ASPM settings, NVMe firmware',
    cve: null,
  },
  {
    id: 'oom-killer',
    frames: ['oom_kill_process', 'out_of_memory'],
    kernelMin: null, kernelMax: null,
    description: 'Kernel OOM killer invoked',
    action: 'Review PSI memory; reduce RSS-heavy processes or tune zram',
    cve: null,
  },
  {
    id: 'null-ptr-deref',
    frames: ['general_protection_fault', 'BUG: unable to handle'],
    kernelMin: null, kernelMax: null,
    description: 'Kernel NULL pointer or GPF — likely driver bug',
    action: 'Capture full oops; bisect recent kernel/module changes',
    cve: null,
  },
  {
    id: 'wifi-fw-crash',
    frames: ['iwlwifi', 'Microcode SW error'],
    kernelMin: '5.10', kernelMax: null,
    description: 'Intel Wi-Fi firmware crash',
    action: 'Update linux-firmware package; disable power save if recurring',
    cve: null,
  },
  {
    id: 'ext4-error',
    frames: ['ext4_error', 'ext4_find_entry'],
    kernelMin: null, kernelMax: null,
    description: 'ext4 filesystem metadata error',
    action: 'Run fsck from live media; check disk health (SMART)',
    cve: null,
  },
  {
    id: 'btrfs-corruption',
    frames: ['btrfs', 'corrupt'],
    kernelMin: null, kernelMax: null,
    description: 'Btrfs detected corruption',
    action: 'btrfs scrub; restore from snapshot if checksum errors persist',
    cve: null,
  },
  {
    id: 'soft-lockup',
    frames: ['watchdog', 'soft lockup'],
    kernelMin: null, kernelMax: null,
    description: 'CPU soft lockup — kernel thread stuck',
    action: 'Check watchdog_thresh; profile with perf if reproducible',
    cve: null,
  },
  {
    id: 'hard-lockup',
    frames: ['NMI watchdog', 'Watchdog detected hard LOCKUP'],
    kernelMin: null, kernelMax: null,
    description: 'Hard lockup on CPU',
    action: 'Hardware/thermal issue or buggy driver — check journal + mcelog',
    cve: null,
  },
  {
    id: 'tcp-cubic-bug',
    frames: ['tcp_cubic', 'tcp_write_xmit'],
    kernelMin: '6.6', kernelMax: '6.8',
    description: 'Known TCP stack edge case (example range-gated pattern)',
    action: 'Update kernel past 6.8 or switch congestion control',
    cve: 'CVE-EXAMPLE-0000',
    fixedIn: '6.9',
  },
]);

export function matchKernelOops(frames = [], kernelVersion = '', patterns = KERNEL_OOPS_PATTERNS) {
  const signature = hashOopsSignature(frames);
  for (const pattern of patterns) {
    const frameHit = pattern.frames.every(f => frames.some(frame => frame.includes(f)));
    if (!frameHit) continue;
    const inRange = kernelInRange(kernelVersion, { min: pattern.kernelMin, max: pattern.kernelMax });
    const fixed = pattern.fixedIn && !kernelInRange(kernelVersion, { min: pattern.fixedIn });
    return {
      matched: true,
      pattern,
      kernelVersion,
      signature,
      frames: frames.slice(0, 5),
      inAffectedRange: inRange,
      alreadyFixed: Boolean(fixed),
      recommendation: fixed
        ? `Already fixed in kernel ${pattern.fixedIn} — update and reboot`
        : pattern.action,
    };
  }
  return { matched: false, signature, frames: frames.slice(0, 5) };
}