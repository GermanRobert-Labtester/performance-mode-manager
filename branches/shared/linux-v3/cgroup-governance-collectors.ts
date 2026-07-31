// Cgroup governance intelligence — features 69–78 (cgroup v2, systemd slices, PSI).
// Async collectors extracted from cgroup-governance-intelligence.ts.
import fs from 'fs/promises';
import path from 'path';
import {
  cmd, readSys, makeFeature,
} from './helpers.js';
import {
  parsePressureFile,
  summarizeResourcePsi,
  buildSystemPsiSummary,
  SLICE_CGROUP_PATHS,
} from '../monitoring/psi-intelligence.js';
import {
  detectContainerThrottle,
} from '../monitoring/container-cgroup-intelligence.js';
import { parseCgroupMemoryMax } from '../monitoring/process-governance-intelligence.js';
import type { CollectorResult, FeatureMap } from './helpers.js';
import {
  parseCgroupControllers,
  summarizeCgroupHierarchy,
  parseSliceMemoryCap,
  parseOomGroupPolicy,
  parseMemoryEvents,
} from './cgroup-governance-pure.js';

export async function listCgroupChildren(basePath: string, { max = 16 }: { readonly max?: number } = {}): Promise<string[]> {
  try {
    const entries = await fs.readdir(basePath);
    return entries
      .filter(e => !e.startsWith('cgroup.') && e !== 'init.scope')
      .slice(0, max);
  } catch {
    return [];
  }
}
export async function readSliceRow(slicePath: string) {
  const name = path.basename(slicePath);
  const [memoryMax, memoryCurrent, memoryHigh, cpuStat, psiMem, oomGroup, memEvents] = await Promise.all([
    readSys(path.join(slicePath, 'memory.max')),
    readSys(path.join(slicePath, 'memory.current')),
    readSys(path.join(slicePath, 'memory.high')),
    readSys(path.join(slicePath, 'cpu.stat')),
    readSys(path.join(slicePath, 'memory.pressure')),
    readSys(path.join(slicePath, 'memory.oom.group')),
    readSys(path.join(slicePath, 'memory.events')),
  ]);
  const memCap = parseSliceMemoryCap({
    path: slicePath,
    memoryMaxText: memoryMax,
    memoryCurrentText: memoryCurrent,
    memoryHighText: memoryHigh,
  });
  const psi = parsePressureFile(psiMem ?? '');
  const peak = Math.max(psi?.some?.avg10 ?? 0, psi?.full?.avg10 ?? 0);
  return {
    name,
    path: slicePath,
    memCap,
    cpuStat,
    psi,
    peakAvg10: peak > 0 ? peak : null,
    oomGroup: parseOomGroupPolicy(oomGroup),
    memEvents: parseMemoryEvents(memEvents),
  };
}
export async function mapCgroupV2Hierarchy() {
  const root = '/sys/fs/cgroup';
  const controllers = parseCgroupControllers(await readSys(path.join(root, 'cgroup.controllers')));
  const subtreeControl = await readSys(path.join(root, 'cgroup.subtree_control'));
  const children = await listCgroupChildren(root, { max: 20 });
  const hierarchy = summarizeCgroupHierarchy({ controllers, subtreeControl, children });
  const available = controllers.length > 0 || children.length > 0;
  return {
    available,
    features: {
      69: makeFeature(
        available ? 'ok' : 'unavailable',
        hierarchy,
        available
          ? `cgroup v2 root: ${hierarchy.controllerCount} controllers, ${hierarchy.childCount} top-level children`
          : 'cgroup v2 hierarchy unavailable',
        [],
      ),
    },
  };
}
export async function auditCgroupControllers() {
  const controllers = parseCgroupControllers(await readSys('/sys/fs/cgroup/cgroup.controllers'));
  const subtree = parseCgroupControllers(await readSys('/sys/fs/cgroup/cgroup.subtree_control'));
  const expected = ['cpu', 'memory', 'io', 'pids'];
  const missing = expected.filter(c => controllers.includes(c) && !subtree.includes(c));
  const available = controllers.length > 0;
  return {
    available,
    features: {
      70: makeFeature(
        available ? (missing.length ? 'warning' : 'ok') : 'unavailable',
        { controllers, subtreeControl: subtree, missing },
        available
          ? `Controllers: ${controllers.join(', ')}; subtree: ${subtree.join(', ') || 'none'}`
          : 'cgroup controllers unavailable',
        missing.length ? [`Enable subtree controllers: ${missing.join(', ')} (guidance only)`] : [],
      ),
    },
  };
}
export async function inventorySystemdSlices() {
  const rows: Array<Awaited<ReturnType<typeof readSliceRow>> & { id: string; label: string }> = [];
  for (const slice of SLICE_CGROUP_PATHS) {
    const row = await readSliceRow(slice.path);
    rows.push({ id: slice.id, label: slice.label, ...row });
  }
  const units = await cmd('systemctl', ['list-units', 'user.slice', 'system.slice', 'machine.slice', '--no-pager', '--no-legend'], 10_000);
  const available = rows.some(r => r.memCap.memoryCurrent != null) || units != null;
  return {
    available,
    features: {
      71: makeFeature(
        available ? 'ok' : 'unavailable',
        { slices: rows, unitListing: (units ?? '').trim().split('\n').filter(Boolean).slice(0, 12) },
        available
          ? `systemd slices mapped: ${rows.map(r => r.id).join(', ')}`
          : 'systemd slice cgroup paths unavailable',
        [],
      ),
    },
  };
}
export async function auditSliceMemoryCaps() {
  const rows: Array<ReturnType<typeof parseSliceMemoryCap> & { id: string; nearLimit: boolean }> = [];
  for (const slice of SLICE_CGROUP_PATHS) {
    const row = await readSliceRow(slice.path);
    rows.push({ id: slice.id, ...row.memCap, nearLimit: row.memCap.nearLimit });
  }
  const capped = rows.filter(r => !r.memoryMax?.unlimited);
  const nearLimit = rows.filter(r => r.nearLimit);
  const available = rows.length > 0;
  return {
    available,
    features: {
      72: makeFeature(
        available ? (nearLimit.length ? 'warning' : 'ok') : 'unavailable',
        { slices: rows, cappedCount: capped.length, nearLimit },
        available
          ? `${capped.length} slice(s) with memory.max set; ${nearLimit.length} near limit`
          : 'Slice memory caps unavailable',
        nearLimit.length ? ['Raise memory.max/memory.high on saturated slices or reduce workload RSS'] : [],
      ),
    },
  };
}

export {
  monitorPsiMemory,
  monitorPsiCpu,
  monitorPsiIo,
  detectCgroupCpuThrottle,
  auditOomGroupPolicy,
  monitorMemoryHighBreaches,
} from './cgroup-governance-collectors-part2.js';
