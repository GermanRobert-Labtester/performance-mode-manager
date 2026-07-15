// Real-time sched, THP, NUMA, modules, I/O deep, network deep, sparklines.

export const SCHED_POLICIES = Object.freeze({
  SCHED_OTHER: 0,
  SCHED_FIFO: 1,
  SCHED_RR: 2,
  SCHED_BATCH: 3,
  SCHED_IDLE: 5,
  SCHED_DEADLINE: 6,
});

export const POLICY_NAMES = Object.freeze({
  0: 'SCHED_OTHER',
  1: 'SCHED_FIFO',
  2: 'SCHED_RR',
  3: 'SCHED_BATCH',
  5: 'SCHED_IDLE',
  6: 'SCHED_DEADLINE',
});

export const AUDIO_PROCESS_PATTERNS = Object.freeze([
  /pipewire/i, /jack/i, /pulseaudio/i, /ardour/i, /carla/i, /zrythm/i, /reaper/i, /bitwig/i,
]);

export const MODULE_BLACKLIST_CANDIDATES = Object.freeze([
  { module: 'nouveau', when: ({ hasNvidiaDriver }) => !hasNvidiaDriver, reason: 'Use amdgpu proprietary stack — nouveau conflicts with NVIDIA driver.' },
  { module: 'sp5100_tco', when: () => true, reason: 'AMD watchdog timer — safe to blacklist if hardware watchdog unused.' },
  { module: 'floppy', when: ({ hasFloppy }) => !hasFloppy, reason: 'Legacy floppy controller not present.' },
  { module: 'pcspkr', when: () => true, reason: 'PC speaker module — optional on desktop/laptop.' },
]);

export const THP_POLICIES = Object.freeze(['always', 'madvise', 'never']);

export function parseLsmod(text) {
  return String(text ?? '')
    .trim()
    .split('\n')
    .slice(1)
    .map(line => line.trim().split(/\s+/)[0])
    .filter(Boolean);
}

export function suggestModuleBlacklists(loadedModules = [], hardware = {}) {
  const loaded = new Set(loadedModules);
  return MODULE_BLACKLIST_CANDIDATES
    .filter(entry => loaded.has(entry.module) && entry.when(hardware))
    .map(entry => ({
      module: entry.module,
      reason: entry.reason,
      grubParam: `modprobe.blacklist=${entry.module}`,
      dropIn: `blacklist ${entry.module}`,
    }));
}

export function parseThpState({ enabled, defrag, khugepagedScan = null, khugepagedSleep = null } = {}) {
  const policy = String(enabled ?? '').match(/\[(always|madvise|never)\]/)?.[1]
    ?? String(enabled ?? '').trim();
  const defragPolicy = String(defrag ?? '').match(/\[(always|defer|defer\+madvise|madvise|never)\]/)?.[1]
    ?? String(defrag ?? '').trim();
  return { policy, defragPolicy, khugepagedScan, khugepagedSleep };
}

export function recommendThpPolicy(workload = 'desktop') {
  if (workload === 'realtime' || workload === 'audio') {
    return { policy: 'never', defrag: 'never', reason: 'Latency-sensitive audio/real-time — avoid khugepaged defrag spikes.' };
  }
  if (workload === 'database' || workload === 'vm') {
    return { policy: 'always', defrag: 'defer', reason: 'Memory-heavy workloads benefit from THP with deferred defrag.' };
  }
  return { policy: 'madvise', defrag: 'madvise', reason: 'General desktop default — apps opt-in via madvise.' };
}

export function parseNumactlHardware(text) {
  const nodes = [];
  let nodeCount = 0;
  for (const line of String(text ?? '').split('\n')) {
    const nodeMatch = /^node (\d+) cpus:/.exec(line.trim());
    if (nodeMatch) {
      nodeCount = Math.max(nodeCount, Number.parseInt(nodeMatch[1], 10) + 1);
      nodes.push({ node: Number.parseInt(nodeMatch[1], 10), line: line.trim() });
    }
    const sizeMatch = /^node (\d+) size:/.exec(line.trim());
    if (sizeMatch) {
      const node = Number.parseInt(sizeMatch[1], 10);
      const row = nodes.find(n => n.node === node);
      if (row) row.sizeLine = line.trim();
    }
  }
  return {
    nodeCount: nodeCount || (nodes.length ? nodes.length : 1),
    nodes,
    relevant: nodeCount > 1,
  };
}

export function parseRealtimeProcess(line, policyField = '') {
  const cols = String(line ?? '').trim().split(/\s+/);
  if (cols.length < 2) return null;
  const pid = Number.parseInt(cols[0], 10);
  const comm = cols.slice(1).join(' ').replace(/^\(|\)$/g, '');
  if (!Number.isFinite(pid)) return null;
  const policy = Number.parseInt(policyField, 10);
  return {
    pid,
    comm,
    policy: Number.isFinite(policy) ? policy : null,
    policyName: POLICY_NAMES[policy] ?? 'unknown',
    isAudio: AUDIO_PROCESS_PATTERNS.some(p => p.test(comm)),
  };
}

