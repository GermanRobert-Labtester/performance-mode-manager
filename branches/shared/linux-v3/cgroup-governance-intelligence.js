// Cgroup governance intelligence — features 69–78 (cgroup v2, systemd slices, PSI).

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

export function parseCgroupControllers(text) {
  return String(text ?? '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

export function summarizeCgroupHierarchy({ controllers, subtreeControl, children = [] } = {}) {
  return {
    controllerCount: controllers.length,
    controllers,
    subtreeControl: subtreeControl ?? null,
    childCount: children.length,
    children: children.slice(0, 24),
    unified: true,
  };
}

export function parseSliceMemoryCap({ path: cgroupPath, memoryMaxText, memoryCurrentText, memoryHighText } = {}) {
  const memoryMax = parseCgroupMemoryMax(memoryMaxText);
  const memoryCurrent = Number.parseInt(String(memoryCurrentText ?? '').trim(), 10);
  const memoryHigh = Number.parseInt(String(memoryHighText ?? '').trim(), 10);
  const usagePct = memoryMax.bytes && Number.isFinite(memoryCurrent)
    ? Math.round((memoryCurrent / memoryMax.bytes) * 100)
    : null;
  return {
    path: cgroupPath,
    memoryMax,
    memoryCurrent: Number.isFinite(memoryCurrent) ? memoryCurrent : null,
    memoryHigh: Number.isFinite(memoryHigh) ? memoryHigh : null,
    usagePct,
    nearLimit: usagePct != null && usagePct >= 85,
  };
}

export function parseOomGroupPolicy(text) {
  const enabled = String(text ?? '').trim() === '1';
  return { enabled, policy: enabled ? 'kill-whole-group' : 'kill-single-process' };
}

export function parseMemoryEvents(text) {
  const events = {};
  for (const line of String(text ?? '').split('\n')) {
    const match = /^(\S+)\s+(\d+)/.exec(line.trim());
    if (match) events[match[1]] = Number.parseInt(match[2], 10);
  }
  const highBreaches = events.high ?? events.max ?? 0;
  return { events, highBreaches, level: highBreaches > 10 ? 'warning' : highBreaches > 0 ? 'info' : 'ok' };
}

export async function listCgroupChildren(basePath, { max = 16 } = {}) {
  try {
    const entries = await fs.readdir(basePath);
    return entries
      .filter(e => !e.startsWith('cgroup.') && e !== 'init.scope')
      .slice(0, max);
  } catch {
    return [];
  }
}

export async function readSliceRow(slicePath) {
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
  const rows = [];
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
  const rows = [];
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

export async function monitorPsiMemory() {
  const psi = parsePressureFile(await readSys('/proc/pressure/memory'));
  const summary = summarizeResourcePsi('memory', psi);
  const available = psi.some != null || psi.full != null;
  return {
    available,
    features: {
      73: makeFeature(
        available ? (summary.level === 'critical' ? 'error' : summary.level === 'warning' ? 'warning' : 'ok') : 'unavailable',
        summary,
        available
          ? `PSI memory: some avg10=${summary.some?.avg10?.toFixed?.(2) ?? 'n/a'}%, full avg10=${summary.full?.avg10?.toFixed?.(2) ?? 'n/a'}%`
          : '/proc/pressure/memory unavailable',
        summary.level !== 'ok' ? ['Review memory pressure; consider zram sizing or closing RSS-heavy apps'] : [],
      ),
    },
  };
}

export async function monitorPsiCpu() {
  const psi = parsePressureFile(await readSys('/proc/pressure/cpu'));
  const summary = summarizeResourcePsi('cpu', psi);
  const available = psi.some != null || psi.full != null;
  return {
    available,
    features: {
      74: makeFeature(
        available ? (summary.level === 'warning' ? 'warning' : 'ok') : 'unavailable',
        summary,
        available
          ? `PSI CPU: peak avg10=${summary.peakAvg10?.toFixed?.(2) ?? 'n/a'}%`
          : '/proc/pressure/cpu unavailable',
        summary.level === 'warning' ? ['CPU scheduling stalls — inspect RT tasks and cgroup cpu.max'] : [],
      ),
    },
  };
}

export async function monitorPsiIo() {
  const psi = parsePressureFile(await readSys('/proc/pressure/io'));
  const summary = summarizeResourcePsi('io', psi);
  const available = psi.some != null || psi.full != null;
  return {
    available,
    features: {
      75: makeFeature(
        available ? (summary.level === 'warning' ? 'warning' : 'ok') : 'unavailable',
        summary,
        available
          ? `PSI I/O: peak avg10=${summary.peakAvg10?.toFixed?.(2) ?? 'n/a'}%`
          : '/proc/pressure/io unavailable',
        summary.level === 'warning' ? ['I/O stalls detected — review ionice, block scheduler, and swap churn'] : [],
      ),
    },
  };
}

export async function detectCgroupCpuThrottle() {
  const cgroups = [];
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
  const policies = [];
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
  const breaches = [];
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
  return {
    available,
    features: {
      78: makeFeature(
        available ? (totalBreaches > 5 ? 'warning' : totalBreaches > 0 ? 'info' : 'ok') : 'unavailable',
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

export async function collectCgroupGovernanceIntelligence() {
  const parts = await Promise.all([
    mapCgroupV2Hierarchy(),
    auditCgroupControllers(),
    inventorySystemdSlices(),
    auditSliceMemoryCaps(),
    monitorPsiMemory(),
    monitorPsiCpu(),
    monitorPsiIo(),
    detectCgroupCpuThrottle(),
    auditOomGroupPolicy(),
    monitorMemoryHighBreaches(),
  ]);
  const features = {};
  let available = false;
  for (const part of parts) {
    if (part.available) available = true;
    Object.assign(features, part.features);
  }
  return { available, features };
}