// Codex panel sections: network, Linux surface/wide, crashes/plugins.
import { statusColor } from './codex-panels-core.js';

type Theme = {
  bold: string; dim: string; reset: string; warning: string; danger: string; success: string;
};

export function printNetworkServices(theme: Theme, snap: Record<string, unknown>): void {
  const { bold, dim, reset, warning } = theme;
  const network = snap.network as {
    bonds?: unknown[]; bondEvents?: unknown[];
    sockets?: { pressure?: { closeWait?: number } };
    listeners?: Array<{ port?: number; comm?: string }>;
    dns?: { recommendations?: string[] };
  } | undefined;
  if (network) {
    console.log(`\n${bold}Network${reset}`);
    console.log(`  bonds: ${network.bonds?.length ?? 0} · bond journal events: ${network.bondEvents?.length ?? 0}`);
    const cw = network.sockets?.pressure?.closeWait ?? 0;
    if (cw > 0) console.log(`  ${warning}CLOSE_WAIT sockets: ${cw}${reset}`);
    const listener = network.listeners?.[0];
    if (listener) console.log(`  listener example: :${listener.port} ${listener.comm ?? 'unknown'}`);
    const dnsRec = network.dns?.recommendations?.[0];
    if (dnsRec) console.log(`  ${dim}DNS: ${dnsRec}${reset}`);
  }
  const graph = snap.serviceGraph as { unitCount?: number; issues?: unknown[]; treeAscii?: string[] } | undefined;
  if (graph) {
    console.log(`\n${bold}Service graph${reset}`);
    console.log(`  units: ${graph.unitCount ?? 0} · issues: ${graph.issues?.length ?? 0}`);
    for (const line of (graph.treeAscii ?? []).slice(0, 4)) console.log(`  ${dim}${line}${reset}`);
  }
  const thermal = snap.thermal as {
    stuckCores?: unknown[]; throttle?: { throttled?: boolean };
    lastCorrelation?: { narrative?: string; journalHits?: unknown[] };
  } | undefined;
  if (thermal) {
    console.log(`\n${bold}Thermal${reset}`);
    console.log(`  stuck cores: ${thermal.stuckCores?.length ?? 0} · throttle: ${thermal.throttle?.throttled ? 'yes' : 'no'}`);
    if (thermal.lastCorrelation?.narrative) console.log(`  ${dim}${thermal.lastCorrelation.narrative}${reset}`);
    if (thermal.lastCorrelation?.journalHits?.length) {
      console.log(`  journal hits in window: ${thermal.lastCorrelation.journalHits.length}`);
    }
  }
}

export function printLinuxSurface(theme: Theme, ls: Record<string, unknown> | undefined): void {
  if (!ls || ls.error) return;
  const { bold, dim, reset, warning, danger, success } = theme;
  console.log(`\n${bold}Linux surface${reset}`);
  const mac = ls.mac as { framework?: { label?: string } } | undefined;
  const selinux = ls.selinux as { enforcing?: string; fixes?: Array<{ title?: string; confidence?: number }> } | undefined;
  console.log(`  MAC: ${mac?.framework?.label ?? '—'} · SELinux: ${selinux?.enforcing ?? '—'}`);
  if (selinux?.fixes?.length) {
    const f = selinux.fixes[0];
    console.log(`  ${dim}SELinux fix: ${f.title} (${Math.round((f.confidence ?? 0) * 100)}%)${reset}`);
  }
  const audio = ls.audio as { available?: boolean; xruns?: { total?: number }; config?: { quantum?: string } } | undefined;
  if (audio?.available) {
    console.log(`  PipeWire xruns: ${audio.xruns?.total ?? 0} · quantum: ${audio.config?.quantum ?? '—'}`);
  }
  const storage = ls.storageHealth as { risk?: { level?: string; score?: number } } | undefined;
  if (storage?.risk) {
    const color = statusColor(storage.risk.level, theme, success);
    console.log(`  Storage risk: ${color}${storage.risk.score}${reset}`);
  }
  const sleep = ls.sleep as { validation?: { level?: string; issues?: string[] } } | undefined;
  if (sleep?.validation && sleep.validation.level !== 'ok') {
    console.log(`  ${warning}Sleep issues: ${(sleep.validation.issues ?? []).join('; ')}${reset}`);
  }
  const fw = ls.firmwareReadiness as { readiness?: { ready?: boolean; blockers?: string[] } } | undefined;
  if (fw?.readiness && !fw.readiness.ready) {
    console.log(`  ${warning}Firmware not ready: ${(fw.readiness.blockers ?? []).join('; ')}${reset}`);
  }
  const fan = ls.fanThermal as { anomalies?: Array<{ message?: string }> } | undefined;
  if (fan?.anomalies?.length) {
    console.log(`  ${warning}Thermal: ${fan.anomalies[0].message}${reset}`);
  }
  const virt = ls.virtualization as { available?: boolean; vms?: unknown[]; hugepages?: { availableMb?: number } } | undefined;
  if (virt?.available) {
    console.log(`  VMs: ${virt.vms?.length ?? 0} · hugepages: ${virt.hugepages?.availableMb ?? '—'} MB`);
  }
  void danger;
}

