// Advanced tuning panel parsers (THP, realtime, NUMA, modules, block I/O).
import { isJsonObject } from '../shared/safe-json.js';
import { textValue, finiteNumberOrNull } from './renderer-contracts.js';
import type {
  ModulesPanel,
  NumaPanel,
  RealtimePanel,
  ThpPanel,
} from './gui-advanced-parse.js';

type ThpPolicy = 'always' | 'madvise' | 'never';

function isThpPolicy(value: unknown): value is ThpPolicy {
  return value === 'always' || value === 'madvise' || value === 'never';
}

function isSafeToken(value: unknown): value is string {
  return typeof value === 'string' && /^[a-z0-9_-]{1,32}$/.test(value);
}

function isReadaheadKb(value: number): boolean {
  return Number.isInteger(value) && value >= 16 && value <= 4096 && (value & (value - 1)) === 0;
}

export function parseThp(value: unknown): ThpPanel | null {
  if (!isJsonObject(value) || !isJsonObject(value.state)) return null;
  const recommended = isJsonObject(value.recommended) ? value.recommended : {};
  return {
    state: {
      policy: textValue(value.state.policy, 80) ?? 'unknown',
      defragPolicy: textValue(value.state.defragPolicy, 80) ?? '—',
      khugepagedScan: textValue(value.state.khugepagedScan, 80) ?? String(finiteNumberOrNull(value.state.khugepagedScan) ?? '—'),
      khugepagedSleep: textValue(value.state.khugepagedSleep, 80) ?? String(finiteNumberOrNull(value.state.khugepagedSleep) ?? '—'),
    },
    recommended: {
      policy: isThpPolicy(recommended.policy) ? recommended.policy : null,
      reason: textValue(recommended.reason) ?? '',
    },
  };
}

export function parseRealtime(value: unknown): RealtimePanel {
  const source = isJsonObject(value) && Array.isArray(value.processes) ? value.processes : [];
  const processes = source.flatMap((candidate) => {
    if (!isJsonObject(candidate)) return [];
    const pid = finiteNumberOrNull(candidate.pid);
    const comm = textValue(candidate.comm, 200);
    const policyName = textValue(candidate.policyName, 80);
    const badPid = pid === null || !Number.isSafeInteger(pid) || pid <= 1;
    if (badPid || !comm || !policyName) return [];
    const recommendation = isJsonObject(candidate.recommendation) ? candidate.recommendation : {};
    const priority = finiteNumberOrNull(recommendation.priority);
    const priorityOk = priority !== null && Number.isInteger(priority) && priority >= 1 && priority <= 99;
    return [{
      pid,
      comm,
      policyName,
      priority: priorityOk ? priority : null,
      canApply: textValue(recommendation.command) !== null,
    }];
  });
  return { processes };
}

export function parseNuma(value: unknown): NumaPanel {
  if (!isJsonObject(value)) return { relevant: false, nodes: [] };
  const nodes = Array.isArray(value.nodes) ? value.nodes.flatMap((candidate) => {
    if (!isJsonObject(candidate)) return [];
    const line = textValue(candidate.line);
    return line ? [{ line, sizeLine: textValue(candidate.sizeLine) ?? '' }] : [];
  }) : [];
  return { relevant: value.relevant === true, nodes };
}

export function parseModules(value: unknown): ModulesPanel {
  const source = isJsonObject(value) && Array.isArray(value.suggestions) ? value.suggestions : [];
  const suggestions = source.flatMap((candidate) => {
    if (!isJsonObject(candidate)) return [];
    const module = textValue(candidate.module, 120);
    const reason = textValue(candidate.reason);
    const grubParam = textValue(candidate.grubParam, 500);
    return module && reason && grubParam ? [{ module, reason, grubParam }] : [];
  });
  return { suggestions };
}

function parseBlockDevice(candidate: unknown): {
  readonly name: string;
  readonly deviceClass: string;
  readonly scheduler: string;
  readonly nrRequests: number | null;
  readonly ioPoll: boolean;
  readonly readAheadKb: number | null;
  readonly recommendation: { readonly scheduler: string | null; readonly reason: string } | null;
  readonly readaheadRecommendation: { readonly kb: number; readonly reason: string } | null;
} | null {
  if (!isJsonObject(candidate)) return null;
  const name = textValue(candidate.name, 80);
  const deviceClass = textValue(candidate.class, 80);
  if (!name || !deviceClass) return null;
  const recommendationSource = isJsonObject(candidate.recommendation) ? candidate.recommendation : null;
  const recommendation = recommendationSource ? {
    scheduler: isSafeToken(recommendationSource.scheduler) ? recommendationSource.scheduler : null,
    reason: textValue(recommendationSource.reason) ?? '',
  } : null;
  const readaheadSource = isJsonObject(candidate.readaheadRecommendation) ? candidate.readaheadRecommendation : null;
  const suggestedKb = finiteNumberOrNull(readaheadSource?.kb);
  const readaheadOk = readaheadSource !== null && suggestedKb !== null && isReadaheadKb(suggestedKb);
  const readaheadRecommendation = readaheadOk
    ? { kb: suggestedKb!, reason: textValue(readaheadSource!.reason) ?? '' }
    : null;
  return {
    name,
    deviceClass,
    scheduler: textValue(candidate.scheduler, 80) ?? '—',
    nrRequests: finiteNumberOrNull(candidate.nrRequests),
    ioPoll: candidate.ioPoll === true,
    readAheadKb: finiteNumberOrNull(candidate.readAheadKb),
    recommendation,
    readaheadRecommendation,
  };
}

export function parseBlockIo(value: unknown): { readonly devices: readonly NonNullable<ReturnType<typeof parseBlockDevice>>[] } {
  const source = isJsonObject(value) && Array.isArray(value.devices) ? value.devices : [];
  const devices = source.flatMap((candidate) => {
    const device = parseBlockDevice(candidate);
    return device ? [device] : [];
  });
  return { devices };
}

export {
  parseTcp,
  parseRps,
  parseTiered,
  parseKernelHz,
  parseCpuCores,
  parseIrq,
} from './gui-advanced-parse-extra.js';
