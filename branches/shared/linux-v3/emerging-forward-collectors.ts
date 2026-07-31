// Emerging / forward-looking kernel & platform intelligence — features 175–194.
// Async collectors extracted from emerging-forward-intelligence.ts.
import fs from 'fs/promises';
import path from 'path';
import {
  cmd, readSys, makeFeature, readKernelConfig, parseKeyValueColon,
} from './helpers.js';
import { detectDistro } from './distro-abstraction.js';
import { parseAndEvaluateManifest } from './feature-manifest.js';
import type { CollectorResult, FeatureMap } from './helpers.js';
import {
  parseThpPolicy,
  parseVulnerabilityLines,
  rankEtcHits,
  semanticMatchScore,
  ETC_SAMPLE_FILES,
  type EtcHit,
} from './emerging-forward-pure.js';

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
  const rows: Array<{ name: string; state: string | null }> = [];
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

export {
  inspectKsm,
  inspectThp,
  inspectNspawn,
  semanticEtcSearch,
  inspectFutexFeatures,
  inspectMglru,
  inspectOomGroup,
  inspectPsiStack,
  inspectZstdModule,
  evaluateEmergingManifest,
} from './emerging-forward-collectors-part2.js';