export function printLinuxWide(theme: Theme, lw: Record<string, unknown> | undefined): void {
  if (!lw || lw.error) return;
  const { bold, reset } = theme;
  console.log(`\n${bold}Linux-wide subsystems${reset} (${lw.featureCount ?? 0} features)`);
  const mem = (lw.subsystems as { memory?: Record<string, unknown> } | undefined)?.memory;
  if (mem) {
    const oom = mem.oomDashboard as { topKillCandidates?: unknown[] } | undefined;
    const timeline = mem.oomTimeline as { total?: number } | undefined;
    const sw = mem.swappiness as { current?: number; recommended?: number; workload?: string } | undefined;
    console.log(`  OOM candidates: ${oom?.topKillCandidates?.length ?? 0} · kills: ${timeline?.total ?? 0}`);
    console.log(`  Swappiness ${sw?.current ?? '—'} → ${sw?.recommended ?? '—'} (${sw?.workload ?? ''})`);
  }
  const gpu = (lw.subsystems as { gpu?: { overview?: { count?: number } } } | undefined)?.gpu;
  if (gpu?.overview?.count) console.log(`  GPUs: ${gpu.overview.count}`);
  const timeSync = (lw.subsystems as { timeSync?: { report?: { level?: string; offsetMs?: number } } } | undefined)?.timeSync;
  if (timeSync?.report) {
    console.log(`  Clock: ${timeSync.report.level} · offset ${timeSync.report.offsetMs?.toFixed?.(1) ?? '—'} ms`);
  }
}

export function printCrashesPlugins(theme: Theme, snap: Record<string, unknown>): void {
  const { bold, dim, reset, danger } = theme;
  const pred = (snap.selfImprovement as { samplePrediction?: { available?: boolean; note?: string } } | undefined)?.samplePrediction;
  if (pred?.available) {
    console.log(`\n${bold}Impact prediction${reset}`);
    console.log(`  ${dim}${pred.note ?? 'samples available'}${reset}`);
  }
  const crashes = snap.crashes as {
    entries?: Array<{ actions?: Array<{ label?: string }>; summary?: string; signature?: string; count?: number }>;
    timeline?: unknown[];
    oopsMatch?: { matched?: boolean; pattern?: { description?: string }; recommendation?: string };
  } | undefined;
  if (crashes) {
    console.log(`\n${bold}Crashes${reset}`);
    console.log(`  signatures: ${crashes.entries?.length ?? crashes.timeline?.length ?? 0}`);
    if (crashes.oopsMatch?.matched) {
      const desc = crashes.oopsMatch.pattern?.description ?? crashes.oopsMatch.recommendation;
      console.log(`  ${danger}Kernel oops: ${desc}${reset}`);
    }
    for (const entry of (crashes.entries ?? []).slice(0, 2)) {
      const action = entry.actions?.[0]?.label;
      console.log(`  ${dim}${entry.summary ?? entry.signature} ×${entry.count ?? 1}${action ? ` → ${action}` : ''}${reset}`);
    }
  }
  const plugins = snap.plugins as { loaded?: unknown[]; installed?: unknown[] } | undefined;
  if (plugins) {
    console.log(`\n${bold}Plugins${reset}`);
    console.log(`  loaded: ${plugins.loaded?.length ?? 0} · installed: ${plugins.installed?.length ?? 0}`);
  }
  if (snap.bpftraceLibrary) {
    console.log(`\n${bold}bpftrace library${reset}: ${(snap.bpftraceLibrary as unknown[]).length} scripts`);
  }
  const shell = (snap.selfImprovement as { shellScript?: string } | undefined)?.shellScript;
  if (shell) {
    console.log(`\n${bold}Export${reset}`);
    console.log(`  shell script lines: ${shell.split('\n').length}`);
  }
}
