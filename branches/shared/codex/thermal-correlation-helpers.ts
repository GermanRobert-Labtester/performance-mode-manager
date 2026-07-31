// Helpers extracted from thermal-correlation-intelligence to keep file complexity low.

import type {
  FanSample,
  JournalThermalEvent,
  PsiTimelinePoint,
  TemperatureSample,
  ThermalProcessSample,
  FrequencySample,
} from './thermal-correlation-intelligence.js';

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export function estimateFanLag(
  tempSeries: readonly TemperatureSample[],
  fanSeries: readonly FanSample[],
): number | null {
  for (let i = 1; i < tempSeries.length; i += 1) {
    if ((tempSeries[i].c ?? 0) - (tempSeries[i - 1].c ?? 0) < 2) continue;
    const t0 = tempSeries[i].timestamp;
    const fan = fanSeries.find(f => (f.timestamp ?? 0) >= t0 && (f.rpm ?? 0) > (fanSeries[0]?.rpm ?? 0) + 100);
    if (fan) return (fan.timestamp ?? 0) - t0;
  }
  return null;
}

export function buildThermalNarrative(
  suspect: ThermalProcessSample | null,
  fanResponse: number | null,
  tempBefore: number | null,
  tempAfter: number | null,
  gpuProcess: ThermalProcessSample | null,
): string {
  const parts: string[] = [];
  if (suspect) {
    parts.push(`${suspect.comm ?? suspect.name} (PID ${suspect.pid}) was the top CPU consumer in the 2s pre-throttle window`);
  } else if (gpuProcess) {
    parts.push(`${gpuProcess.comm} (PID ${gpuProcess.pid}) had high GPU activity before throttle`);
  } else {
    parts.push('No dominant process identified in the pre-throttle window');
  }
  if (isFiniteNumber(tempBefore) && isFiniteNumber(tempAfter)) {
    parts.push(`temperature moved ${tempBefore.toFixed(1)}°C → ${tempAfter.toFixed(1)}°C`);
  }
  if (isFiniteNumber(fanResponse)) {
    parts.push(fanResponse > 200 ? 'fan responded in time' : 'fan response was slow or insufficient');
  }
  return parts.join('; ') + '.';
}

export function buildThermalTimelinePoints({
  freqSeries = [],
  tempSeries = [],
  journal = [],
  psi = [],
}: {
  readonly freqSeries?: readonly FrequencySample[];
  readonly tempSeries?: readonly TemperatureSample[];
  readonly journal?: readonly JournalThermalEvent[];
  readonly psi?: readonly PsiTimelinePoint[];
}) {
  const points: Array<{
    type: 'freq' | 'temp' | 'journal' | 'psi';
    timestamp: number;
    mhz?: number;
    core?: number;
    c?: number;
    zone?: string;
    message?: string;
    unit?: string;
    resource?: string;
    avg10?: number;
  }> = [];
  for (const f of freqSeries) {
    points.push({ type: 'freq', timestamp: f.timestamp, mhz: f.mhz, core: f.core });
  }
  for (const t of tempSeries) {
    points.push({ type: 'temp', timestamp: t.timestamp, c: t.c, zone: t.zone });
  }
  for (const j of journal) {
    points.push({ type: 'journal', timestamp: j.timestamp, message: j.message, unit: j.unit });
  }
  for (const p of psi) {
    points.push({ type: 'psi', timestamp: p.timestamp, resource: p.resource, avg10: p.avg10 });
  }
  return points.sort((a, b) => (a.timestamp ?? 0) - (b.timestamp ?? 0));
}

export function correlateThermalEventCore({
  throttleAt,
  processes = [],
  journal = [],
  psiMemory = null,
  fanRpmBefore = null,
  fanRpmAfter = null,
  tempBefore = null,
  tempAfter = null,
  gpuProcess = null,
  windowMs,
}: {
  readonly throttleAt: number;
  readonly processes?: readonly ThermalProcessSample[];
  readonly journal?: readonly JournalThermalEvent[];
  readonly psiMemory?: number | null;
  readonly fanRpmBefore?: number | null;
  readonly fanRpmAfter?: number | null;
  readonly tempBefore?: number | null;
  readonly tempAfter?: number | null;
  readonly gpuProcess?: ThermalProcessSample | null;
  readonly windowMs: number;
}) {
  const t0 = throttleAt - windowMs;
  const hotProcesses = processes
    .filter(p => Number.isFinite(p.cpuPct) && p.timestamp >= t0 && p.timestamp <= throttleAt)
    .sort((a, b) => (b.cpuPct ?? 0) - (a.cpuPct ?? 0));
  const journalHits = journal.filter(e => e.timestamp >= t0 && e.timestamp <= throttleAt);
  const fanResponse = isFiniteNumber(fanRpmAfter) && isFiniteNumber(fanRpmBefore)
    ? fanRpmAfter - fanRpmBefore
    : null;
  const primary = hotProcesses[0] ?? gpuProcess ?? null;
  return {
    throttleAt,
    primarySuspect: primary,
    suspects: hotProcesses.slice(0, 5),
    journalHits: journalHits.slice(0, 8),
    psiMemory,
    fanResponse,
    tempDelta: isFiniteNumber(tempAfter) && isFiniteNumber(tempBefore) ? tempAfter - tempBefore : null,
    narrative: buildThermalNarrative(primary, fanResponse, tempBefore, tempAfter, gpuProcess),
  };
}
