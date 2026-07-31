// Cgroup governance intelligence — features 69–78 (cgroup v2, systemd slices, PSI).
// Pure + shared decls (async collectors live in cgroup-governance-collectors.ts).

import { parseCgroupMemoryMax } from '../monitoring/process-governance-intelligence.js';

export function parseCgroupControllers(text: unknown): string[] {
  return String(text ?? '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

export function summarizeCgroupHierarchy({ controllers = [], subtreeControl = null, children = [] }: {
  readonly controllers?: readonly string[];
  readonly subtreeControl?: string | null;
  readonly children?: readonly string[];
} = {}) {
  return {
    controllerCount: controllers.length,
    controllers,
    subtreeControl: subtreeControl ?? null,
    childCount: children.length,
    children: children.slice(0, 24),
    unified: true,
  };
}

export function parseSliceMemoryCap({ path: cgroupPath = '', memoryMaxText, memoryCurrentText, memoryHighText }: {
  readonly path?: string;
  readonly memoryMaxText?: unknown;
  readonly memoryCurrentText?: unknown;
  readonly memoryHighText?: unknown;
} = {}) {
  const memoryMax = parseCgroupMemoryMax(memoryMaxText);
  const memoryCurrent = Number.parseInt(String(memoryCurrentText ?? '').trim(), 10);
  const memoryHigh = Number.parseInt(String(memoryHighText ?? '').trim(), 10);
  const usagePct = memoryMax.bytes && Number.isFinite(memoryCurrent)
    ? Math.round((memoryCurrent / memoryMax.bytes) * 100)
    : null;
  return {
    path: cgroupPath,
    memoryMax,
    memoryCurrent: Number.isFinite(memoryCurrent) ? memoryCurrent : null,
    memoryHigh: Number.isFinite(memoryHigh) ? memoryHigh : null,
    usagePct,
    nearLimit: usagePct != null && usagePct >= 85,
  };
}

export function parseOomGroupPolicy(text: unknown) {
  const enabled = String(text ?? '').trim() === '1';
  return { enabled, policy: enabled ? 'kill-whole-group' : 'kill-single-process' };
}

export function parseMemoryEvents(text: unknown) {
  const events: Record<string, number> = {};
  for (const line of String(text ?? '').split('\n')) {
    const match = /^(\S+)\s+(\d+)/.exec(line.trim());
    if (match?.[1]) events[match[1]] = Number.parseInt(match[2] ?? '0', 10);
  }
  const highBreaches = events.high ?? events.max ?? 0;
  return { events, highBreaches, level: highBreaches > 10 ? 'warning' : highBreaches > 0 ? 'info' : 'ok' };
}
