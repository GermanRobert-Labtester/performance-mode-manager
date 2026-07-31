// Health panel body sections (alerts through SMART).
import { formatBytes } from '../../shared/format.js';

type Host = {
  theme: { bold: string; dim: string; reset: string };
  severityPrefix(level: string): string;
};

function printAlertsDnsJournal(host: Host, snap: Record<string, unknown>): void {
  const { bold, dim, reset } = host.theme;

  const alerts = snap.alerts as string[] | undefined;
  if (alerts?.length) {
    console.log(`${bold}Alerts${reset}`);
    for (const a of alerts.slice(0, 8)) console.log(`  ${host.severityPrefix('warning')} ${a}`);
  }

  const dns = snap.dns as { available?: boolean; slow?: boolean; hitRatePct?: number; upstreamCount?: number; suggestion?: string } | undefined;
  if (dns?.available) {
    console.log(`\n${bold}DNS cache${reset}`);
    console.log(`  ${host.severityPrefix(dns.slow ? 'warning' : 'healthy')} hit rate ${dns.hitRatePct?.toFixed?.(1) ?? '—'}% · upstream ${dns.upstreamCount ?? '—'}`);
    if (dns.suggestion) console.log(`  ${dim}${dns.suggestion}${reset}`);
  }

  const journal = snap.journal as { level?: string; human?: string; conf?: { systemMaxUse?: string } } | undefined;
  if (journal) {
    console.log(`\n${bold}Journal${reset}`);
    console.log(`  ${host.severityPrefix(journal.level ?? 'info')} ${journal.human ?? '—'} (SystemMaxUse=${journal.conf?.systemMaxUse ?? 'default'})`);
  }
}

function printUsbCoredumpSmart(host: Host, snap: Record<string, unknown>): void {
  const { bold, reset } = host.theme;

  const usb = snap.usb as { devices?: Array<{ sysfsName?: string; product?: string; label?: string }> } | undefined;
  if (usb?.devices?.length) {
    console.log(`\n${bold}USB autosuspend${reset}`);
    for (const u of usb.devices.slice(0, 6)) console.log(`  ${u.sysfsName} ${u.product ?? ''} · ${u.label}`);
  }

  const coredump = snap.coredump as { count?: number; bytes?: number } | undefined;
  if (coredump) {
    console.log(`\n${bold}Coredumps${reset}`);
    console.log(`  ${coredump.count} entries · ${coredump.bytes != null ? formatBytes(coredump.bytes) : '—'}`);
  }

  const smart = snap.smart as { devices?: Array<{ type?: string; percentageUsed?: number; health?: string; level?: string; device?: string }> } | undefined;
  if (smart?.devices?.length) {
    console.log(`\n${bold}Disk health${reset}`);
    for (const d of smart.devices.slice(0, 4)) {
      const extra = d.type === 'nvme' ? `wear ${d.percentageUsed ?? '—'}%` : `SMART ${d.health ?? '—'}`;
      console.log(`  ${host.severityPrefix(d.level ?? 'info')} ${d.device} ${extra}`);
    }
  }
}

export function printHealthBody(host: Host, snap: Record<string, unknown>): void {
  printAlertsDnsJournal(host, snap);
  printUsbCoredumpSmart(host, snap);
}

export function printHealthTail(host: Host, snap: Record<string, unknown>): void {
  const { bold, reset } = host.theme;

  const packages = snap.packages as { rows?: Array<{ bytes?: number; count?: number; category?: string }> } | undefined;
  if (packages?.rows?.length) {
    console.log(`\n${bold}Package caches${reset}`);
    for (const r of packages.rows) {
      const size = r.bytes != null ? formatBytes(r.bytes) : `${r.count ?? 0} items`;
      console.log(`  ${r.category}: ${size}`);
    }
  }

  const env = snap.environment as { waylandHints?: string[] } | undefined;
  if (env?.waylandHints?.length) {
    console.log(`\n${bold}Env hints${reset}`);
    for (const h of env.waylandHints) console.log(`  ${host.severityPrefix('suggestion')} ${h}`);
  }

  const locale = snap.locale as { issues?: string[] } | undefined;
  if (locale?.issues?.length) {
    console.log(`\n${bold}Locale/time${reset}`);
    for (const i of locale.issues) console.log(`  ${host.severityPrefix('warning')} ${i}`);
  }

  const timers = snap.timerGantt as { collisions?: unknown[]; rawCount?: number } | undefined;
  if (timers?.collisions?.length) {
    console.log(`\n${bold}Timer collisions${reset}`);
    console.log(`  ${timers.collisions.length} clusters among ${timers.rawCount} timers`);
  }

  const kernel = snap.kernelRing as { messages?: Array<{ match?: { title?: string } }> } | undefined;
  const matched = kernel?.messages?.filter(m => m.match) ?? [];
  if (matched.length) {
    console.log(`\n${bold}Kernel matches${reset}`);
    for (const m of matched.slice(0, 4)) console.log(`  ${host.severityPrefix('warning')} ${m.match!.title}`);
  }

  const deep = snap.deepMetrics as { bpftrace?: string; perf?: string; kpatch?: string } | undefined;
  if (deep) {
    console.log(`\n${bold}Deep tooling${reset}`);
    console.log(`  bpftrace=${deep.bpftrace} perf=${deep.perf} kpatch=${deep.kpatch}`);
  }
}
