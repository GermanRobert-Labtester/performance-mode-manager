// Emerging / forward-looking kernel & platform intelligence — features 175–194.

import fs from 'fs/promises';
import path from 'path';
import {
  cmd, readSys, makeFeature, readKernelConfig, parseKeyValueColon,
} from './helpers.js';
import { detectDistro } from './distro-abstraction.js';
import { parseAndEvaluateManifest } from './feature-manifest.js';

const ETC_SAMPLE_FILES = Object.freeze([
  '/etc/sysctl.d/99-performance.conf',
  '/etc/systemd/system.conf',
  '/etc/security/limits.conf',
  '/etc/fstab',
  '/etc/ssh/sshd_config',
]);

export function parseVulnerabilityLines(text = '') {
  return String(text ?? '').split('\n').map(l => l.trim()).filter(Boolean).map(line => {
    const [name, state] = line.split(':').map(s => s.trim());
    return { name, state: state ?? 'unknown' };
  });
}

export function parseThpPolicy(enabled = '') {
  const val = String(enabled ?? '').trim().toLowerCase();
  if (['always', '[always]', 'madvise', '[madvise]', 'never', '[never]'].includes(val)) {
    return val.replace(/[[\]]/g, '');
  }
  return val || 'unknown';
}

export function rankEtcHits(hits = []) {
  return [...hits].sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
}

export function semanticMatchScore(query, text) {
  const q = String(query ?? '').toLowerCase().split(/\s+/).filter(w => w.length > 2);
  const blob = String(text ?? '').toLowerCase();
  if (!q.length) return 0;
  let hits = 0;
  for (const word of q) {
    if (blob.includes(word)) hits += 1;
  }
  return hits / q.length;
}

export async function inspectLandlock() {
  const abi = await readSys('/sys/kernel/security/lsm');
  const landlockDir = await readSys('/sys/kernel/security/landlock/restrict_self_sandbox');
  const rules = landlockDir != null;
  const lsmList = String(abi ?? '').split(',').map(s => s.trim()).filter(Boolean);
  const hasLandlock = lsmList.includes('landlock') || rules;
  const available = abi != null;
  return {
    available,
    features: {
      175: makeFeature(
        hasLandlock ? 'ok' : 'info',
        { lsm: lsmList, restrictSelfSandbox: landlockDir },
        hasLandlock ? 'Landlock LSM active' : 'Landlock not enabled in LSM list',
        hasLandlock ? [] : ['Kernel 5.13+ with landlock in LSM for sandboxing'],
      ),
    },
  };
}

export async function inspectIoUring() {
  const config = await readKernelConfig();
  const hasConfig = /CONFIG_IO_URING=y/m.test(config ?? '');
  const disabled = await readSys('/proc/sys/kernel/io_uring_disabled');
  const available = config != null || disabled != null;
  const enabled = disabled === '0' || (hasConfig && disabled == null);
  return {
    available,
    features: {
      176: makeFeature(
        enabled ? 'ok' : 'warning',
        { hasConfig, io_uring_disabled: disabled },
        enabled ? 'io_uring enabled' : `io_uring restricted (disabled=${disabled ?? 'n/a'})`,
        enabled ? [] : ['Set kernel.io_uring_disabled=0 if workloads need io_uring'],
      ),
    },
  };
}

export async function inspectBpfLsm() {
  const lsm = await readSys('/sys/kernel/security/lsm');
  const bpf = String(lsm ?? '').includes('bpf');
  const available = lsm != null;
  return {
    available,
    features: {
      177: makeFeature(
        bpf ? 'ok' : 'info',
        { lsm },
        bpf ? 'BPF LSM listed in active LSMs' : 'BPF LSM not in active LSM stack',
        bpf ? [] : ['Enable CONFIG_BPF_LSM and lsm=...,bpf for programmatic MAC'],
      ),
    },
  };
}

