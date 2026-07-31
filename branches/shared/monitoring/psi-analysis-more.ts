// Kernel PSI correlation and baseline normalization.
import {
  type PsiBaseline,
  type PsiResource,
} from './psi-intelligence.js';
import {
  isRecord,
  finiteNumber,
  isPsiResource,
  isPsiMetric,
  isPsiWindow,
  psiHistoryValue,
  baselineMetrics,
  systemResource,
  peakAvg10,
  type BaselineMetric,
} from './psi-helpers.js';

const KERNEL_EVENT_PATTERNS: ReadonlyArray<{ readonly pattern: RegExp; readonly kind: string }> = Object.freeze([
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

export interface KernelPsiEvent {
  readonly kind: string;
  readonly message: string;
  readonly timestamp: number | null;
}

function journalLineText(line: unknown): string {
  if (isRecord(line)) return String(line.message ?? line.raw ?? '');
  return String(line ?? '');
}

function matchKernelEvent(text: string, timestamp: number | null): KernelPsiEvent | null {
  for (const rule of KERNEL_EVENT_PATTERNS) {
    if (!rule.pattern.test(text)) continue;
    return { kind: rule.kind, message: text.slice(0, 200), timestamp };
  }
  return null;
}

export function correlateKernelEvents({
  spikeAt,
  journalLines = [],
  windowSec = 60,
}: {
  readonly spikeAt: unknown;
  readonly journalLines?: unknown;
  readonly windowSec?: unknown;
}): KernelPsiEvent[] {
  const spike = finiteNumber(spikeAt);
  if (spike == null || !Array.isArray(journalLines)) return [];
  const window = Math.max(0, finiteNumber(windowSec) ?? 60);
  const start = spike - window * 1000;
  const events: KernelPsiEvent[] = [];
  for (const line of journalLines) {
    const timestamp = isRecord(line) ? finiteNumber(line.timestamp) : null;
    const outOfWindow = timestamp != null && (timestamp < start || timestamp > spike + 5000);
    if (outOfWindow) continue;
    const text = journalLineText(line);
    if (!text) continue;
    const event = matchKernelEvent(text, timestamp);
    if (event) events.push(event);
  }
  return events;
}



export function normalizePsiBaseline(value: unknown): PsiBaseline | null {
  if (!isRecord(value)) return null;
  const metrics = baselineMetrics(value);
  const sampleCount = finiteNumber(value.sampleCount);
  const computedAt = finiteNumber(value.computedAt);
  const countOk = sampleCount != null && sampleCount >= 0;
  const timeOk = computedAt != null && computedAt >= 0;
  if (metrics.length === 0 || !countOk || !timeOk) return null;
  return {
    metrics,
    sampleCount: Math.floor(sampleCount!),
    computedAt: computedAt!,
  };
}
