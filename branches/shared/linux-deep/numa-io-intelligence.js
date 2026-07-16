// NUMA / I/O intelligence — features 72–96, 97–107.

import fs from 'fs/promises';
import path from 'path';
import {
  cmd, readSys, readProcPid, listProcPids, makeFeature, samplePids, parseKeyValueColon,
} from './helpers.js';

export function parseNumactlHardware(text) {
  const nodes = [];
  let current = null;
  for (const line of String(text ?? '').split('\n')) {
    const node = /node (\d+) cpus:/.exec(line);
    if (node) {
      if (current) nodes.push(current);
      current = { node: Number.parseInt(node[1], 10), cpus: [], memoryMb: null };
      const cpus = line.split('cpus:')[1]?.trim().split(/\s+/).map(Number.parseInt).filter(Number.isFinite);
      if (cpus) current.cpus = cpus;
    }
    const mem = /node (\d+) size:\s*(\d+)\s*MB/.exec(line);
    if (mem && current) current.memoryMb = Number.parseInt(mem[2], 10);
  }
  if (current) nodes.push(current);
  return nodes;
}

export function parseNumastat(text) {
  const rows = [];
  for (const line of String(text ?? '').split('\n')) {
    const m = /^node(\d+)\s+(\d+)\s+(\d+)/.exec(line.trim());
    if (m) rows.push({ node: Number.parseInt(m[1], 10), numaHit: Number.parseInt(m[2], 10), numaMiss: Number.parseInt(m[3], 10) });
  }
  return rows;
}

export function scoreNumaImbalance(rows = []) {
  if (!rows.length) return { score: null, level: 'unknown' };
  const missRates = rows.map(r => {
    const total = r.numaHit + r.numaMiss;
    return total > 0 ? r.numaMiss / total : 0;
  });
  const avgMiss = missRates.reduce((a, b) => a + b, 0) / missRates.length;
  return { score: Math.round((1 - avgMiss) * 100), avgMiss, level: avgMiss > 0.15 ? 'warning' : 'ok' };
}

export function parseL3Domains(text) {
  const domains = [];
  for (const line of String(text ?? '').split('\n')) {
    const m = /L3 index (\d+).*CPUs?:\s*([0-9,\s-]+)/i.exec(line);
    if (m) domains.push({ index: Number.parseInt(m[1], 10), cpus: m[2].trim() });
  }
  return domains;
}

export function parseBlockSchedulers(sysfsEntries = []) {
  return sysfsEntries.map(({ name, scheduler, readahead }) => ({
    device: name,
    scheduler,
    readaheadKb: readahead,
  }));
}

export function scanIoUringUsage(rows = []) {
  return rows.filter(r => r.uringFdCount > 0);
}

export async function readBlockSchedulerInfo() {
  const devices = [];
  try {
    const names = await fs.readdir('/sys/block');
    for (const name of names.slice(0, 24)) {
      const scheduler = await readSys(path.join('/sys/block', name, 'queue', 'scheduler'));
      const readahead = await readSys(path.join('/sys/block', name, 'queue', 'read_ahead_kb'));
      const active = /\[(\w+)\]/.exec(scheduler ?? '')?.[1] ?? null;
      devices.push({ name, scheduler: active, readahead: Number.parseInt(readahead ?? '', 10) });
    }
  } catch { /* sysfs optional */ }
  return devices;
}

export async function numaTopology() {
  const hw = parseNumactlHardware(await cmd('numactl', ['--hardware']) ?? '');
  const meminfo = await readSys('/proc/meminfo');
  const huge = /HugePages_Total:\s*(\d+)/.exec(meminfo ?? '')?.[1] ?? null;
  const available = hw.length > 0 || meminfo != null;
  return {
    available,
    features: {
      72: makeFeature('ok', { nodes: hw }, `${hw.length || 1} NUMA nodes mapped`, []),
      80: makeFeature(
        huge != null ? 'ok' : 'unavailable',
        { hugePagesTotal: huge },
        `HugePages_Total=${huge ?? 'n/a'}`,
        [],
      ),
      84: makeFeature(
        hw.length > 1 ? 'info' : 'ok',
        { irqHint: 'Correlate /proc/interrupts with NUMA nodes' },
        'IRQ vs NUMA affinity check recommended on multi-socket hosts',
        [],
      ),
      96: makeFeature(
        'info',
        { tiering: 'Check ndctl/numa_emulation for DRAM/NVM tiering' },
        'Memory tiering requires platform-specific tooling',
        [],
      ),
    },
  };
}