export async function inspectCpuVulnerabilities() {
  const dir = '/sys/devices/system/cpu/vulnerabilities';
  let rows = [];
  try {
    const names = await fs.readdir(dir);
    for (const name of names.slice(0, 32)) {
      const state = await readSys(path.join(dir, name));
      rows.push({ name, state });
    }
  } catch { /* sysfs absent */ }
  const mitigated = rows.filter(r => /mitigation|not affected|immune/i.test(r.state ?? ''));
  const available = rows.length > 0;
  return {
    available,
    features: {
      178: makeFeature(
        available ? 'ok' : 'unavailable',
        { rows, mitigated: mitigated.length, total: rows.length },
        available
          ? `${mitigated.length}/${rows.length} CPU vulnerabilities mitigated or not affected`
          : 'CPU vulnerabilities sysfs unavailable',
        [],
      ),
    },
  };
}

export async function inspectIma() {
  const policy = await readSys('/sys/kernel/security/ima/policy');
  const ascii = await readSys('/sys/kernel/security/ima/ascii_runtime_measurements');
  const available = policy != null || ascii != null;
  const active = Boolean(ascii && ascii.length > 0);
  return {
    available,
    features: {
      179: makeFeature(
        active ? 'ok' : 'info',
        { policyPresent: policy != null, measurementBytes: ascii?.length ?? 0 },
        active ? 'IMA runtime measurements present' : 'IMA configured but no runtime measurements',
        active ? [] : ['Load IMA policy for measured boot attestation'],
      ),
    },
  };
}

export async function inspectKdump() {
  const cfg = await readSys('/etc/kdump.conf');
  const service = await cmd('systemctl', ['is-enabled', 'kdump.service']);
  const available = cfg != null || service != null;
  const enabled = service?.trim() === 'enabled';
  return {
    available,
    features: {
      180: makeFeature(
        enabled ? 'ok' : 'info',
        { kdumpConf: cfg?.slice(0, 200) ?? null, service: service?.trim() ?? null },
        enabled ? 'kdump.service enabled' : 'kdump not enabled — crash dumps may be incomplete',
        enabled ? [] : ['Enable kdump for post-mortem kernel debugging'],
      ),
    },
  };
}

export async function inspectPerfParanoid() {
  const val = await readSys('/proc/sys/kernel/perf_event_paranoid');
  const n = Number.parseInt(val ?? '', 10);
  const available = val != null;
  const level = Number.isFinite(n) ? n : null;
  const status = level != null && level <= 2 ? 'ok' : 'warning';
  return {
    available,
    features: {
      181: makeFeature(
        status,
        { perf_event_paranoid: level },
        level != null ? `perf_event_paranoid=${level}` : 'perf_event_paranoid unreadable',
        level != null && level > 2 ? ['Lower perf_event_paranoid for unprivileged perf'] : [],
      ),
    },
  };
}

export async function inspectLockdown() {
  const mode = await readSys('/sys/kernel/security/lockdown');
  const available = mode != null;
  const integrity = /integrity|\[integrity\]/i.test(mode ?? '');
  return {
    available,
    features: {
      182: makeFeature(
        available ? (integrity ? 'ok' : 'info') : 'unavailable',
        { lockdown: mode?.trim() ?? null },
        available ? `Kernel lockdown: ${mode?.trim()}` : 'Lockdown sysfs unavailable',
        [],
      ),
    },
  };
}

export async function inspectMdadm() {
  const mdstat = await readSys('/proc/mdstat');
  const detail = await cmd('mdadm', ['--detail', '--scan']);
  const arrays = (mdstat ?? '').split('\n').filter(l => /^md\d+/.test(l));
  const available = mdstat != null;
  const active = arrays.length > 0;
  return {
    available,
    features: {
      183: makeFeature(
        active ? 'ok' : 'info',
        { arrays: arrays.length, mdstat: mdstat?.trim().slice(0, 300) ?? null, scan: detail?.trim().slice(0, 200) ?? null },
        active ? `${arrays.length} MD arrays in /proc/mdstat` : 'No software RAID arrays detected',
        [],
      ),
    },
  };
}

