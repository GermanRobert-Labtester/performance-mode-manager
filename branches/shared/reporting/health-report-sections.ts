// Markdown section builders for system health reports.

type Push = (text?: string) => void;

interface StatsLike {
  readonly cpu?: number | null;
  readonly ram?: number | null;
  readonly temp?: number | null;
  readonly power?: number | null;
}

interface FindingLike {
  readonly severity?: string;
  readonly title?: string;
  readonly detail?: string;
  readonly suggestedFix?: { readonly label?: string } | null;
}

function formatPct(value: number | null | undefined, suffix = '%'): string {
  return typeof value === 'number' && Number.isFinite(value) ? `${value.toFixed(1)}${suffix}` : '—';
}

export function pushHeader(
  push: Push,
  {
    generatedAt,
    profileKey,
    statsSafe,
    extendedStats,
  }: {
    generatedAt: number;
    profileKey: string | null;
    statsSafe: StatsLike;
    extendedStats?: {
      readonly cpuDetails?: { readonly modelName?: string | null } | null;
    } | null;
  },
): void {
  push('# Performance Mode Manager — System Health Report');
  push('');
  push(`Generated: ${new Date(generatedAt).toISOString()}`);
  push(`Active profile: ${profileKey ?? 'unknown'}`);
  push('');
  push('## Hardware & Runtime Snapshot');
  push(`- CPU load: ${formatPct(statsSafe.cpu)}`);
  push(`- RAM used: ${formatPct(statsSafe.ram)}`);
  push(`- Temperature: ${formatPct(statsSafe.temp, '°C')}`);
  push(`- Power draw: ${statsSafe.power != null && typeof statsSafe.power === 'number' ? `${statsSafe.power.toFixed(2)} W` : '—'}`);
  if (extendedStats?.cpuDetails?.modelName) {
    push(`- CPU: ${extendedStats.cpuDetails.modelName}`);
  }
}

export function pushFindings(push: Push, findingsSafe: readonly FindingLike[]): void {
  const sev = (finding: FindingLike): string =>
    `[${String(finding.severity || 'info').toUpperCase()}]`;
  push('');
  push('## Detected Issues');
  if (!findingsSafe.length) {
    push('- No diagnostic findings at generation time.');
    return;
  }
  for (const finding of findingsSafe) {
    push(`- ${sev(finding)} **${finding.title ?? ''}** — ${finding.detail ?? ''}`);
    if (finding.suggestedFix?.label) push(`  - Suggested fix: ${finding.suggestedFix.label}`);
  }
}

export function pushIntelligence(push: Push, intelligenceSafe: {
  readonly memory?: { readonly pressure?: { readonly level?: string } } | null;
  readonly cpuThermal?: { readonly throttle?: { readonly throttling?: boolean } } | null;
  readonly network?: { readonly dns?: { readonly classification?: { readonly slow?: boolean } } } | null;
  readonly boot?: {
    readonly diff?: {
      readonly regressions?: ReadonlyArray<{ readonly unit?: string; readonly deltaSec?: number }> | null;
    } | null;
  } | null;
}): void {
  push('');
  push('## Intelligence Highlights');
  const mem = intelligenceSafe.memory;
  if (mem?.pressure?.level) push(`- Memory PSI: ${mem.pressure.level}`);
  if (intelligenceSafe.cpuThermal?.throttle?.throttling) push('- CPU thermal/frequency throttling detected');
  if (intelligenceSafe.network?.dns?.classification?.slow) push('- DNS resolution is slow');
  if (intelligenceSafe.boot?.diff?.regressions?.length) {
    const first = intelligenceSafe.boot.diff.regressions[0];
    const delta = typeof first?.deltaSec === 'number' ? first.deltaSec.toFixed(1) : '0.0';
    push(`- Boot regression: ${first?.unit ?? 'unknown'} +${delta}s`);
  }
}

export function pushGovernance(push: Push, governanceSafe: {
  readonly processes?: { readonly hiddenTax?: readonly {
    readonly name?: string;
    readonly pid?: number;
    readonly impactScore?: number | null;
    readonly cpu?: number | null;
  }[] | null } | null;
  readonly flatpak?: { readonly running?: readonly {
    readonly appId?: string | null;
    readonly memoryBytes?: number | null;
  }[] | null } | null;
}): void {
  push('');
  push('## Process Governance');
  const hidden = governanceSafe.processes?.hiddenTax ?? [];
  if (hidden.length) {
    push('### Hidden tax processes');
    for (const proc of hidden.slice(0, 8)) {
      const impact = typeof proc.impactScore === 'number' ? proc.impactScore.toFixed(1) : String(proc.impactScore ?? '');
      const cpu = typeof proc.cpu === 'number' ? proc.cpu.toFixed(1) : String(proc.cpu ?? '');
      push(`- ${proc.name} (pid ${proc.pid}) impact=${impact} cpu=${cpu}%`);
    }
  } else {
    push('- No hidden-tax processes flagged.');
  }
  const flatpak = governanceSafe.flatpak?.running ?? [];
  if (flatpak.length) {
    push('### Flatpak sandboxes');
    for (const app of flatpak.slice(0, 8)) {
      const mb = typeof app.memoryBytes === 'number'
        ? (app.memoryBytes / (1024 ** 2)).toFixed(0)
        : '0';
      push(`- ${app.appId}: ${mb} MB RSS cgroup aggregate`);
    }
  }
}

export function pushSecurity(push: Push, governanceSafe: {
  readonly security?: {
    readonly audit?: { readonly active?: boolean; readonly cpuPercent?: number | null } | null;
    readonly selinux?: { readonly mode?: string; readonly denialsPerHour?: number | null } | null;
  } | null;
}): void {
  push('');
  push('## Security / Performance');
  const audit = governanceSafe.security?.audit;
  if (audit) {
    const cpuPart = audit.cpuPercent != null && typeof audit.cpuPercent === 'number'
      ? `, ~${audit.cpuPercent.toFixed(1)}% CPU`
      : '';
    push(`- auditd: ${audit.active ? 'active' : 'inactive'}${cpuPart}`);
  }
  const selinux = governanceSafe.security?.selinux;
  if (selinux) {
    const denials = typeof selinux.denialsPerHour === 'number'
      ? selinux.denialsPerHour.toFixed(0)
      : '0';
    push(`- SELinux: ${selinux.mode}, ~${denials} denials/hour`);
  }
}

export function pushSnapshots(
  push: Push,
  snapshotsSafe: ReadonlyArray<{ readonly capturedAt?: number; readonly label?: string; readonly id?: string }>,
): void {
  push('');
  push('## Configuration Snapshots');
  if (!snapshotsSafe.length) {
    push('- No snapshots recorded yet.');
    return;
  }
  for (const snap of snapshotsSafe.slice(0, 5)) {
    const when = typeof snap.capturedAt === 'number'
      ? new Date(snap.capturedAt).toISOString()
      : 'unknown';
    push(`- ${when} — ${snap.label ?? snap.id ?? ''}`);
  }
}

export function pushNextSteps(push: Push, findingsSafe: readonly FindingLike[]): void {
  push('');
  push('## Recommended Next Steps');
  const actions = findingsSafe.flatMap(f =>
    typeof f.suggestedFix?.label === 'string' ? [f.suggestedFix.label] : [],
  ).slice(0, 6);
  if (!actions.length) {
    push('- System looks stable — keep monitoring Intelligence and Diagnostics tabs.');
  } else {
    actions.forEach(action => push(`- ${action}`));
  }
  push('');
}
