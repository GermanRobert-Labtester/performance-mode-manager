// Codex panel sections: sensors, clock, limits, drift/perf.
type Theme = {
  bold: string; dim: string; reset: string; warning: string; danger: string; success: string;
};

export function statusColor(status: string | undefined, theme: Theme, fallback: string): string {
  if (status === 'critical') return theme.danger;
  if (status === 'warning') return theme.warning;
  return fallback;
}

export function printSensors(theme: Theme, sensors: Record<string, unknown> | undefined): void {
  if (!sensors) return;
  const { bold, reset } = theme;
  console.log(`${bold}Sensors${reset}`);
  const iio = sensors.iio as Array<{ hasAmbientLight?: boolean; illuminanceLux?: number }> | undefined;
  console.log(`  IIO devices: ${iio?.length ?? 0}`);
  const lux = iio?.find(d => d.hasAmbientLight);
  if (lux) console.log(`  Ambient light: ${lux.illuminanceLux?.toFixed?.(1) ?? '—'} lux`);
  const hwmon = sensors.hwmon as Array<{ sensors?: Array<{ status?: string; displayName?: string; value?: unknown }> }> | undefined;
  console.log(`  hwmon chips: ${hwmon?.length ?? 0}`);
  if (sensors.libsensorsAvailable) {
    console.log(`  libsensors chips: ${(sensors.libsensors as unknown[] | undefined)?.length ?? 0}`);
  }
  for (const chip of (hwmon ?? []).slice(0, 2)) {
    for (const s of (chip.sensors ?? []).slice(0, 2)) {
      const color = statusColor(s.status, theme, reset);
      console.log(`  ${color}${s.displayName}: ${s.value}${reset}`);
    }
  }
}

export function printClock(theme: Theme, clock: Record<string, unknown> | undefined): void {
  if (!clock?.available) return;
  const { bold, dim, reset, success } = theme;
  const level = (clock.classification as { level?: string } | undefined)?.level ?? 'unknown';
  const color = statusColor(level, theme, success);
  const tracking = clock.tracking as { offsetMs?: number; stratum?: number } | undefined;
  const activity = clock.activity as { online?: number; total?: number } | undefined;
  console.log(`\n${bold}Clock / NTP${reset}`);
  console.log(`  offset ${color}${tracking?.offsetMs?.toFixed?.(1) ?? '—'} ms${reset} · stratum ${tracking?.stratum ?? '—'}`);
  console.log(`  sources online: ${activity?.online ?? 0}/${activity?.total ?? 0}`);
  if (clock.sparkline) console.log(`  ${dim}${clock.sparkline}${reset}`);
  for (const rec of ((clock.recommendations as string[] | undefined) ?? []).slice(0, 2)) {
    console.log(`  ${dim}${rec}${reset}`);
  }
}

export function printResourceLimits(theme: Theme, limits: Record<string, unknown> | undefined): void {
  if (!limits) return;
  const { bold, dim, reset, warning, danger } = theme;
  void dim;
  console.log(`\n${bold}Resource limits${reset}`);
  const fdAlerts = limits.fdAlerts as Array<{ pid?: number; comm?: string; ratio: number }> | undefined;
  const leaks = limits.leakCandidates as Array<{ comm?: string; pid?: number; growth?: number }> | undefined;
  console.log(`  FD alerts: ${fdAlerts?.length ?? 0} · leaks: ${leaks?.length ?? 0}`);
  const psiIo = (limits.psi as { io?: { avg10?: number } } | undefined)?.io?.avg10;
  if (psiIo != null) console.log(`  PSI I/O avg10: ${psiIo.toFixed(1)}%`);
  for (const row of (fdAlerts ?? []).slice(0, 3)) {
    console.log(`  ${warning}PID ${row.pid} ${row.comm}: ${(row.ratio * 100).toFixed(0)}% FD usage${reset}`);
  }
  for (const leak of (leaks ?? []).slice(0, 2)) {
    console.log(`  ${danger}Leak ${leak.comm} PID ${leak.pid} (+${Math.round((leak.growth ?? 0) * 100)}%)${reset}`);
  }
}

export function printDriftAndPerf(theme: Theme, snap: Record<string, unknown>): void {
  const { bold, dim, reset, warning } = theme;
  const audit = snap.auditRules as { executables?: Array<{ executable?: string }>; ruleCount?: number } | undefined;
  if (audit?.executables?.length) {
    console.log(`\n${bold}auditd${reset}`);
    console.log(`  rules: ${audit.ruleCount ?? 0} · top executable: ${audit.executables[0]?.executable ?? '—'}`);
  }
  const drift = snap.configDrift as {
    sysctl?: { drift?: { unexpectedCount?: number }; changed?: unknown[] };
    etckeeper?: { available?: boolean; timeline?: unknown[]; uncommitted?: { hasUncommitted?: boolean; total?: number } };
  } | undefined;
  if (drift?.sysctl) {
    console.log(`\n${bold}Config drift${reset}`);
    console.log(`  sysctl changes: ${drift.sysctl.changed?.length ?? 0} (${drift.sysctl.drift?.unexpectedCount ?? 0} unexpected)`);
    if (drift.etckeeper?.available) console.log(`  etckeeper commits: ${drift.etckeeper.timeline?.length ?? 0}`);
    if (drift.etckeeper?.uncommitted?.hasUncommitted) {
      console.log(`  ${warning}etckeeper uncommitted: ${drift.etckeeper.uncommitted.total} file(s)${reset}`);
    }
  }
  const perf = snap.perf as { pmu?: { metrics?: { ipc?: number } }; thp?: { hints?: string[] } } | undefined;
  if (perf) {
    console.log(`\n${bold}Performance counters${reset}`);
    if (perf.pmu?.metrics?.ipc != null) console.log(`  IPC: ${perf.pmu.metrics.ipc.toFixed(2)}`);
    for (const hint of (perf.thp?.hints ?? []).slice(0, 2)) console.log(`  ${dim}${hint}${reset}`);
  }
  const timers = snap.timers as { conflicts?: Array<{ units: string[]; reason?: string }> } | undefined;
  if (timers?.conflicts?.length) {
    console.log(`\n${bold}Timer conflicts${reset}`);
    for (const c of timers.conflicts.slice(0, 3)) {
      console.log(`  ${warning}${c.units.join(', ')} — ${c.reason}${reset}`);
    }
  }
}
