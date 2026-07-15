// PSI parsing, classification, cgroup/slice analysis, baselines, triggers.
import { parseMemoryPsi } from './memory-intelligence.js';

export const PSI_RESOURCES = Object.freeze(['cpu', 'memory', 'io']);
export const PSI_METRICS = Object.freeze(['some', 'full']);
export const PSI_STALL_WARN = 1;
export const PSI_STALL_CRITICAL = 5;

export const SLICE_CGROUP_PATHS = Object.freeze([
  { id: 'system', label: 'System services', path: '/sys/fs/cgroup/system.slice' },
  { id: 'user', label: 'User session', path: '/sys/fs/cgroup/user.slice' },
  { id: 'machine', label: 'VMs / containers', path: '/sys/fs/cgroup/machine.slice' },
]);

export const DEFAULT_PSI_TRIGGERS = Object.freeze([
  {
    id: 'mem-some-warn',
    resource: 'memory',
    metric: 'some',
    thresholdPct: 5,
    windowLabel: 'avg10',
    action: 'notify',
    cooldownSec: 60,
    enabled: true,
  },
  {
    id: 'mem-full-crit',
    resource: 'memory',
    metric: 'full',
    thresholdPct: 10,
    windowLabel: 'avg10',
    action: 'snapshot',
    cooldownSec: 120,
    enabled: true,
  },
  {
    id: 'io-some-warn',
    resource: 'io',
    metric: 'some',
    thresholdPct: 5,
    windowLabel: 'avg10',
    action: 'notify',
    cooldownSec: 90,
    enabled: true,
  },
]);

export const PSI_REMEDIATION_ACTIONS = Object.freeze({
  notify: { label: 'Desktop notification', requiresAuth: false },
  snapshot: { label: 'Capture process snapshot', requiresAuth: false },
  renice_background: { label: 'Renice background tasks +5', requiresAuth: false },
  ionice_idle: { label: 'Set idle I/O class on background tasks', requiresAuth: false },
  drop_caches: { label: 'Drop clean page caches', requiresAuth: true },
  zram_compact: { label: 'Trigger zram compaction hint', requiresAuth: true },
  oomd_kill: { label: 'Terminate lowest-priority memory hog', requiresAuth: false },
});

export const parsePressureFile = parseMemoryPsi;

export function classifyPsiStall(avg10) {
  if (!Number.isFinite(avg10) || avg10 <= 0) return 'ok';
  if (avg10 >= PSI_STALL_CRITICAL) return 'critical';
  if (avg10 >= PSI_STALL_WARN) return 'warning';
  return 'ok';
}

export function summarizeResourcePsi(resource, psi) {
  const some10 = psi?.some?.avg10;
  const full10 = psi?.full?.avg10;
  const peak = Math.max(
    Number.isFinite(some10) ? some10 : 0,
    Number.isFinite(full10) ? full10 : 0,
  );
  return {
    resource,
    some: psi?.some ?? null,
    full: psi?.full ?? null,
    peakAvg10: Number.isFinite(peak) ? peak : null,
    level: classifyPsiStall(peak),
  };
}

export function buildSystemPsiSummary(cpu, memory, io) {
  return {
    cpu: summarizeResourcePsi('cpu', cpu),
    memory: summarizeResourcePsi('memory', memory),
    io: summarizeResourcePsi('io', io),
    bottleneck: pickBottleneck(cpu, memory, io),
  };
}

function pickBottleneck(cpu, memory, io) {
  const rows = [
    { resource: 'cpu', peak: Math.max(cpu?.some?.avg10 ?? 0, cpu?.full?.avg10 ?? 0) },
    { resource: 'memory', peak: Math.max(memory?.some?.avg10 ?? 0, memory?.full?.avg10 ?? 0) },
    { resource: 'io', peak: Math.max(io?.some?.avg10 ?? 0, io?.full?.avg10 ?? 0) },
  ].filter(r => Number.isFinite(r.peak));
  if (!rows.length) return null;
  rows.sort((a, b) => b.peak - a.peak);
  return rows[0].peak > 0 ? rows[0].resource : null;
}

export function buildSparklineSeries(history = [], resource, metric = 'some', field = 'avg10', maxPoints = 60) {
  return history
    .slice(-maxPoints)
    .map(row => row?.[resource]?.[metric]?.[field])
    .filter(v => Number.isFinite(v));
}