export function recommendRealtimePolicy(proc, workload = 'audio') {
  if (!proc?.isAudio && workload === 'audio') return null;
  if (workload === 'audio') {
    return {
      pid: proc.pid,
      comm: proc.comm,
      suggested: 'SCHED_FIFO',
      priority: 80,
      command: `chrt -f -p 80 ${proc.pid}`,
      note: 'Pin audio threads away from SCHED_OTHER; verify RT limits (ulimit -r).',
    };
  }
  if (workload === 'deadline') {
    return {
      pid: proc.pid,
      suggested: 'SCHED_DEADLINE',
      note: 'Use sched_setattr() with runtime/deadline/period for guaranteed WCET.',
    };
  }
  return null;
}

export function parseBlockQueueSysfs({ scheduler, nrRequests, poll, pollDelay } = {}) {
  return {
    scheduler: scheduler ?? null,
    nrRequests: nrRequests != null ? Number.parseInt(nrRequests, 10) : null,
    ioPoll: poll === '1' || poll === 1,
    ioPollDelayUs: pollDelay != null ? Number.parseInt(pollDelay, 10) : null,
  };
}

export function recommendIoScheduler(deviceClass, pattern = 'mixed') {
  if (deviceClass === 'nvme') {
    if (pattern === 'sequential') return { scheduler: 'mq-deadline', reason: 'Sequential NVMe — mq-deadline fairness for large transfers.' };
    return { scheduler: 'none', reason: 'Random/mixed desktop NVMe — none avoids scheduler overhead.' };
  }
  if (deviceClass === 'hdd') return { scheduler: 'bfq', reason: 'Rotational disk — bfq preserves interactive latency.' };
  return { scheduler: 'mq-deadline', reason: 'SATA SSD safe default.' };
}

export function parseTcpCongestionAvailable(text) {
  return String(text ?? '').trim().split(/\s+/).filter(Boolean);
}

export function rankTcpCongestionAlgorithms(results = []) {
  return [...results].sort((a, b) => {
    const scoreA = (a.throughputMbps ?? 0) * 0.6 - (a.rttMs ?? 0) * 0.4;
    const scoreB = (b.throughputMbps ?? 0) * 0.6 - (b.rttMs ?? 0) * 0.4;
    return scoreB - scoreA;
  });
}

export function parseRpsCpus(path, value) {
  const hex = String(value ?? '').trim();
  return { path, mask: hex, cores: hex ? hex.split(',').length : 0 };
}

export function recommendRpsAffinity({ cpuCount = 8, audioCores = [0, 1] } = {}) {
  const avoid = new Set(audioCores);
  const cores = [];
  for (let i = 0; i < cpuCount; i += 1) {
    if (!avoid.has(i)) cores.push(i);
  }
  return {
    suggestedCores: cores.slice(0, Math.max(2, Math.floor(cpuCount / 2))),
    note: `Avoid RPS on audio cores ${audioCores.join(',')} — distribute RX to other CPUs.`,
    exampleMask: 'fffc',
  };
}

export function parseKernelHzConfig(options = {}) {
  const hz = options.CONFIG_HZ_1000 === 'y' ? 1000
    : options.CONFIG_HZ_300 === 'y' ? 300
      : options.CONFIG_HZ_250 === 'y' ? 250
        : options.CONFIG_HZ_100 === 'y' ? 100 : null;
  const nohzFull = options.CONFIG_NO_HZ_FULL === 'y';
  return { hz, nohzFull, recommendation: hz === 1000 ? 'desktop' : 'server' };
}

export function renderSparkline(values = [], width = 24) {
  const chars = '▁▂▃▄▅▆▇█';
  const nums = values.filter(Number.isFinite);
  if (!nums.length) return ' '.repeat(width);
  const min = Math.min(...nums);
  const max = Math.max(...nums);
  const range = Math.max(max - min, 1e-9);
  const slice = nums.slice(-width);
  while (slice.length < width) slice.unshift(min);
  return slice.map(v => {
    const idx = Math.min(chars.length - 1, Math.floor(((v - min) / range) * (chars.length - 1)));
    return chars[idx];
  }).join('');
}

export function severityLevel(value, { warn = 70, crit = 90 } = {}) {
  if (!Number.isFinite(value)) return 'info';
  if (value >= crit) return 'critical';
  if (value >= warn) return 'warning';
  return 'healthy';
}

export const SEMANTIC_SEVERITY = Object.freeze({
  healthy: { label: 'OK', prefix: '[OK]', guiClass: 'severity-healthy' },
  warning: { label: 'WARN', prefix: '[WARN]', guiClass: 'severity-warning' },
  critical: { label: 'CRIT', prefix: '[CRIT]', guiClass: 'severity-critical' },
  info: { label: 'INFO', prefix: '[i]', guiClass: 'severity-info' },
  suggestion: { label: 'TIP', prefix: '[→]', guiClass: 'severity-suggestion' },
});