// Workload detector — gaming, compiling, rendering, meetings, idle.

const RULES = Object.freeze([
  { kind: 'gaming', weight: 3, patterns: [/steam/i, /gamescope/i, /wine/i, /proton/i, /lutris/i, /minecraft/i, /cs2/i, /dota/i] },
  { kind: 'compiling', weight: 3, patterns: [/gcc/i, /g\+\+/, /clang/i, /rustc/i, /cargo/i, /make/i, /ninja/i, /cmake/i, /gradle/i, /mvn/i] },
  { kind: 'rendering', weight: 3, patterns: [/blender/i, /davinci/i, /kdenlive/i, /ffmpeg/i, /handbrake/i, /resolve/i] },
  { kind: 'meeting', weight: 2, patterns: [/zoom/i, /teams/i, /webex/i, /meet\.google/i, /discord/i, /obs/i] },
  { kind: 'browser', weight: 1, patterns: [/firefox/i, /chrome/i, /chromium/i, /brave/i] },
]);

export function scoreProcess(name) {
  const text = String(name ?? '');
  let best = { kind: 'unknown', score: 0 };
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

export function detectWorkload(processes = [], { cpuIdlePct = null } = {}) {
  const tallies = {};
  for (const proc of processes) {
    const { kind, score } = scoreProcess(proc?.name ?? proc?.comm ?? '');
    if (score > 0) tallies[kind] = (tallies[kind] ?? 0) + score;
  }
  const ranked = Object.entries(tallies).sort((a, b) => b[1] - a[1]);
  const primary = ranked[0]?.[0] ?? (Number.isFinite(cpuIdlePct) && cpuIdlePct > 85 ? 'idle' : 'general');
  const confidence = ranked[0]?.[1] ?? (primary === 'idle' ? 2 : 0);
  return {
    primary,
    confidence,
    tallies,
    suggestedProfile: profileForWorkload(primary),
    capturedAt: Date.now(),
  };
}

export function profileForWorkload(kind) {
  const map = {
    gaming: 'extreme-performance',
    compiling: 'performance',
    rendering: 'performance',
    meeting: 'balanced',
    browser: 'balanced',
    idle: 'power-saver',
    general: 'balanced',
    unknown: 'balanced',
  };
  return map[kind] ?? 'balanced';
}