export function buildTriggerKernelString(metric, stallMs, windowMs) {
  const m = PSI_METRICS.includes(metric) ? metric : 'some';
  const stall = Number.parseInt(stallMs, 10);
  const window = Number.parseInt(windowMs, 10);
  if (!Number.isFinite(stall) || !Number.isFinite(window) || stall <= 0 || window <= 0) return null;
  return `${m} ${stall} ${window}`;
}

export function thresholdPctToKernelTrigger(metric, thresholdPct, windowMs = 1_000_000) {
  const pct = Number(thresholdPct);
  if (!Number.isFinite(pct) || pct <= 0) return null;
  const stallMs = Math.max(1, Math.round((pct / 100) * (windowMs / 1000)));
  return buildTriggerKernelString(metric, stallMs, windowMs);
}

export function evaluateTrigger(trigger, systemPsi) {
  if (!trigger?.enabled) return false;
  const res = systemPsi?.[trigger.resource];
  if (!res) return false;
  const metric = res[trigger.metric];
  const value = metric?.[trigger.windowLabel ?? 'avg10'];
  return Number.isFinite(value) && value >= Number(trigger.thresholdPct);
}

export function parseCgroupPressure(text, cgroupPath, name) {
  const psi = parsePressureFile(text);
  const peak = Math.max(
    Number.isFinite(psi?.some?.avg10) ? psi.some.avg10 : 0,
    Number.isFinite(psi?.full?.avg10) ? psi.full.avg10 : 0,
  );
  return {
    path: cgroupPath,
    name,
    psi,
    peakAvg10: peak > 0 ? peak : null,
    level: classifyPsiStall(peak),
  };
}

export function isFlatpakCgroupPath(path) {
  return /app-flatpak-[^/]+\.scope/.test(String(path ?? ''));
}

export function flatpakAppIdFromPath(path) {
  const match = /app-flatpak-([^/]+)\.scope/.exec(String(path ?? ''));
  return match ? match[1].replace(/_/g, '.') : null;
}

export function rankCgroupsByPressure(cgroups = [], limit = 20) {
  return [...cgroups]
    .filter(c => Number.isFinite(c.peakAvg10))
    .sort((a, b) => b.peakAvg10 - a.peakAvg10)
    .slice(0, limit)
    .map(c => ({ ...c, level: classifyPsiStall(c.peakAvg10) }));
}

export function buildSliceSummary(sliceRows = []) {
  return sliceRows.map(row => ({
    ...row,
    level: classifyPsiStall(row.peakAvg10),
  }));
}

const KERNEL_EVENT_PATTERNS = Object.freeze([
  { pattern: /Out of memory/i, kind: 'oom' },
  { pattern: /oom-kill/i, kind: 'oom' },
  { pattern: /hung_task/i, kind: 'hung_task' },
  { pattern: /blocked for more than/i, kind: 'hung_task' },
  { pattern: /i2c_designware/i, kind: 'driver' },
  { pattern: /allocation failure/i, kind: 'alloc_fail' },
  { pattern: /page allocation failure/i, kind: 'alloc_fail' },
  { pattern: /swap/i, kind: 'swap' },
  { pattern: /I\/O error/i, kind: 'io_error' },
]);

export function correlateKernelEvents({ spikeAt, journalLines = [], windowSec = 60 }) {
  const start = spikeAt - windowSec * 1000;
  const events = [];
  for (const line of journalLines) {
    const ts = line.timestamp ?? null;
    if (ts != null && (ts < start || ts > spikeAt + 5000)) continue;
    const text = line.message ?? line.raw ?? String(line);
    for (const rule of KERNEL_EVENT_PATTERNS) {
      if (rule.pattern.test(text)) {
        events.push({ kind: rule.kind, message: text.slice(0, 200), timestamp: ts });
        break;
      }
    }
  }
  return events;
}

export function computePsiBaseline(samples = []) {
  const metrics = [];
  for (const resource of PSI_RESOURCES) {
    for (const metric of PSI_METRICS) {
      const values = samples
        .map(s => s?.system?.[resource]?.[metric]?.avg10)
        .filter(Number.isFinite)
        .sort((a, b) => a - b);
      if (!values.length) continue;
      const mean = values.reduce((a, b) => a + b, 0) / values.length;
      const p95 = values[Math.floor(values.length * 0.95)] ?? values[values.length - 1];
      const p99 = values[Math.floor(values.length * 0.99)] ?? values[values.length - 1];
      metrics.push({ resource, metric, mean, p95, p99, count: values.length });
    }
  }
  return { metrics, sampleCount: samples.length, computedAt: Date.now() };
}

