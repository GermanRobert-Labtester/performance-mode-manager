// Cgroup governance collectors (part 3).
import path from 'path';
import {
  readSys, makeFeature,
} from './helpers.js';
import {
  parsePressureFile,
  buildSystemPsiSummary,
  SLICE_CGROUP_PATHS,
} from '../monitoring/psi-intelligence.js';
import {
  detectContainerThrottle,
} from '../monitoring/container-cgroup-intelligence.js';
import {
  parseOomGroupPolicy,
} from './cgroup-governance-pure.js';
import { readSliceRow } from './cgroup-governance-collectors.js';

export async function detectCgroupCpuThrottle() {
  const cgroups: Array<{ path: string; name: string; cpuStat: string }> = [];
  for (const slice of SLICE_CGROUP_PATHS) {
    const cpuStat = await readSys(path.join(slice.path, 'cpu.stat'));
    if (cpuStat) cgroups.push({ path: slice.path, name: slice.id, cpuStat });
  }
  const throttled = detectContainerThrottle(cgroups);
  const available = cgroups.length > 0;
  return {
    available,
    features: {
      76: makeFeature(
        available ? (throttled.length ? 'warning' : 'ok') : 'unavailable',
        { throttled: throttled.slice(0, 8) },
        available
          ? `${throttled.length} slice(s) show heavy CPU throttling in cpu.stat`
          : 'cgroup cpu.stat unavailable',
        throttled.length ? ['Raise cpu.max quota or reduce CPU-bound workload in throttled slices'] : [],
      ),
    },
  };
}

export async function auditOomGroupPolicy() {
  const policies: Array<{ slice: string; enabled: boolean; policy: string }> = [];
  for (const slice of SLICE_CGROUP_PATHS) {
    const text = await readSys(path.join(slice.path, 'memory.oom.group'));
    if (text == null) continue;
    policies.push({ slice: slice.id, ...parseOomGroupPolicy(text) });
  }
  const enabled = policies.filter(p => p.enabled);
  const available = policies.length > 0;
  return {
    available,
    features: {
      77: makeFeature(
        available ? 'info' : 'unavailable',
        { policies, enabledCount: enabled.length },
        available
          ? `OOM group policy: ${enabled.length}/${policies.length} slice(s) enable memory.oom.group`
          : 'memory.oom.group unavailable on sampled slices',
        enabled.length === 0 ? ['Consider memory.oom.group=1 for container scopes to avoid partial kills'] : [],
      ),
    },
  };
}

export async function monitorMemoryHighBreaches() {
  const breaches: Array<{ slice: string; events: Record<string, number>; highBreaches: number; level: string }> = [];
  for (const slice of SLICE_CGROUP_PATHS) {
    const row = await readSliceRow(slice.path);
    if (row.memEvents.highBreaches > 0) {
      breaches.push({ slice: slice.id, ...row.memEvents });
    }
  }
  const systemPsi = buildSystemPsiSummary(
    parsePressureFile(await readSys('/proc/pressure/cpu')),
    parsePressureFile(await readSys('/proc/pressure/memory')),
    parsePressureFile(await readSys('/proc/pressure/io')),
  );
  const available = breaches.length > 0 || systemPsi.memory != null;
  const totalBreaches = breaches.reduce((sum, b) => sum + (b.highBreaches ?? 0), 0);
  let status: 'warning' | 'info' | 'ok' | 'unavailable' = 'unavailable';
  if (available) {
    if (totalBreaches > 5) status = 'warning';
    else if (totalBreaches > 0) status = 'info';
    else status = 'ok';
  }
  return {
    available,
    features: {
      78: makeFeature(
        status,
        { breaches, totalBreaches, bottleneck: systemPsi.bottleneck },
        available
          ? totalBreaches
            ? `${totalBreaches} memory.high/max event(s) across ${breaches.length} slice(s)`
            : 'No memory.high breaches on core systemd slices'
          : 'memory.events unavailable',
        totalBreaches > 5 ? ['Slices are hitting memory.high — raise limits or reduce resident set'] : [],
      ),
    },
  };
}
