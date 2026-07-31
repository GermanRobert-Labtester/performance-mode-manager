// Workload detector — gaming, compiling, rendering, meetings, idle.

import type { LoopProcess, WorkloadAssessment, WorkloadKind } from './contracts.js';

interface WorkloadRule {
  readonly kind: Exclude<WorkloadKind, 'idle' | 'general' | 'unknown'>;
  readonly weight: number;
  readonly patterns: readonly RegExp[];
}

const WORKLOAD_KINDS: readonly WorkloadKind[] = [
  'gaming', 'compiling', 'rendering', 'meeting', 'browser', 'idle', 'general', 'unknown',
];

const RULES: readonly WorkloadRule[] = Object.freeze([
  { kind: 'gaming', weight: 3, patterns: [/steam/i, /gamescope/i, /wine/i, /proton/i, /lutris/i, /minecraft/i, /cs2/i, /dota/i] },
  { kind: 'compiling', weight: 3, patterns: [/gcc/i, /g\+\+/, /clang/i, /rustc/i, /cargo/i, /make/i, /ninja/i, /cmake/i, /gradle/i, /mvn/i] },
  { kind: 'rendering', weight: 3, patterns: [/blender/i, /davinci/i, /kdenlive/i, /ffmpeg/i, /handbrake/i, /resolve/i] },
  { kind: 'meeting', weight: 2, patterns: [/zoom/i, /teams/i, /webex/i, /meet\.google/i, /discord/i, /obs/i] },
  { kind: 'browser', weight: 1, patterns: [/firefox/i, /chrome/i, /chromium/i, /brave/i] },
]);

export function scoreProcess(name: unknown): { kind: WorkloadKind; score: number } {
  const text = String(name ?? '');
  let best: { kind: WorkloadKind; score: number } = { kind: 'unknown', score: 0 };
  for (const rule of RULES) {
    for (const pattern of rule.patterns) {
      if (pattern.test(text)) {
        const score = rule.weight;
        if (score > best.score) best = { kind: rule.kind, score };
      }
    }
  }
  return best;
}

export function detectWorkload(
  processes: readonly LoopProcess[] = [],
  { cpuIdlePct = null }: { readonly cpuIdlePct?: number | null } = {},
): WorkloadAssessment {
  const tallies: Partial<Record<WorkloadKind, number>> = {};
  for (const proc of processes) {
    const { kind, score } = scoreProcess(proc?.name ?? proc?.comm ?? '');
    if (score > 0) tallies[kind] = (tallies[kind] ?? 0) + score;
  }
  const ranked: Array<readonly [WorkloadKind, number]> = [];
  for (const kind of WORKLOAD_KINDS) {
    const score = tallies[kind];
    if (score !== undefined) ranked.push([kind, score]);
  }
  ranked.sort((a, b) => b[1] - a[1]);
  const primary: WorkloadKind = ranked[0]?.[0]
    ?? (typeof cpuIdlePct === 'number' && Number.isFinite(cpuIdlePct) && cpuIdlePct > 85 ? 'idle' : 'general');
  const confidence = ranked[0]?.[1] ?? (primary === 'idle' ? 2 : 0);
  return {
    primary,
    confidence,
    tallies,
    suggestedProfile: profileForWorkload(primary),
    capturedAt: Date.now(),
  };
}

export function profileForWorkload(kind: WorkloadKind | string): string {
  const map: Readonly<Record<WorkloadKind, string>> = {
    gaming: 'extreme-performance',
    compiling: 'performance',
    rendering: 'performance',
    meeting: 'balanced',
    browser: 'balanced',
    idle: 'power-saver',
    general: 'balanced',
    unknown: 'balanced',
  };
  const known = WORKLOAD_KINDS.find(candidate => candidate === kind);
  return known ? map[known] : 'balanced';
}