export async function numaImbalance() {
  const stat = parseNumastat(await cmd('numastat', []) ?? '');
  const score = scoreNumaImbalance(stat);
  const vmstat = await readSys('/proc/vmstat');
  const thp = /thp_fault_alloc\s+(\d+)/.exec(vmstat ?? '');
  const available = stat.length > 0 || vmstat != null;
  return {
    available,
    features: {
      73: makeFeature(
        score.level === 'warning' ? 'warning' : 'ok',
        { stat, ...score },
        score.score != null ? `NUMA locality score ${score.score}%` : 'numastat unavailable',
        score.level === 'warning' ? ['Pin memory/CPUs with numactl for hot workloads'] : [],
      ),
      79: makeFeature(
        thp ? 'info' : 'unavailable',
        { thpFaultAlloc: thp?.[1] ?? null },
        'THP fault alloc counter from vmstat',
        [],
      ),
      83: makeFeature(
        vmstat != null ? 'info' : 'unavailable',
        { dirty: /nr_dirty\s+(\d+)/.exec(vmstat ?? '')?.[1] ?? null },
        'Dirty page pressure excerpt from vmstat',
        [],
      ),
      85: makeFeature(
        stat.length > 1 ? 'info' : 'unavailable',
        { nodes: stat.length },
        'Swap/NUMA locality — review numastat -p for per-process',
        [],
      ),
    },
  };
}

export async function autoNumaState() {
  const policy = await readSys('/proc/sys/kernel/numa_balancing');
  const zswap = await readSys('/sys/module/zswap/parameters/enabled');
  const available = policy != null;
  return {
    available,
    features: {
      74: makeFeature(
        'ok',
        { numa_balancing: policy },
        policy === '1' ? 'Auto-NUMA balancing enabled' : 'Auto-NUMA balancing disabled',
        policy === '0' ? ['Enable numa_balancing for mixed workloads unless manually pinned'] : [],
      ),
      95: makeFeature(
        zswap != null ? 'ok' : 'unavailable',
        { zswapEnabled: zswap },
        `zswap enabled=${zswap ?? 'n/a'}`,
        [],
      ),
    },
  };
}

export async function l3CacheDomains() {
  const lscpu = await cmd('lscpu', ['--parse=cache']);
  const domains = parseL3Domains(lscpu ?? '');
  const fallback = await cmd('lscpu', []);
  const available = lscpu != null || fallback != null;
  return {
    available,
    features: {
      75: makeFeature(
        'ok',
        { domains, lscpuExcerpt: (fallback ?? '').split('\n').slice(0, 20) },
        `${domains.length || 'n/a'} L3 cache domains parsed`,
        [],
      ),
    },
  };
}

export async function blockSchedulerCompare() {
  const devices = await readBlockSchedulerInfo();
  const parsed = parseBlockSchedulers(devices);
  const md = await readSys('/proc/mdstat');
  const losetup = await cmd('losetup', ['-a']);
  const btrfsUsage = (await cmd('btrfs', ['filesystem', 'usage', '/']))?.trim().slice(0, 400) ?? null;
  const available = devices.length > 0;
  const mqDeadline = parsed.filter(d => d.scheduler === 'mq-deadline').length;
  return {
    available,
    features: {
      76: makeFeature('ok', { devices: parsed }, `${parsed.length} block devices compared`, []),
      81: makeFeature('info', { nvmeHint: 'Check /sys/block/nvme*/queue/nr_requests' }, 'NVMe queue depth map', []),
      82: makeFeature('info', { readahead: parsed.map(d => ({ d: d.device, kb: d.readaheadKb })) }, 'Readahead telemetry', []),
      86: makeFeature(
        'info',
        { mqDeadline, bfq: parsed.filter(d => d.scheduler === 'bfq').length },
        `Schedulers: mq-deadline=${mqDeadline}, bfq=${parsed.filter(d => d.scheduler === 'bfq').length}`,
        [],
      ),
      90: makeFeature('info', { fstrimTimer: 'systemctl list-timers fstrim*' }, 'Use systemd fstrim.timer for SSD maintenance', []),
      91: makeFeature('info', { btrfs: btrfsUsage }, 'Btrfs usage snapshot', []),
      92: makeFeature('info', {}, 'XFS fragmentation — run xfs_spaceman on demand', []),
      93: makeFeature(
        losetup != null ? 'ok' : 'unavailable',
        { loops: (losetup ?? '').split('\n').filter(Boolean).length },
        'Loop device inventory',
        [],
      ),
      94: makeFeature(
        md != null ? 'ok' : 'unavailable',
        { mdstat: md?.trim().slice(0, 400) },
        'MD RAID sync state from /proc/mdstat',
        [],
      ),
    },
  };
}