export function detectPsiAnomalies(systemPsi, baseline) {
  const anomalies = [];
  for (const row of baseline?.metrics ?? []) {
    const current = systemPsi?.[row.resource]?.[row.metric]?.avg10;
    if (!Number.isFinite(current) || !Number.isFinite(row.p99)) continue;
    if (current > row.p99 * 1.5 && current >= PSI_STALL_WARN) {
      anomalies.push({
        resource: row.resource,
        metric: row.metric,
        current,
        baselineP99: row.p99,
        severity: current >= PSI_STALL_CRITICAL ? 'critical' : 'warning',
      });
    }
  }
  return anomalies;
}

export function recommendTriggerThresholds(baseline) {
  const recs = [];
  for (const row of baseline?.metrics ?? []) {
    if (!Number.isFinite(row.p99)) continue;
    const threshold = Math.max(PSI_STALL_WARN, Math.round(row.p99 * 2.5 * 10) / 10);
    recs.push({
      resource: row.resource,
      metric: row.metric,
      recommendedPct: threshold,
      baselineP99: row.p99,
      reason: `2.5× your 99th percentile (${row.p99.toFixed(2)}%) — catches real spikes, not normal noise.`,
    });
  }
  return recs;
}

export function buildPsiMotdLine(systemPsi) {
  const parts = PSI_RESOURCES.map(res => {
    const row = systemPsi?.[res];
    const peak = Math.max(row?.some?.avg10 ?? 0, row?.full?.avg10 ?? 0);
    const label = res === 'memory' ? 'Mem' : res === 'io' ? 'IO' : 'CPU';
    const level = classifyPsiStall(peak);
    const suffix = level === 'critical' ? ' [CRIT]' : level === 'warning' ? ' [WARN]' : '';
    return `${label} ${Number.isFinite(peak) ? peak.toFixed(1) : '—'}%${suffix}`;
  });
  const anyWarn = parts.some(p => p.includes('['));
  const headline = anyWarn ? 'memory contention detected' : 'all nominal';
  return `Pressure: ${parts.join(' / ')} — ${headline}`;
}

export function buildPsiReportSection({ system, history = [], baseline = null, anomalies = [] }) {
  const lines = ['## Pressure Stall Information (PSI)'];
  if (system) {
    for (const res of PSI_RESOURCES) {
      const row = system[res];
      if (!row) continue;
      lines.push(`- ${res}: some avg10=${row.some?.avg10?.toFixed?.(2) ?? '—'}%, full avg10=${row.full?.avg10?.toFixed?.(2) ?? '—'}%`);
    }
    if (system.bottleneck) lines.push(`- Bottleneck resource: ${system.bottleneck}`);
  }
  if (history.length) {
    const peaks = {};
    for (const res of PSI_RESOURCES) {
      const vals = history.map(h => h?.system?.[res]?.some?.avg10).filter(Number.isFinite);
      if (vals.length) peaks[res] = Math.max(...vals);
    }
    lines.push('- 24h peak (sampled): ' + PSI_RESOURCES.map(r => `${r} ${peaks[r]?.toFixed?.(1) ?? '—'}%`).join(', '));
  }
  if (anomalies.length) {
    lines.push('- Anomalies:');
    for (const a of anomalies.slice(0, 5)) {
      lines.push(`  - ${a.resource} ${a.metric} ${a.current.toFixed(1)}% (baseline p99 ${a.baselineP99.toFixed(1)}%)`);
    }
  } else if (baseline?.sampleCount >= 20) {
    lines.push('- No PSI anomalies vs 7-day baseline.');
  }
  return lines.join('\n');
}

export function pickOomdKillCandidate(processes = [], priorityRules = []) {
  const scored = [];
  for (const proc of processes) {
    if (!proc?.pid || !proc?.name) continue;
    const protectedPat = /kwin|pipewire|plasmashell|systemd|sshd|gdm|sddm|login|dbus|wayland|electron|performance-mode/i;
    if (protectedPat.test(proc.name)) continue;
    let score = (proc.memoryMb ?? proc.rssMb ?? 0) * 10 + (proc.cpu ?? 0);
    const rule = priorityRules.find(r => r.match?.test?.(proc.name));
    if (rule?.nice >= 10) score += 500;
    if (/docker|flatpak|index|tracker|baloo|updatedb/i.test(proc.name)) score += 200;
    scored.push({ ...proc, score });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored[0] ?? null;
}