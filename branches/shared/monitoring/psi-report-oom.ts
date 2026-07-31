// OOMD kill candidate selection.
import { isRecord, finiteNumber } from './psi-helpers.js';

export interface OomKillCandidate {
  readonly pid: number;
  readonly name: string;
  readonly memoryMb: number;
  readonly rssMb: number;
  readonly cpu: number;
  readonly score: number;
}

function priorityRuleNice(value: unknown, processName: string): number | null {
  if (!isRecord(value) || !(value.match instanceof RegExp) || !value.match.test(processName)) return null;
  return finiteNumber(value.nice);
}

const PROTECTED_OOM_PATTERN = /kwin|pipewire|plasmashell|systemd|sshd|gdm|sddm|login|dbus|wayland|electron|performance-mode/i;
const BACKGROUND_OOM_PATTERN = /docker|flatpak|index|tracker|baloo|updatedb/i;

function scoreOomCandidate(
  process: Record<string, unknown>,
  rules: readonly unknown[],
): OomKillCandidate | null {
  const pidValue = finiteNumber(process.pid);
  const name = typeof process.name === 'string' ? process.name : '';
  const pidInvalid = pidValue == null || pidValue <= 0 || !Number.isInteger(pidValue);
  if (pidInvalid || !name || PROTECTED_OOM_PATTERN.test(name)) return null;
  const memoryMb = Math.max(0, finiteNumber(process.memoryMb) ?? 0);
  const rssMb = Math.max(0, finiteNumber(process.rssMb) ?? 0);
  const cpu = Math.max(0, finiteNumber(process.cpu) ?? 0);
  let score = (memoryMb || rssMb) * 10 + cpu;
  const nice = rules.map(rule => priorityRuleNice(rule, name)).find(value => value != null) ?? null;
  if (nice != null && nice >= 10) score += 500;
  if (BACKGROUND_OOM_PATTERN.test(name)) score += 200;
  return { pid: pidValue, name, memoryMb, rssMb, cpu, score };
}

export function pickOomdKillCandidate(processes: unknown, priorityRules: unknown): OomKillCandidate | null {
  if (!Array.isArray(processes)) return null;
  const rules = Array.isArray(priorityRules) ? priorityRules : [];
  const scored: OomKillCandidate[] = [];
  for (const process of processes) {
    if (!isRecord(process)) continue;
    const candidate = scoreOomCandidate(process, rules);
    if (candidate) scored.push(candidate);
  }
  scored.sort((left, right) => right.score - left.score);
  return scored[0] ?? null;
}
