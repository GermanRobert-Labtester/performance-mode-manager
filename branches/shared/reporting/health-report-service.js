// Markdown system health report generator.
export function buildHealthReportMarkdown({
  generatedAt = Date.now(),
  stats = {},
  extendedStats = {},
  findings = [],
  intelligence = {},
  governance = {},
  profileKey = null,
  snapshots = [],
  psiSection = null,
}) {
  const lines = [];
  const push = (text = '') => lines.push(text);
  const sev = finding => `[${String(finding.severity || 'info').toUpperCase()}]`;

  push('# Performance Mode Manager — System Health Report');
  push('');
  push(`Generated: ${new Date(generatedAt).toISOString()}`);
  push(`Active profile: ${profileKey ?? 'unknown'}`);
  push('');
  push('## Hardware & Runtime Snapshot');
  push(`- CPU load: ${stats.cpu?.toFixed?.(1) ?? '—'}%`);
  push(`- RAM used: ${stats.ram?.toFixed?.(1) ?? '—'}%`);
  push(`- Temperature: ${stats.temp?.toFixed?.(1) ?? '—'}°C`);
  push(`- Power draw: ${stats.power != null ? `${stats.power.toFixed(2)} W` : '—'}`);
  if (extendedStats?.cpuDetails?.modelName) {
    push(`- CPU: ${extendedStats.cpuDetails.modelName}`);
  }
  push('');
  push('## Detected Issues');
  if (!findings.length) {
    push('- No diagnostic findings at generation time.');
  } else {
    for (const finding of findings) {
      push(`- ${sev(finding)} **${finding.title}** — ${finding.detail ?? ''}`);
      if (finding.suggestedFix?.label) push(`  - Suggested fix: ${finding.suggestedFix.label}`);
    }
  }
  push('');
  push('## Intelligence Highlights');
  const mem = intelligence.memory;
  if (mem?.pressure?.level) push(`- Memory PSI: ${mem.pressure.level}`);
  if (intelligence.cpuThermal?.throttle?.throttling) push('- CPU thermal/frequency throttling detected');
  if (intelligence.network?.dns?.classification?.slow) push('- DNS resolution is slow');
  if (intelligence.boot?.diff?.regressions?.length) {
    push(`- Boot regression: ${intelligence.boot.diff.regressions[0].unit} +${intelligence.boot.diff.regressions[0].deltaSec.toFixed(1)}s`);
  }
  push('');
  if (psiSection) {
    push(psiSection);
    push('');
  }
  push('## Process Governance');
  const hidden = governance.processes?.hiddenTax ?? [];
  if (hidden.length) {
    push('### Hidden tax processes');
    for (const proc of hidden.slice(0, 8)) {
      push(`- ${proc.name} (pid ${proc.pid}) impact=${proc.impactScore?.toFixed?.(1)} cpu=${proc.cpu?.toFixed?.(1)}%`);
    }
  } else {
    push('- No hidden-tax processes flagged.');
  }
  const flatpak = governance.flatpak?.running ?? [];
  if (flatpak.length) {
    push('### Flatpak sandboxes');
    for (const app of flatpak.slice(0, 8)) {
      push(`- ${app.appId}: ${(app.memoryBytes / (1024 ** 2)).toFixed(0)} MB RSS cgroup aggregate`);
    }
  }
  push('');
  push('## Security / Performance');
  const audit = governance.security?.audit;
  if (audit) push(`- auditd: ${audit.active ? 'active' : 'inactive'}${audit.cpuPercent != null ? `, ~${audit.cpuPercent.toFixed(1)}% CPU` : ''}`);
  const selinux = governance.security?.selinux;
  if (selinux) push(`- SELinux: ${selinux.mode}, ~${selinux.denialsPerHour?.toFixed?.(0) ?? 0} denials/hour`);
  push('');
  push('## Configuration Snapshots');
  if (!snapshots.length) push('- No snapshots recorded yet.');
  else {
    for (const snap of snapshots.slice(0, 5)) {
      push(`- ${new Date(snap.capturedAt).toISOString()} — ${snap.label ?? snap.id}`);
    }
  }
  push('');
  push('## Recommended Next Steps');
  const actions = findings
    .filter(f => f.suggestedFix?.label)
    .slice(0, 6)
    .map(f => f.suggestedFix.label);
  if (!actions.length) push('- System looks stable — keep monitoring Intelligence and Diagnostics tabs.');
  else actions.forEach(action => push(`- ${action}`));
  push('');
  return lines.join('\n');
}

export default { buildHealthReportMarkdown };