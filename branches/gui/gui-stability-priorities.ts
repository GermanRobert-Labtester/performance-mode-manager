// Priority panel parsing for desktop stability snapshot.
import { isJsonObject } from '../shared/safe-json.js';
import { textValue, finiteNumberOrNull } from './renderer-contracts.js';

interface PriorityRule {
  readonly label: string;
  readonly nice: number;
  readonly ioniceClass: number;
  readonly ioniceLevel: number;
}

interface AuditedRow {
  readonly pid: number;
  readonly name: string;
  readonly nice: number;
  readonly mismatch: boolean;
  readonly rule: PriorityRule | null;
}

interface HighCpuRow {
  readonly pid: number;
  readonly name: string;
  readonly cpu: number;
}

export interface PrioritiesPanel {
  readonly audited: readonly AuditedRow[];
  readonly highCpu: readonly HighCpuRow[];
  readonly cpulimitAvailable: boolean;
}

function parsePriorityRule(candidate: Readonly<Record<string, unknown>>): PriorityRule | null {
  const ruleSource = isJsonObject(candidate.rule) ? candidate.rule : null;
  if (!ruleSource) return null;
  const label = textValue(ruleSource.label, 120);
  const nice = finiteNumberOrNull(ruleSource.nice);
  const ioniceClass = finiteNumberOrNull(ruleSource.ioniceClass);
  const ioniceLevel = finiteNumberOrNull(ruleSource.ioniceLevel);
  if (!label || nice === null || ioniceClass === null || ioniceLevel === null) return null;
  return { label, nice, ioniceClass, ioniceLevel };
}

function parseAuditedRow(candidate: unknown): AuditedRow[] {
  if (!isJsonObject(candidate)) return [];
  const pid = finiteNumberOrNull(candidate.pid);
  const name = textValue(candidate.name, 200);
  const nice = finiteNumberOrNull(candidate.nice);
  if (pid === null || !name || nice === null) return [];
  return [{
    pid,
    name,
    nice,
    mismatch: candidate.mismatch === true,
    rule: parsePriorityRule(candidate),
  }];
}

function parseHighCpuRow(candidate: unknown): HighCpuRow[] {
  if (!isJsonObject(candidate)) return [];
  const pid = finiteNumberOrNull(candidate.pid);
  const name = textValue(candidate.name, 200);
  const cpu = finiteNumberOrNull(candidate.cpu);
  if (pid === null || !name || cpu === null) return [];
  return [{ pid, name, cpu }];
}

function parseAuditedList(value: unknown): AuditedRow[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap(parseAuditedRow);
}

function parseHighCpuList(value: unknown): HighCpuRow[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap(parseHighCpuRow);
}

export function parsePriorities(value: unknown): PrioritiesPanel | null {
  if (!isJsonObject(value)) return null;
  return {
    audited: parseAuditedList(value.audited),
    highCpu: parseHighCpuList(value.highCpu),
    cpulimitAvailable: value.cpulimitAvailable === true,
  };
}