export async function inspectOomd() {
  const active = await cmd('systemctl', ['is-active', 'systemd-oomd.service']);
  const enabled = await cmd('systemctl', ['is-enabled', 'systemd-oomd.service']);
  const available = active != null || enabled != null;
  const running = active?.trim() === 'active';
  return {
    available,
    features: {
      184: makeFeature(
        running ? 'ok' : 'info',
        { active: active?.trim() ?? null, enabled: enabled?.trim() ?? null },
        running ? 'systemd-oomd active' : 'systemd-oomd not running — PSI-driven OOM kills disabled',
        running ? [] : ['Enable systemd-oomd on cgroup v2 desktops'],
      ),
    },
  };
}

export async function inspectKsm() {
  const run = await readSys('/sys/kernel/mm/ksm/run');
  const pages = await readSys('/sys/kernel/mm/ksm/pages_shared');
  const available = run != null;
  const enabled = run === '1';
  return {
    available,
    features: {
      185: makeFeature(
        available ? 'info' : 'unavailable',
        { run, pages_shared: pages },
        enabled ? `KSM running — ${pages ?? 0} pages shared` : 'KSM disabled (typical for desktops)',
        enabled ? ['KSM adds CPU overhead — disable on latency-sensitive hosts'] : [],
      ),
    },
  };
}

export async function inspectThp() {
  const enabled = await readSys('/sys/kernel/mm/transparent_hugepage/enabled');
  const defrag = await readSys('/sys/kernel/mm/transparent_hugepage/defrag');
  const policy = parseThpPolicy(enabled);
  const available = enabled != null;
  const desktopFriendly = policy === 'madvise' || policy === 'never';
  return {
    available,
    features: {
      186: makeFeature(
        available ? (desktopFriendly ? 'ok' : 'warning') : 'unavailable',
        { enabled: policy, defrag: defrag?.trim() ?? null },
        available ? `THP policy: ${policy}` : 'THP sysfs unavailable',
        !desktopFriendly ? ['Consider THP=madvise for lower latency jitter'] : [],
      ),
    },
  };
}

export async function inspectNspawn() {
  const list = await cmd('machinectl', ['list', '--no-legend', '--no-pager']);
  const count = (list ?? '').split('\n').filter(l => l.trim()).length;
  const available = list != null;
  return {
    available,
    features: {
      187: makeFeature(
        available ? 'ok' : 'unavailable',
        { machineCount: count },
        available ? `${count} systemd-nspawn/machinectl machines` : 'machinectl unavailable',
        [],
      ),
    },
  };
}

export async function semanticEtcSearch(query = 'swappiness', { maxFiles = 5 } = {}) {
  const hits = [];
  for (const file of ETC_SAMPLE_FILES) {
    try {
      const text = await fs.readFile(file, 'utf8');
      const score = semanticMatchScore(query, text);
      if (score > 0) hits.push({ file, score, excerpt: text.split('\n').find(l => l.toLowerCase().includes(query.split(' ')[0])) ?? null });
    } catch { /* skip unreadable */ }
  }
  const ranked = rankEtcHits(hits).slice(0, maxFiles);
  const available = ranked.length > 0;
  return {
    available,
    features: {
      188: makeFeature(
        available ? 'ok' : 'info',
        { query, hits: ranked },
        available
          ? `Semantic /etc search found ${ranked.length} hits for "${query}"`
          : `No /etc hits for "${query}" in sample set`,
        available ? [] : ['Expand etc search corpus or run with broader query'],
      ),
    },
  };
}

export async function inspectFutexFeatures() {
  const config = await readKernelConfig();
  const hasFutex2 = /CONFIG_FUTEX=y/m.test(config ?? '');
  const available = config != null;
  return {
    available,
    features: {
      189: makeFeature(
        'info',
        { futex: hasFutex2 },
        'Futex2 userspace API availability varies by glibc/kernel — verify runtime needs',
        [],
      ),
    },
  };
}

export async function inspectMglru() {
  const vmstat = await cmd('cat', ['/proc/vmstat']);
  const hasMglru = /lru_/.test(vmstat ?? '') || /CONFIG_LRU_GEN=y/.test(await readKernelConfig() ?? '');
  const available = vmstat != null;
  return {
    available,
    features: {
      190: makeFeature(
        hasMglru ? 'ok' : 'info',
        { mglruHint: hasMglru },
        hasMglru ? 'MGLRU / LRU generation signals present' : 'MGLRU not detected — kernel may use classic LRU',
        [],
      ),
    },
  };
}

