// Render panels for the Advanced Tuning screen.
import { renderSparkline } from '../../shared/monitoring/advanced-tuning-intelligence.js';
import { padTo } from '../monitor-render.js';

const COL_NAME = 18;
const COL_MID = 28;

export function advancedRow(prefix: string, name: string, detail: string): string {
  return `  ${prefix} ${padTo(name, COL_NAME)} ${padTo(detail, COL_MID)}`;
}

type Theme = { bold: string; dim: string; reset: string };
type Host = { theme: Theme; severityPrefix(level: string): string };

export function printRealtime(host: Host, snapshot: { realtime?: { processes?: Array<{
  policyName?: string; recommendation?: { command?: string }; comm?: string; pid?: number;
}> } } | null): void {
  const { bold, dim, reset } = host.theme;
  if (snapshot?.realtime?.processes?.length) {
    console.log(`${bold}Realtime / audio${reset}`);
    for (const proc of snapshot.realtime.processes.slice(0, 6)) {
      const level = proc.policyName === 'SCHED_FIFO' ? 'healthy' : 'warning';
      const rec = proc.recommendation?.command ? ` → ${proc.recommendation.command}` : '';
      console.log(advancedRow(host.severityPrefix(level), `${proc.comm} (pid ${proc.pid})`, `${proc.policyName}${rec}`));
    }
    return;
  }
  if (snapshot) {
    console.log(`${bold}Realtime / audio${reset}`);
    console.log(`  ${dim}No PipeWire/JACK/DAW processes detected${reset}`);
  }
}

export function printThp(host: Host, snapshot: { thp?: {
  state?: { policy?: string; defragPolicy?: string };
  recommended?: { policy?: string; reason?: string };
} } | null): void {
  if (!snapshot?.thp?.state) return;
  const { bold, reset } = host.theme;
  const thp = snapshot.thp;
  const rec = thp.recommended ?? {};
  const level = thp.state.policy === rec.policy ? 'healthy' : 'warning';
  console.log(`\n${bold}Transparent Huge Pages${reset}`);
  console.log(advancedRow(host.severityPrefix(level), `policy ${thp.state.policy}`, `defrag ${thp.state.defragPolicy ?? '—'}`));
  console.log(`  recommended ${rec.policy ?? '—'} — ${rec.reason ?? ''}`);
}

export function printNuma(host: Host, snapshot: { numa?: {
  relevant?: boolean; nodes?: Array<{ line?: string }>;
} } | null): void {
  if (!snapshot?.numa) return;
  const { bold, reset } = host.theme;
  console.log(`\n${bold}NUMA${reset}`);
  if (!snapshot.numa.relevant) {
    console.log(`  ${host.severityPrefix('info')} single-node CPU — panel hidden on Barcelo-class APUs`);
    return;
  }
  for (const node of (snapshot.numa.nodes ?? []).slice(0, 4)) {
    console.log(`  ${padTo(String(node.line ?? ''), COL_NAME + COL_MID + 1)}`);
  }
}

export function printModules(host: Host, snapshot: { modules?: {
  suggestions?: Array<{ module?: string; grubParam?: string }>;
} } | null): void {
  if (!snapshot?.modules?.suggestions?.length) return;
  const { bold, reset } = host.theme;
  console.log(`\n${bold}Module blacklist hints${reset}`);
  for (const row of snapshot.modules.suggestions.slice(0, 5)) {
    console.log(advancedRow(host.severityPrefix('suggestion'), String(row.module ?? ''), String(row.grubParam ?? '')));
  }
}

export function printBlockIo(host: Host, snapshot: { blockIo?: {
  latency?: Array<{ avgQueueLatencyMs?: number }>;
  devices?: Array<{ name?: string; class?: string; scheduler?: string; recommendation?: { scheduler?: string } }>;
} } | null): void {
  if (!snapshot?.blockIo?.devices?.length) return;
  const { bold, reset } = host.theme;
  console.log(`\n${bold}Block I/O${reset}`);
  const spark = renderSparkline(
    (snapshot.blockIo.latency ?? []).map(s => s.avgQueueLatencyMs).filter(Number.isFinite) as number[],
    28,
  );
  if (spark.trim()) console.log(`  q-lat ${spark}`);
  for (const dev of snapshot.blockIo.devices.slice(0, 4)) {
    const rec = dev.recommendation;
    console.log(advancedRow(' ', `${dev.name} (${dev.class})`, `sched=${dev.scheduler ?? '—'} → ${rec?.scheduler ?? '—'}`));
  }
}

export function printTcp(host: Host, snapshot: { tcp?: {
  current?: string; recommended?: string; note?: string;
  ranked?: Array<{ algorithm?: string; rttMs?: number; throughputMbps?: number }>;
} } | null): void {
  if (!snapshot?.tcp) return;
  const { bold, dim, reset } = host.theme;
  console.log(`\n${bold}TCP congestion${reset}`);
  console.log(`  active ${snapshot.tcp.current ?? '—'}`);
  for (const row of (snapshot.tcp.ranked ?? []).slice(0, 4)) {
    const level = row.algorithm === snapshot.tcp.recommended ? 'healthy' : 'info';
    console.log(advancedRow(
      host.severityPrefix(level),
      String(row.algorithm ?? ''),
      `RTT ${row.rttMs?.toFixed?.(1) ?? '—'}ms ~${row.throughputMbps ?? '—'} Mbps`,
    ));
  }
  if (snapshot.tcp.note) console.log(`  ${dim}${snapshot.tcp.note}${reset}`);
}

export function printRpsTieredHz(host: Host, snapshot: {
  rps?: { interfaces?: Array<{ iface?: string; recommendation?: { note?: string } }> };
  tiered?: { hints?: Array<{ tech?: string; note?: string }> };
  kernelHz?: { recommendation?: string; hz?: number; nohzFull?: boolean };
} | null): void {
  const { bold, reset } = host.theme;
  if (snapshot?.rps?.interfaces?.length) {
    console.log(`\n${bold}RPS / IRQ hints${reset}`);
    for (const iface of snapshot.rps.interfaces.slice(0, 3)) {
      console.log(advancedRow(' ', String(iface.iface ?? ''), String(iface.recommendation?.note ?? '')));
    }
  }
  if (snapshot?.tiered?.hints?.length) {
    console.log(`\n${bold}Tiered storage${reset}`);
    for (const hint of snapshot.tiered.hints) {
      console.log(advancedRow(' ', String(hint.tech ?? ''), String(hint.note ?? '')));
    }
  }
  if (snapshot?.kernelHz) {
    const hz = snapshot.kernelHz;
    const level = hz.recommendation === 'desktop' ? 'healthy' : 'info';
    console.log(`\n${bold}Kernel HZ${reset}`);
    console.log(advancedRow(
      host.severityPrefix(level),
      `CONFIG_HZ ≈ ${hz.hz ?? 'unknown'}`,
      `nohz_full ${hz.nohzFull ? 'on' : 'off'}`,
    ));
  }
}

export function printAdvancedPanels(host: Host, snapshot: unknown): void {
  const snap = snapshot as Parameters<typeof printRealtime>[1];
  printRealtime(host, snap);
  printThp(host, snap as Parameters<typeof printThp>[1]);
  printNuma(host, snap as Parameters<typeof printNuma>[1]);
  printModules(host, snap as Parameters<typeof printModules>[1]);
  printBlockIo(host, snap as Parameters<typeof printBlockIo>[1]);
  printTcp(host, snap as Parameters<typeof printTcp>[1]);
  printRpsTieredHz(host, snap as Parameters<typeof printRpsTieredHz>[1]);
}
