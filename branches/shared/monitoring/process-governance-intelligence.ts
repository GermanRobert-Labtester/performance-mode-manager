// Pure process impact scoring and cgroup limit parsing.

export const HIDDEN_TAX_CPU_MAX = 5;
export const HIDDEN_TAX_SCORE_MIN = 25;

export interface ProcessImpactMetrics {
  cpu?: number;
  rssBytes?: number;
  readBytes?: number;
  writeBytes?: number;
  voluntaryCtxt?: number;
  nonvoluntaryCtxt?: number;
}

export interface FlatpakSandboxMetrics extends ProcessImpactMetrics {
  appId?: string | null;
  memoryBytes?: number;
  cpuPercent?: number;
  cpuUsageUsec?: number;
  pids?: readonly number[];
}

export function parseProcIo(text: unknown) {
  const result = { readBytes: 0, writeBytes: 0 };
  for (const line of String(text ?? '').split('\n')) {
    const read = /^read_bytes:\s+(\d+)/.exec(line);
    const write = /^write_bytes:\s+(\d+)/.exec(line);
    if (read) result.readBytes = Number.parseInt(read[1], 10);
    if (write) result.writeBytes = Number.parseInt(write[1], 10);
  }
  return result;
}

export function parseProcStatusSwitches(text: unknown) {
  let voluntary = 0;
  let nonvoluntary = 0;
  for (const line of String(text ?? '').split('\n')) {
    const v = /^voluntary_ctxt_switches:\s+(\d+)/.exec(line);
    const nv = /^nonvoluntary_ctxt_switches:\s+(\d+)/.exec(line);
    if (v) voluntary = Number.parseInt(v[1], 10);
    if (nv) nonvoluntary = Number.parseInt(nv[1], 10);
  }
  return { voluntary, nonvoluntary };
}

export function parseCgroupCpuMax(text: unknown) {
  const raw = String(text ?? '').trim();
  if (!raw || raw === 'max') return { unlimited: true, cores: null };
  const [quota, period] = raw.split(/\s+/);
  const q = Number.parseInt(quota, 10);
  const p = Number.parseInt(period, 10);
  if (!Number.isFinite(q) || !Number.isFinite(p) || q < 0 || p <= 0) {
    return { unlimited: true, cores: null };
  }
  return { unlimited: false, cores: q / p };
}

export function parseCgroupMemoryMax(text: unknown) {
  const raw = String(text ?? '').trim();
  if (!raw || raw === 'max') return { unlimited: true, bytes: null };
  const multiplier = raw.endsWith('K') ? 1024
    : raw.endsWith('M') ? 1024 * 1024
      : raw.endsWith('G') ? 1024 * 1024 * 1024
        : 1;
  const numericText = multiplier === 1 ? raw : raw.slice(0, -1);
  if (!/^\d+$/.test(numericText)) return { unlimited: true, bytes: null };
  const value = Number.parseInt(numericText, 10) * multiplier;
  return Number.isSafeInteger(value)
    ? { unlimited: false, bytes: value }
    : { unlimited: true, bytes: null };
}

export function computeImpactScore({
  cpu = 0,
  rssBytes = 0,
  readBytes = 0,
  writeBytes = 0,
  voluntaryCtxt = 0,
  nonvoluntaryCtxt = 0,
}: ProcessImpactMetrics = {}) {
  const ioBytes = (readBytes ?? 0) + (writeBytes ?? 0);
  const rssGb = (rssBytes ?? 0) / (1024 ** 3);
  const ctxtTax = Math.log10((nonvoluntaryCtxt ?? 0) + 10) * 8;
  const ioTax = Math.log10(ioBytes + 1) * 3;
  const memTax = rssGb * 12;
  const cpuPart = Math.max(0, cpu ?? 0);
  const score = cpuPart + memTax + ioTax + ctxtTax + Math.log10((voluntaryCtxt ?? 0) + 10);
  return Number.isFinite(score) ? score : 0;
}

export function rankProcessesByImpact<T extends ProcessImpactMetrics & { pid: number }>(
  rows: readonly (T | null | undefined)[] = [],
) {
  return (rows ?? [])
    .filter((row): row is T => Boolean(row && Number.isFinite(row.pid)))
    .map(row => ({
      ...row,
      impactScore: computeImpactScore(row),
      hiddenTax: (row.cpu ?? 0) <= HIDDEN_TAX_CPU_MAX
        && computeImpactScore(row) >= HIDDEN_TAX_SCORE_MIN,
    }))
    .sort((a, b) => b.impactScore - a.impactScore);
}

export function parseFlatpakListLine(line: unknown) {
  const cols = String(line ?? '').trim().split('\t');
  if (cols.length < 2) return null;
  return {
    appId: cols[0]?.trim() || null,
    installation: cols[1]?.trim() || null,
    active: cols[2]?.trim() === 'active' || cols[2]?.trim() === 'true',
  };
}

export function aggregateFlatpakSandboxMetrics(entries: readonly FlatpakSandboxMetrics[] = []) {
  return (entries ?? [])
    .filter(entry => entry?.appId)
    .map(entry => ({
      appId: entry.appId,
      memoryBytes: entry.memoryBytes ?? 0,
      cpuUsageUsec: entry.cpuUsageUsec ?? 0,
      pids: entry.pids ?? [],
      impactScore: computeImpactScore({
        cpu: entry.cpuPercent ?? 0,
        rssBytes: entry.memoryBytes ?? 0,
        readBytes: entry.readBytes ?? 0,
        writeBytes: entry.writeBytes ?? 0,
      }),
    }))
    .sort((a, b) => b.impactScore - a.impactScore);
}