export async function inspectOomGroup() {
  const cgroupRoot = '/sys/fs/cgroup/user.slice';
  let hasOomGroup = false;
  try {
    const text = await fs.readFile(path.join(cgroupRoot, 'cgroup.controllers'), 'utf8');
    hasOomGroup = text.includes('memory');
    const events = await readSys(path.join(cgroupRoot, 'memory.events'));
    if (events) hasOomGroup = true;
  } catch { /* cgroup v1 or permission */ }
  const available = hasOomGroup;
  return {
    available,
    features: {
      191: makeFeature(
        available ? 'ok' : 'info',
        { cgroupRoot, memoryController: hasOomGroup },
        available ? 'cgroup v2 memory controller available for oom.group' : 'cgroup v2 memory hints unavailable',
        available ? [] : ['Migrate to unified cgroup v2 for memory.oom.group'],
      ),
    },
  };
}

export async function inspectPsiStack() {
  const cpu = await readSys('/proc/pressure/cpu');
  const mem = await readSys('/proc/pressure/memory');
  const io = await readSys('/proc/pressure/io');
  const available = Boolean(cpu || mem || io);
  return {
    available,
    features: {
      192: makeFeature(
        available ? 'ok' : 'unavailable',
        {
          cpu: parseKeyValueColon(cpu ?? ''),
          memory: parseKeyValueColon(mem ?? ''),
          io: parseKeyValueColon(io ?? ''),
        },
        available ? 'PSI cpu/memory/io available' : 'PSI interfaces unavailable',
        [],
      ),
    },
  };
}

export async function inspectZstdModule() {
  const config = await readKernelConfig();
  const hasZstd = /CONFIG_MODULE_COMPRESS_ZSTD=y/m.test(config ?? '');
  const available = config != null;
  return {
    available,
    features: {
      193: makeFeature(
        hasZstd ? 'ok' : 'info',
        { moduleCompressZstd: hasZstd },
        hasZstd ? 'Kernel built with zstd module compression' : 'zstd module compression not enabled',
        [],
      ),
    },
  };
}

export async function evaluateEmergingManifest() {
  const uname = await cmd('uname', ['-r']);
  const distro = await detectDistro();
  const manifestText = `
[meta]
title = "linux-v3-emerging"
kernel = ">= 5.13"
distros = ["fedora", "debian", "arch"]

[features.landlock]
title = "Landlock sandbox"
kernel = ">= 5.13"

[features.oomd]
title = "systemd-oomd"
distros = ["fedora", "debian"]
`;
  const evaluated = parseAndEvaluateManifest(manifestText, {
    kernel: uname?.trim(),
    osRelease: distro.osRelease,
    distro: distro.distro,
  });
  const available = true;
  return {
    available,
    features: {
      194: makeFeature(
        evaluated.compatible ? 'ok' : 'warning',
        evaluated,
        evaluated.compatible
          ? `Manifest compatible with ${distro.prettyName ?? distro.distro}`
          : 'Manifest compatibility gaps detected',
        evaluated.compatible ? [] : [evaluated.kernelCheck.reason, evaluated.distroCheck.reason].filter(Boolean),
      ),
    },
  };
}

export async function collectEmergingForwardIntelligence(options = {}) {
  const query = options.etcQuery ?? 'swappiness';
  const parts = await Promise.all([
    inspectLandlock(),
    inspectIoUring(),
    inspectBpfLsm(),
    inspectCpuVulnerabilities(),
    inspectIma(),
    inspectKdump(),
    inspectPerfParanoid(),
    inspectLockdown(),
    inspectMdadm(),
    inspectOomd(),
    inspectKsm(),
    inspectThp(),
    inspectNspawn(),
    semanticEtcSearch(query),
    inspectFutexFeatures(),
    inspectMglru(),
    inspectOomGroup(),
    inspectPsiStack(),
    inspectZstdModule(),
    evaluateEmergingManifest(),
  ]);

  const features = {};
  let available = false;
  for (const part of parts) {
    if (part?.available) available = true;
    Object.assign(features, part.features ?? {});
  }

  return { available, features, moduleKey: 'emerging-forward' };
}