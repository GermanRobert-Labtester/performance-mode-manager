// Typed forensic diff across two system snapshots.

import type { SnapshotMount, SystemSnapshot } from './system-snapshot-service.js';

export type SnapshotInput = Pick<SystemSnapshot, 'id' | 'label'> & Partial<Omit<SystemSnapshot, 'id' | 'label'>>;
export interface SnapshotDiff {
  readonly leftId: string;
  readonly rightId: string;
  readonly leftLabel: string;
  readonly rightLabel: string;
  readonly sysctl: ReturnType<typeof diffSysctl>;
  readonly services: ReturnType<typeof diffSets>;
  readonly modules: ReturnType<typeof diffSets>;
  readonly packages: ReturnType<typeof diffSets>;
  readonly mounts: ReturnType<typeof diffMountLists>;
  readonly kernel: {
    readonly releaseChanged: boolean;
    readonly cmdlineChanged: boolean;
    readonly before: SystemSnapshot['kernel'] | undefined;
    readonly after: SystemSnapshot['kernel'] | undefined;
  };
  readonly summary: ReturnType<typeof buildSummary>;
}

function diffSets(before: readonly string[] = [], after: readonly string[] = []) {
  const a = new Set(before);
  const b = new Set(after);
  return {
    added: [...b].filter(x => !a.has(x)).sort(),
    removed: [...a].filter(x => !b.has(x)).sort(),
    unchanged: [...a].filter(x => b.has(x)).sort(),
  };
}

function diffSysctl(before: Readonly<Record<string, string | null>> = {}, after: Readonly<Record<string, string | null>> = {}) {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  const changed: Array<{ key: string; before: string | null | undefined; after: string | null | undefined; delta: number | null }> = [];
  for (const key of [...keys].sort()) {
    const oldVal = before[key];
    const newVal = after[key];
    if (oldVal === newVal) continue;
    changed.push({ key, before: oldVal, after: newVal, delta: numericDelta(oldVal, newVal) });
  }
  return changed;
}

function numericDelta(a: unknown, b: unknown): number | null {
  const na = Number(a);
  const nb = Number(b);
  if (Number.isFinite(na) && Number.isFinite(nb)) return nb - na;
  return null;
}

export function diffSnapshots(left: SnapshotInput, right: SnapshotInput): SnapshotDiff;
export function diffSnapshots(left: null | undefined, right: SnapshotInput | null | undefined): { readonly error: string };
export function diffSnapshots(left: SnapshotInput | null | undefined, right: SnapshotInput | null | undefined): SnapshotDiff | { readonly error: string } {
  if (!left || !right) return { error: 'Both snapshot IDs required' };
  return {
    leftId: left.id,
    rightId: right.id,
    leftLabel: left.label,
    rightLabel: right.label,
    sysctl: diffSysctl(left.sysctl ?? {}, right.sysctl ?? {}),
    services: diffSets(left.services ?? [], right.services ?? []),
    modules: diffSets(left.modules ?? [], right.modules ?? []),
    packages: diffSets(left.packages ?? [], right.packages ?? []),
    mounts: diffMountLists(left.mounts ?? [], right.mounts ?? []),
    kernel: {
      releaseChanged: left.kernel?.release !== right.kernel?.release,
      cmdlineChanged: left.kernel?.cmdline !== right.kernel?.cmdline,
      before: left.kernel,
      after: right.kernel,
    },
    summary: buildSummary(left, right),
  };
}

function diffMountLists(before: readonly SnapshotMount[] = [], after: readonly SnapshotMount[] = []) {
  const key = (mount: SnapshotMount): string => `${mount.device}|${mount.mount}`;
  const a = new Map<string, SnapshotMount>();
  const b = new Map<string, SnapshotMount>();
  for (const mount of before) a.set(key(mount), mount);
  for (const mount of after) b.set(key(mount), mount);
  const added: SnapshotMount[] = [];
  const removed: SnapshotMount[] = [];
  const changed: Array<{ before: SnapshotMount; after: SnapshotMount }> = [];
  for (const [k, m] of b) {
    if (!a.has(k)) added.push(m);
    else {
      const prior = a.get(k);
      if (prior && JSON.stringify(prior) !== JSON.stringify(m)) changed.push({ before: prior, after: m });
    }
  }
  for (const [k, m] of a) {
    if (!b.has(k)) removed.push(m);
  }
  return { added, removed, changed };
}

function buildSummary(left: SnapshotInput, right: SnapshotInput) {
  const sysctl = diffSysctl(left.sysctl ?? {}, right.sysctl ?? {});
  const services = diffSets(left.services ?? [], right.services ?? []);
  const packages = diffSets(left.packages ?? [], right.packages ?? []);
  return {
    sysctlChanges: sysctl.length,
    servicesAdded: services.added.length,
    servicesRemoved: services.removed.length,
    packagesAdded: packages.added.length,
    packagesRemoved: packages.removed.length,
  };
}

export function renderDiffMarkdown(diff: SnapshotDiff): string {
  const lines = [
    `# System Snapshot Diff`,
    ``,
    `**${diff.leftLabel}** (\`${diff.leftId}\`) → **${diff.rightLabel}** (\`${diff.rightId}\`)`,
    ``,
    `## Summary`,
    `- Sysctl changes: ${diff.summary.sysctlChanges}`,
    `- Services added/removed: ${diff.summary.servicesAdded} / ${diff.summary.servicesRemoved}`,
    `- Packages added/removed: ${diff.summary.packagesAdded} / ${diff.summary.packagesRemoved}`,
    ``,
  ];
  if (diff.sysctl.length) {
    lines.push('## Sysctl', '');
    for (const row of diff.sysctl) {
      lines.push(`- \`${row.key}\`: ${row.before} → ${row.after}`);
    }
    lines.push('');
  }
  if (diff.services.added.length || diff.services.removed.length) {
    lines.push('## Services', '');
    for (const s of diff.services.added) lines.push(`- + ${s}`);
    for (const s of diff.services.removed) lines.push(`- - ${s}`);
    lines.push('');
  }
  return lines.join('\n');
}

export default { diffSnapshots, renderDiffMarkdown };
