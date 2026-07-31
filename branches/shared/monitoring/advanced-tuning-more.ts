// I/O, TCP, RPS, and sparkline helpers.

type UnknownRecord = Record<string, unknown>;
function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function finiteNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string' || value.trim() === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}
function integerValue(value: unknown): number | null {
  if (typeof value === 'number') return Number.isSafeInteger(value) ? value : null;
  if (typeof value !== 'string' || !/^-?\d+$/.test(value.trim())) return null;
  const number = Number.parseInt(value, 10);
  return Number.isSafeInteger(number) ? number : null;
}
export function parseBlockQueueSysfs({
  scheduler,
  nrRequests,
  poll,
  pollDelay,
}: { scheduler?: string | null; nrRequests?: unknown; poll?: unknown; pollDelay?: unknown } = {}) {
  return {
    scheduler: scheduler ?? null,
    nrRequests: nrRequests != null ? Number.parseInt(String(nrRequests), 10) : null,
    ioPoll: poll === '1' || poll === 1,
    ioPollDelayUs: pollDelay != null ? Number.parseInt(String(pollDelay), 10) : null,
  };
}

export function recommendIoScheduler(deviceClass: string, pattern: string = 'mixed') {
  if (deviceClass === 'nvme') {
    if (pattern === 'sequential') return { scheduler: 'mq-deadline', reason: 'Sequential NVMe — mq-deadline fairness for large transfers.' };
    return { scheduler: 'none', reason: 'Random/mixed desktop NVMe — none avoids scheduler overhead.' };
  }
  if (deviceClass === 'hdd') return { scheduler: 'bfq', reason: 'Rotational disk — bfq preserves interactive latency.' };
  return { scheduler: 'mq-deadline', reason: 'SATA SSD safe default.' };
}

export function parseTcpCongestionAvailable(text: unknown): string[] {
  return String(text ?? '').trim().split(/\s+/).filter(Boolean);
}

export interface TcpCongestionResult {
  algorithm: string;
  throughputMbps?: number | null;
  rttMs?: number | null;
  note?: string;
}

export function rankTcpCongestionAlgorithms(results: readonly TcpCongestionResult[] = []) {
  return [...results].sort((a, b) => {
    const scoreA = (a.throughputMbps ?? 0) * 0.6 - (a.rttMs ?? 0) * 0.4;
    const scoreB = (b.throughputMbps ?? 0) * 0.6 - (b.rttMs ?? 0) * 0.4;
    return scoreB - scoreA;
  });
}

export function parseRpsCpus(path: unknown, value: unknown) {
  const hex = String(value ?? '').trim();
  return { path, mask: hex, cores: hex ? hex.split(',').length : 0 };
}

export function recommendRpsAffinity({
  cpuCount = 8,
  audioCores = [0, 1],
}: { cpuCount?: number; audioCores?: readonly number[] } = {}) {
  const avoid = new Set(audioCores);
  const cores: number[] = [];
  for (let i = 0; i < cpuCount; i += 1) {
    if (!avoid.has(i)) cores.push(i);
  }
  return {
    suggestedCores: cores.slice(0, Math.max(2, Math.floor(cpuCount / 2))),
    note: `Avoid RPS on audio cores ${audioCores.join(',')} — distribute RX to other CPUs.`,
    exampleMask: 'fffc',
  };
}

export interface KernelHzOptions {
  CONFIG_HZ_1000?: unknown;
  CONFIG_HZ_300?: unknown;
  CONFIG_HZ_250?: unknown;
  CONFIG_HZ_100?: unknown;
  CONFIG_NO_HZ_FULL?: unknown;
}

export function parseKernelHzConfig(options: KernelHzOptions = {}) {
  const hz = options.CONFIG_HZ_1000 === 'y' ? 1000
    : options.CONFIG_HZ_300 === 'y' ? 300
      : options.CONFIG_HZ_250 === 'y' ? 250
        : options.CONFIG_HZ_100 === 'y' ? 100 : null;
  const nohzFull = options.CONFIG_NO_HZ_FULL === 'y';
  return { hz, nohzFull, recommendation: hz === 1000 ? 'desktop' : 'server' };
}

export function renderSparkline(values: readonly unknown[] = [], width = 24) {
  const chars = '▁▂▃▄▅▆▇█';
  const nums = values.filter((value): value is number => (
    typeof value === 'number' && Number.isFinite(value)
  ));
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

export {
  SEMANTIC_SEVERITY,
  severityLevel,
  type SemanticSeverity,
} from './semantic-severity.js';
