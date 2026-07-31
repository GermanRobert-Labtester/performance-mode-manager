// Stability panel body sections.
type Host = {
  theme: { bold: string; dim: string; reset: string };
  severityPrefix(level: string): string;
};

function printAlertsWatchdog(host: Host, snap: Record<string, unknown>): void {
  const { bold, reset } = host.theme;

  const alerts = snap.alerts as string[] | undefined;
  if (alerts?.length) {
    console.log(`${bold}Alerts${reset}`);
    for (const a of alerts.slice(0, 6)) console.log(`  ${host.severityPrefix('warning')} ${a}`);
  }

  const watchdog = snap.watchdog as {
    values?: Array<{ key?: string; current?: unknown }>;
    recommendations?: Array<{ key?: string; recommended?: unknown }>;
    hardware?: { devWatchdog?: boolean; sp5100Loaded?: boolean };
  } | undefined;
  if (watchdog) {
    console.log(`\n${bold}Watchdog${reset}`);
    for (const v of watchdog.values ?? []) {
      const rec = watchdog.recommendations?.find(r => r.key === v.key);
      const mark = rec && v.current !== rec.recommended ? 'warning' : 'healthy';
      console.log(`  ${host.severityPrefix(mark)} ${v.key}=${v.current ?? '—'}${rec ? ` → ${rec.recommended}` : ''}`);
    }
    const hw = watchdog.hardware ?? {};
    console.log(`  /dev/watchdog ${hw.devWatchdog ? 'yes' : 'no'} · sp5100_tco ${hw.sp5100Loaded ? 'loaded' : 'no'}`);
  }
}

function printOomHung(host: Host, snap: Record<string, unknown>): void {
  const { bold, reset } = host.theme;

  const oom = snap.oom as { psi?: { level?: string }; events?: Array<{ comm?: string; pid?: number }> } | undefined;
  if (oom) {
    console.log(`\n${bold}OOM${reset} PSI=${oom.psi?.level ?? '—'} · ${oom.events?.length ?? 0} kills (30d)`);
    for (const e of (oom.events ?? []).slice(0, 4)) console.log(`  ${e.comm} pid ${e.pid}`);
  }

  const hung = snap.hung as { tasks?: Array<{ comm?: string; pid?: number; seconds?: number }> } | undefined;
  if (hung?.tasks?.length) {
    console.log(`\n${bold}Hung tasks${reset}`);
    for (const t of hung.tasks.slice(0, 4)) {
      console.log(`  ${host.severityPrefix('critical')} ${t.comm} pid ${t.pid} · ${t.seconds}s`);
    }
  }
}

export function printStabilityBody(host: Host, snap: Record<string, unknown>): void {
  printAlertsWatchdog(host, snap);
  printOomHung(host, snap);
}

export function printStabilityTail(host: Host, snap: Record<string, unknown>): void {
  const { bold, reset } = host.theme;

  const scheduler = snap.scheduler as { scheduler?: string; tunables?: Array<{ key?: string; current?: unknown }> } | undefined;
  if (scheduler) {
    console.log(`\n${bold}Scheduler${reset} (${scheduler.scheduler})`);
    for (const tu of (scheduler.tunables ?? []).slice(0, 4)) console.log(`  ${tu.key}=${tu.current ?? '—'}`);
  }

  const priorities = snap.priorities as { audited?: Array<{ mismatch?: boolean; name?: string; nice?: number; rule?: { label?: string } }> } | undefined;
  const mm = priorities?.audited?.filter(r => r.mismatch).slice(0, 4) ?? [];
  if (mm.length) {
    console.log(`\n${bold}Priority mismatches${reset}`);
    for (const r of mm) console.log(`  ${r.name} nice=${r.nice} → rule ${r.rule?.label}`);
  }

  const cstates = snap.cstates as { states?: Array<{ name?: string; residencyPct?: number }> } | undefined;
  if (cstates?.states?.length) {
    console.log(`\n${bold}C-states${reset}`);
    for (const s of cstates.states.slice(0, 4)) console.log(`  ${s.name} ${s.residencyPct?.toFixed?.(1) ?? '—'}%`);
  }

  const power = snap.power as { conflicts?: Array<{ a?: string; b?: string }> } | undefined;
  if (power?.conflicts?.length) {
    console.log(`\n${bold}Power conflicts${reset}`);
    for (const c of power.conflicts) console.log(`  ${c.a} + ${c.b}`);
  }
}