export async function ioUringScanner() {
  const pids = samplePids(await listProcPids({ max: 512 }), 0.05, 10, 40);
  const rows = [];
  for (const pid of pids) {
    const fdDir = path.join('/proc', String(pid), 'fd');
    let uringFdCount = 0;
    let io = null;
    try {
      const fds = await fs.readdir(fdDir);
      uringFdCount = fds.length; // proxy: high fd count may include uring
      const ioText = await readProcPid(pid, 'io');
      if (ioText) {
        const kv = parseKeyValueColon(ioText);
        io = { readBytes: kv.read_bytes, writeBytes: kv.write_bytes };
      }
    } catch { /* skip */ }
    if (uringFdCount > 50 || (io && Number.parseInt(io.readBytes ?? '0', 10) > 1e9)) {
      const comm = await readProcPid(pid, 'comm');
      rows.push({ pid, comm: comm?.trim(), uringFdCount, io });
    }
  }
  const hot = scanIoUringUsage(rows);
  const available = true;
  return {
    available,
    features: {
      77: makeFeature(
        hot.length ? 'info' : 'ok',
        { candidates: hot.slice(0, 12) },
        `${hot.length} processes with high I/O or fd churn (io_uring proxy scan)`,
        [],
      ),
      87: makeFeature(
        'info',
        { directIoHint: 'Compare read_bytes vs mmap usage per PID' },
        'Direct-IO vs buffered ratio needs per-file tracing',
        [],
      ),
      88: makeFeature(
        hot.length > 5 ? 'warning' : 'ok',
        { epollCandidates: hot.length },
        'Epoll busy-loop proxy via I/O-heavy processes',
        [],
      ),
    },
  };
}

export async function inotifyBudget() {
  const maxWatches = await readSys('/proc/sys/fs/inotify/max_user_watches');
  const maxInstances = await readSys('/proc/sys/fs/inotify/max_user_instances');
  const aioMax = await readSys('/proc/sys/fs/aio-max-nr');
  const available = maxWatches != null;
  const low = Number.parseInt(maxWatches ?? '0', 10) < 65536;
  return {
    available,
    features: {
      78: makeFeature(
        low ? 'warning' : 'ok',
        { max_user_watches: maxWatches, max_user_instances: maxInstances },
        `inotify max_user_watches=${maxWatches}`,
        low ? ['Raise fs.inotify.max_user_watches for IDEs/file sync tools'] : [],
      ),
      89: makeFeature(
        aioMax != null ? 'ok' : 'unavailable',
        { aio_max_nr: aioMax },
        `aio-max-nr=${aioMax}`,
        [],
      ),
    },
  };
}

export async function cgroupMemoryExtension() {
  const cgroup2 = await readSys('/sys/fs/cgroup/cgroup.controllers');
  const psiMem = await readSys('/proc/pressure/memory');
  const psiCpu = await readSys('/proc/pressure/cpu');
  const psiIo = await readSys('/proc/pressure/io');
  const swappiness = await readSys('/proc/sys/vm/swappiness');
  const vfsPressure = await readSys('/proc/sys/vm/vfs_cache_pressure');
  const slab = await readSys('/proc/slabinfo');
  const dentry = /dentry/.test(slab ?? '') ? 'present' : 'unknown';
  const mounts = await cmd('findmnt', ['-no', 'TARGET,OPTIONS', '-t', 'ext4,xfs,btrfs']);
  const risky = (mounts ?? '').split('\n').filter(l => /user_xattr|noatime|discard/.test(l)).slice(0, 10);
  const available = cgroup2 != null || psiMem != null;
  return {
    available,
    features: {
      97: makeFeature('ok', { controllers: cgroup2 }, `cgroup v2 controllers: ${cgroup2 ?? 'n/a'}`, []),
      98: makeFeature('ok', { psiMemory: psiMem }, 'PSI memory stall line captured', []),
      99: makeFeature('ok', { psiCpu, psiIo }, 'PSI CPU/IO aggregate captured', []),
      100: makeFeature(
        psiMem && /some/.test(psiMem) ? 'warning' : 'ok',
        { psiMemory: psiMem },
        'Memory pressure level from PSI',
        [],
      ),
      101: makeFeature('ok', { swappiness }, `vm.swappiness=${swappiness}`, []),
      102: makeFeature('ok', { vfs_cache_pressure: vfsPressure }, `vfs_cache_pressure=${vfsPressure}`, []),
      103: makeFeature('ok', { dentrySlab: dentry }, 'Dentry slab presence in /proc/slabinfo', []),
      104: makeFeature(
        risky.length ? 'warning' : 'ok',
        { mounts: risky },
        `${risky.length} mounts with notable options`,
        [],
      ),
      105: makeFeature('info', { hint: 'Inspect user.slice memory limits via systemd-cgtop' }, 'User slice memory cap audit', []),
      106: makeFeature('info', { hint: 'Check cgroup memory.oom.group' }, 'OOM group policy audit', []),
      107: makeFeature('info', { hint: 'Watch cgroup.events memory.events' }, 'memory.high breach timeline', []),
    },
  };
}

export async function collectNumaIoIntelligence() {
  const parts = await Promise.all([
    numaTopology(), numaImbalance(), autoNumaState(), l3CacheDomains(),
    blockSchedulerCompare(), ioUringScanner(), inotifyBudget(), cgroupMemoryExtension(),
  ]);
  const features = {};
  let available = false;
  for (const p of parts) {
    if (p.available) available = true;
    Object.assign(features, p.features);
  }
  return { available, features };
}