// Forensic diff across two system snapshots.

function diffSets(before = [], after = []) {
  const a = new Set(before);
  const b = new Set(after);
  return {
    added: [...b].filter(x => !a.has(x)).sort(),
    removed: [...a].filter(x => !b.has(x)).sort(),
    unchanged: [...a].filter(x => b.has(x)).sort(),
  };
}

function diffSysctl(before = {}, after = {}) {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  const changed = [];
  for (const key of [...keys].sort()) {
    const oldVal = before[key];
    const newVal = after[key];
    if (oldVal === newVal) continue;
    changed.push({ key, before: oldVal, after: newVal, delta: numericDelta(oldVal, newVal) });
  }
  return changed;
}

function numericDelta(a, b) {
  const na = Number(a);
  const nb = Number(b);
  if (Number.isFinite(na) && Number.isFinite(nb)) return nb - na;
  return null;
}

export function diffSnapshots(left, right) {
  if (!left || !right) return { error: 'Both snapshot IDs required' };
  return {
    leftId: left.id,
    rightId: right.id,
    leftLabel: left.label,
    rightLabel: right.label,
    sysctl: diffSysctl(left.sysctl, right.sysctl),
    services: diffSets(left.services, right.services),
    modules: diffSets(left.modules, right.modules),
    packages: diffSets(left.packages, right.packages),
    mounts: diffMountLists(left.mounts, right.mounts),
    kernel: {
      releaseChanged: left.kernel?.release !== right.kernel?.release,
      cmdlineChanged: left.kernel?.cmdline !== right.kernel?.cmdline,
      before: left.kernel,
      after: right.kernel,
    },
    summary: buildSummary(left, right),
  };
}

function diffMountLists(before = [], after = []) {
  const key = m => `${m.device}|${m.mount}`;
  const a = new Map(before.map(m => [key(m), m]));
  const b = new Map(after.map(m => [key(m), m]));
  const added = [];
  const removed = [];
  const changed = [];
  for (const [k, m] of b) {
    if (!a.has(k)) added.push(m);
    else if (JSON.stringify(a.get(k)) !== JSON.stringify(m)) changed.push({ before: a.get(k), after: m });
  }
  for (const [k, m] of a) {
    if (!b.has(k)) removed.push(m);
  }
  return { added, removed, changed };
}

function buildSummary(left, right) {
  const sysctl = diffSysctl(left.sysctl, right.sysctl);
  const services = diffSets(left.services, right.services);
  const packages = diffSets(left.packages, right.packages);
  return {
    sysctlChanges: sysctl.length,
    servicesAdded: services.added.length,
    servicesRemoved: services.removed.length,
    packagesAdded: packages.added.length,
    packagesRemoved: packages.removed.length,
  };
}

export function renderDiffMarkdown(diff) {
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