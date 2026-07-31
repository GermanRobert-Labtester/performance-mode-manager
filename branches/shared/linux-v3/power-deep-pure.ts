// Power deep intelligence — features 79–90 (RAPL, TLP, tuned, wake locks, cpufreq).
// Pure + shared decls (async collectors live in power-deep-collectors.ts).

import { POWER_DAEMONS } from '../monitoring/desktop-stability-intelligence.js';
import { parseWakeupSources } from '../monitoring/sleep-state-intelligence.js';

export const RAPL_PREFERRED_PATHS = [
  '/sys/devices/virtual/powercap/intel-rapl/intel-rapl:0/intel-rapl:0:0/energy_uj',
  '/sys/devices/virtual/powercap/intel-rapl/intel-rapl:0/energy_uj',
];

export function parseRaplCounterPaths(paths: readonly string[] = []) {
  return paths.map(p => ({
    path: p,
    domain: p.includes('intel-rapl:0:0') ? 'package-core' : 'package',
  }));
}

export function estimateRaplWatts({ energyUjStart, energyUjEnd, deltaMs }: {
  readonly energyUjStart: number;
  readonly energyUjEnd: number;
  readonly deltaMs: number;
}): number | null {
  if (!Number.isFinite(energyUjStart) || !Number.isFinite(energyUjEnd) || !Number.isFinite(deltaMs) || deltaMs <= 0) {
    return null;
  }
  let deltaUj = energyUjEnd - energyUjStart;
  if (deltaUj < 0) deltaUj = 0;
  const deltaSec = deltaMs / 1000;
  return Math.max(0, (deltaUj / 1e6) / deltaSec);
}

export function parseCpufreqGovernorRow({ cpu, governor, curFreq, minFreq, maxFreq, epp }: {
  readonly cpu: number;
  readonly governor: string | null;
  readonly curFreq: number;
  readonly minFreq: number;
  readonly maxFreq: number;
  readonly epp: string | null;
}) {
  return {
    cpu,
    governor: governor ?? null,
    curMhz: Number.isFinite(curFreq) ? Math.round(curFreq / 1000) : null,
    minMhz: Number.isFinite(minFreq) ? Math.round(minFreq / 1000) : null,
    maxMhz: Number.isFinite(maxFreq) ? Math.round(maxFreq / 1000) : null,
    epp: epp ?? null,
  };
}

export function detectPowerDaemonConflicts(activeDaemons: readonly string[] = []) {
  const active = new Set(activeDaemons);
  const conflicts: Array<{ daemon: string; conflictsWith: string[] }> = [];
  for (const daemon of POWER_DAEMONS) {
    if (!active.has(daemon.name)) continue;
    const hits = daemon.conflicts.filter(c => active.has(c));
    if (hits.length) conflicts.push({ daemon: daemon.name, conflictsWith: hits });
  }
  return {
    active: [...active],
    conflicts,
    level: conflicts.length ? 'warning' : 'ok',
  };
}

export function parseSystemdInhibitLines(text: unknown) {
  const rows: Array<{ who: string | null; what: string | null; why: string | null; mode: string | null }> = [];
  for (const line of String(text ?? '').trim().split('\n').filter(Boolean)) {
    if (/WHO|WHAT|WHY|MODE|UID/.test(line)) continue;
    const cols = line.split(/\t+/);
    if (cols.length < 4) continue;
    rows.push({
      who: cols[0]?.trim() ?? null,
      what: cols[1]?.trim() ?? null,
      why: cols[2]?.trim() ?? null,
      mode: cols[3]?.trim() ?? null,
    });
  }
  return rows;
}

export type WakeupSource = ReturnType<typeof parseWakeupSources>[number];

export function rankWakeupSourcesByCount(sources: readonly WakeupSource[] = [], limit: number = 12): WakeupSource[] {
  return [...sources]
    .filter(s => Number.isFinite(s.count) && s.count > 0)
    .sort((a, b) => b.count - a.count)
    .slice(0, limit);
}
