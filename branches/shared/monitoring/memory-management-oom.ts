// OOM timeline, protection dropins, and overcommit advice.

import {
  OOM_PROTECTION_LEVELS,
  parseOomKillDmesgLine,
  nonNegative,
  protectionLevel,
  type OomTimelineEvent,
  type OomProtectionLevel,
} from './memory-management-intelligence.js';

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
export function buildOomEventTimeline(lines: unknown): {
  readonly events: OomTimelineEvent[];
  readonly victims: OomTimelineEvent[];
  readonly total: number;
} {
  if (!Array.isArray(lines)) return { events: [], victims: [], total: 0 };
  const events: OomTimelineEvent[] = [];
  let lastInvoked: { timestamp: number; raw: string } | null = null;
  for (const line of lines) {
    const event = parseOomKillDmesgLine(line);
    if (!event) continue;
    if (event.type === 'invoked') {
      lastInvoked = { timestamp: events.length, raw: event.raw };
      events.push({ ...event, id: `invoked-${events.length}` });
    } else if (event.type === 'freed') {
      events.push({ ...event, id: `freed-${events.length}`, triggeredBy: lastInvoked });
    } else if (event.pid != null) {
      events.push({ ...event, id: `kill-${event.pid}-${events.length}`, triggeredBy: lastInvoked });
    }
  }
  const victims = events.filter(event => event.pid != null);
  return { events, victims, total: victims.length };
}

export type OomDropinResult = {
  readonly valid: true;
  readonly service: string;
  readonly level: OomProtectionLevel;
  readonly dropinPath: string;
  readonly contents: string;
  readonly commands: string[];
  readonly label: string;
  readonly oomScoreAdjust: number;
} | {
  readonly valid: false;
  readonly service: null;
  readonly level: OomProtectionLevel;
  readonly dropinPath: null;
  readonly contents: '';
  readonly commands: readonly [];
  readonly label: string;
  readonly oomScoreAdjust: number;
  readonly error: string;
};

export function suggestOomProtectionDropin(serviceName: unknown, requestedLevel: unknown = 'soft'): OomDropinResult {
  const raw = typeof serviceName === 'string' ? serviceName.trim() : '';
  const service = raw.endsWith('.service') ? raw.slice(0, -'.service'.length) : raw;
  const level = protectionLevel(requestedLevel);
  const config = OOM_PROTECTION_LEVELS[level];
  if (!/^[a-zA-Z0-9@._-]{1,64}$/.test(service)) {
    return {
      valid: false,
      service: null,
      level,
      dropinPath: null,
      contents: '',
      commands: [],
      label: config.label,
      oomScoreAdjust: config.oomScoreAdjust,
      error: 'Invalid systemd service name',
    };
  }
  return {
    valid: true,
    service: `${service}.service`,
    level,
    dropinPath: `/etc/systemd/system/${service}.service.d/oom-protect.conf`,
    contents: `[Service]\nOOMScoreAdjust=${config.oomScoreAdjust}\n`,
    commands: [
      `systemctl edit ${service}.service`,
      `# Add: OOMScoreAdjust=${config.oomScoreAdjust}`,
      'systemctl daemon-reload',
      `systemctl restart ${service}.service`,
    ],
    label: config.label,
    oomScoreAdjust: config.oomScoreAdjust,
  };
}

export function adviseOvercommitPolicy({
  overcommitMemory = 0,
  overcommitRatio = 50,
  ramMb = 0,
  swapMb = 0,
}: {
  readonly overcommitMemory?: unknown;
  readonly overcommitRatio?: unknown;
  readonly ramMb?: unknown;
  readonly swapMb?: unknown;
} = {}) {
  const parsedMode = integerValue(overcommitMemory);
  const mode = parsedMode === 1 || parsedMode === 2 ? parsedMode : 0;
  const ratio = nonNegative(overcommitRatio, 50);
  const ram = nonNegative(ramMb, 0);
  const swap = nonNegative(swapMb, 0);
  const modes: Readonly<Record<number, string>> = {
    0: 'Heuristic overcommit — kernel denies obviously impossible allocations.',
    1: 'Always overcommit — never deny allocations (risky on memory-bound hosts).',
    2: 'Strict overcommit — total virtual memory capped by RAM + swap × ratio.',
  };
  const risk = mode === 1 ? 'high' : mode === 2 && swap < ram * 0.5 ? 'elevated' : 'moderate';
  const suggestions: string[] = [];
  if (mode === 1) suggestions.push('Consider vm.overcommit_memory=0 unless you run containers with hard memory limits.');
  const suggestedRatio = Math.min(100, Math.round((swap / Math.max(ram, 1)) * 100));
  if (mode === 2 && suggestedRatio !== ratio) {
    suggestions.push(`vm.overcommit_ratio=${suggestedRatio} better matches swap/RAM ratio.`);
  }
  return {
    mode,
    modeLabel: modes[mode] ?? modes[0] ?? 'Unknown overcommit mode.',
    overcommitRatio: ratio,
    risk,
    suggestions,
    suggestedRatio: mode === 2 ? suggestedRatio : null,
  };
}


export {
  detectWorkloadClass,
  recommendSwappiness,
  adviseDirtyRatios,
  analyzeHugepageSizing,
  adviseNumaHugepageAllocation,
  parseThpVmstat,
  summarizeThpActivity,
  computeMinFreeKbytesSafety,
  parseSlabinfo,
  analyzeZswapZramPolicy,
  classifyMemoryPressureEvents,
  parseCgroupMemoryLimits,
  parseKsmStats,
  type WorkloadClass,
  type SlabCache,
  type CgroupMemoryLimit,
  type KsmStats,
} from './memory-management-advanced.js';
