// Body sections for PSI panels.
import { buildSparklineSeries } from '../../shared/monitoring/psi-intelligence.js';
import { renderSparkline } from '../../shared/monitoring/advanced-tuning-intelligence.js';

const PSI_RESOURCES = ['cpu', 'memory', 'io'] as const;

type Host = {
  theme: { bold: string; dim: string; reset: string };
  severityPrefix(level: string): string;
};

function resourceMark(level: string | undefined): string {
  if (level === 'critical') return 'critical';
  if (level === 'warning') return 'warning';
  return 'healthy';
}

export function printPsiLive(host: Host, snap: Record<string, unknown>): void {
  const { bold, reset } = host.theme;
  const sys = snap.system as Record<string, {
    level?: string; some?: { avg10?: number }; full?: { avg10?: number };
  }> | undefined;
  if (!sys) return;
  console.log(`${bold}Live${reset} bottleneck=${(sys as { bottleneck?: string }).bottleneck ?? 'none'}`);
  for (const res of PSI_RESOURCES) {
    const row = sys[res];
    const series = buildSparklineSeries((snap.history as unknown[]) ?? [], res, 'some', 'avg10', 32);
    console.log(`  ${host.severityPrefix(resourceMark(row?.level))} ${res} some=${row?.some?.avg10?.toFixed?.(2) ?? '—'}% full=${row?.full?.avg10?.toFixed?.(2) ?? '—'}% ${renderSparkline(series, 20)}`);
  }
}

export function printPsiSlicesFlatpak(host: Host, snap: Record<string, unknown>): void {
  const { bold, reset } = host.theme;
  const slices = snap.slices as Array<{
    level?: string; label?: string; memory?: { some?: { avg10?: number } };
  }> | undefined;
  if (slices?.length) {
    console.log(`\n${bold}Slices${reset}`);
    for (const s of slices) {
      console.log(`  ${host.severityPrefix(s.level ?? 'info')} ${s.label} mem some ${s.memory?.some?.avg10?.toFixed?.(2) ?? '—'}%`);
    }
  }

  const flatpak = snap.flatpak as Array<{ appId?: string; name?: string; peakAvg10?: number }> | undefined;
  if (flatpak?.length) {
    console.log(`\n${bold}Flatpak${reset}`);
    for (const a of flatpak.slice(0, 5)) {
      console.log(`  ${a.appId ?? a.name} peak ${a.peakAvg10?.toFixed?.(2) ?? '—'}%`);
    }
  }
}

export function printPsiAnomaliesKernel(host: Host, snap: Record<string, unknown>): void {
  const { bold, reset } = host.theme;
  const anomalies = snap.anomalies as Array<{
    severity?: string; resource?: string; metric?: string; current?: number;
  }> | undefined;
  if (anomalies?.length) {
    console.log(`\n${bold}Anomalies${reset}`);
    for (const a of anomalies.slice(0, 4)) {
      console.log(`  ${host.severityPrefix(a.severity ?? 'info')} ${a.resource} ${a.metric} ${a.current?.toFixed?.(1) ?? '—'}%`);
    }
  }

  const kernel = snap.kernelCorrelation as Array<{ kind?: string; message: string }> | undefined;
  if (kernel?.length) {
    console.log(`\n${bold}Kernel correlation${reset}`);
    for (const e of kernel.slice(0, 4)) console.log(`  [${e.kind}] ${e.message.slice(0, 80)}`);
  }

  const snapshots = snap.snapshots as Array<{ capturedAt: string; topMemory?: Array<{ name?: string }> }> | undefined;
  if (snapshots?.length) {
    console.log(`\n${bold}Snapshots${reset}`);
    for (const s of snapshots.slice(0, 2)) {
      console.log(`  ${new Date(s.capturedAt).toLocaleString()} top mem: ${s.topMemory?.[0]?.name ?? '—'}`);
    }
  }
}
