// Render helpers for System Intelligence screen.

type Theme = { bold: string; dim: string; reset: string; warning: string };
type Host = { theme: Theme };

export function printIntelligencePanels(host: Host, snapshot: Record<string, unknown> | null): void {
  if (!snapshot) return;
  printCpuThermal(host, snapshot.cpuThermal as Record<string, unknown> | undefined);
  printNetwork(host, snapshot.network as Record<string, unknown> | undefined);
  printMemory(host, snapshot.memory as Record<string, unknown> | undefined);
  printBoot(host, snapshot.boot as Record<string, unknown> | undefined);
  printStorage(host, snapshot.storage as Record<string, unknown> | undefined);
}

function printCpuThermal(host: Host, cpu: Record<string, unknown> | undefined): void {
  if (!cpu) return;
  const { bold, reset } = host.theme;
  const temp = cpu.tempC as number | undefined;
  const headroom = (cpu.headroom as { headroomC?: number } | undefined)?.headroomC;
  console.log(`${bold}CPU / Thermal${reset}`);
  console.log(`  ${temp?.toFixed?.(1) ?? '—'}°C · headroom ${headroom?.toFixed?.(1) ?? '—'}°C`);
  const throttle = cpu.throttle as { throttling?: boolean; reason?: string } | undefined;
  if (throttle?.throttling) {
    console.log(`  ${host.theme.warning}⚠ throttling: ${throttle.reason ?? 'yes'}${reset}`);
  }
  const governor = cpu.governor as { current?: string; recommended?: string } | undefined;
  const epp = cpu.epp as { current?: string; recommended?: string } | undefined;
  console.log(`  governor ${governor?.current ?? '—'} → ${governor?.recommended ?? '—'}`);
  console.log(`  EPP ${epp?.current ?? '—'} (recommended ${epp?.recommended ?? '—'})`);
}

function printNetwork(host: Host, net: Record<string, unknown> | undefined): void {
  if (!net) return;
  const { bold, reset } = host.theme;
  console.log(`\n${bold}Network${reset}`);
  const rtt = net.gatewayRttMs as number | undefined;
  console.log(`  gateway ${net.gateway ?? '—'}${rtt != null ? ` · ${rtt.toFixed(1)}ms` : ''}`);
  const wifi = net.wifi as { signalDbm?: number; iface?: string } | undefined;
  if (wifi?.signalDbm != null) console.log(`  wifi ${wifi.iface}: ${wifi.signalDbm} dBm`);
  for (const row of ((net.dns as { ranked?: Array<{ label?: string; ok?: boolean; latencyMs?: number }> } | undefined)?.ranked ?? []).slice(0, 3)) {
    console.log(`  dns ${row.label}: ${row.ok ? `${row.latencyMs?.toFixed?.(0)}ms` : 'failed'}`);
  }
  for (const hint of ((net.bottleneck as { hints?: string[] } | undefined)?.hints ?? []).slice(0, 2)) {
    console.log(`  bottleneck: ${hint}`);
  }
}

function printMemory(host: Host, mem: Record<string, unknown> | undefined): void {
  if (!mem) return;
  const { bold, reset } = host.theme;
  console.log(`\n${bold}Memory / zram${reset}`);
  if ((mem.zswap as { conflict?: boolean } | undefined)?.conflict) {
    console.log(`  ${host.theme.warning}⚠ zswap + zram conflict detected${reset}`);
  }
  const pressure = mem.pressure as { level?: string; some10?: number; full10?: number } | undefined;
  if (pressure?.level && pressure.level !== 'ok') {
    console.log(`  PSI: ${pressure.level} (some ${pressure.some10 ?? '—'}, full ${pressure.full10 ?? '—'})`);
  }
  for (const dev of (mem.zramDevices as Array<{ name?: string; algorithm?: string; compRatio?: number; memorySavedBytes?: number }> | undefined) ?? []) {
    console.log(`  ${dev.name} ${dev.algorithm} ratio=${dev.compRatio?.toFixed?.(2) ?? '—'} saved=${dev.memorySavedBytes ?? 0}B`);
  }
  const vm = mem.vm as { zramTuning?: { issues?: unknown[] }; swappiness?: number; pageCluster?: number } | undefined;
  if (vm?.zramTuning?.issues?.length) {
    console.log(`  VM tuning: ${vm.swappiness}/${vm.pageCluster} (recommended 180/0)`);
  }
}

function printBoot(host: Host, boot: Record<string, unknown> | undefined): void {
  if (!boot?.available) return;
  const { bold, reset } = host.theme;
  const timing = (boot.snapshot as { timing?: { totalSec?: number; userspaceSec?: number } } | undefined)?.timing;
  console.log(`\n${bold}Boot${reset}`);
  console.log(`  total ${timing?.totalSec?.toFixed?.(1) ?? '—'}s · userspace ${timing?.userspaceSec?.toFixed?.(1) ?? '—'}s`);
  const regressions = (boot.diff as { regressions?: Array<{ unit?: string; deltaSec?: number }> } | undefined)?.regressions;
  if (regressions?.length) {
    const top = regressions[0];
    console.log(`  regression: ${top.unit} +${top.deltaSec?.toFixed?.(1) ?? '—'}s`);
  }
  for (const opt of ((boot.optimizations as Array<{ unit?: string; reason?: string }> | undefined) ?? []).slice(0, 3)) {
    console.log(`  tip: ${opt.unit} — ${opt.reason}`);
  }
  const plot = boot.plot as { path?: string } | undefined;
  if (plot?.path) console.log(`  plot: ${plot.path}`);
}

function printStorage(host: Host, storage: Record<string, unknown> | undefined): void {
  if (!storage) return;
  const { bold, reset } = host.theme;
  console.log(`\n${bold}Storage / I/O${reset}`);
  const fstrim = storage.fstrim as { healthy?: boolean } | undefined;
  console.log(`  fstrim.timer: ${fstrim?.healthy ? 'active' : 'inactive'}`);
  for (const dev of ((storage.suboptimalSchedulers as Array<{
    name?: string; scheduler?: string; recommendation?: { suggested?: string }; deviceClass?: string;
  }> | undefined) ?? []).slice(0, 3)) {
    console.log(`  ${dev.name}: ${dev.scheduler} → ${dev.recommendation?.suggested} (${dev.deviceClass})`);
  }
  for (const sample of ((storage.ioLatency as Array<{
    device?: string; utilPercent?: number; avgQueueLatencyMs?: number;
  }> | undefined) ?? []).slice(0, 3)) {
    console.log(`  ${sample.device}: util ${sample.utilPercent?.toFixed?.(1) ?? '—'}% q-lat ${sample.avgQueueLatencyMs?.toFixed?.(2) ?? '—'}ms`);
  }
}
