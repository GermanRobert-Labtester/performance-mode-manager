// Render helpers for System Ops screen.
import { printSystemOpsTail } from './systemops-panels-tail.js';

type Theme = { bold: string; dim: string; reset: string; warning: string };

export function printSystemOpsPanels(theme: Theme, snapshot: Record<string, unknown> | null): {
  security: Array<{ unit: string; exposure?: number; predicate?: string }>;
  cron: Array<{ id?: string; schedule?: string; command: string }>;
} {
  const { bold, reset, warning } = theme;
  const pred = (snapshot?.packages as { prediction?: {
    packageCount?: number; estimatedBootDeltaSec?: number; warnings?: string[];
  } } | undefined)?.prediction;
  console.log(`${bold}Package boot impact${reset}`);
  console.log(`  pending ${pred?.packageCount ?? 0} · Δboot ~${pred?.estimatedBootDeltaSec?.toFixed?.(1) ?? '—'}s`);
  for (const w of (pred?.warnings ?? []).slice(0, 3)) console.log(`  ${warning}${w}${reset}`);

  const security = ((snapshot?.systemd as {
    security?: { services?: Array<{ unit: string; exposure?: number; predicate?: string }> };
  } | undefined)?.security?.services ?? []);
  console.log(`\n${bold}Security audit${reset} (top exposure)`);
  for (const s of security.slice(0, 8)) {
    console.log(`  ${s.unit.padEnd(32)} ${String(s.exposure).padStart(4)} ${s.predicate}`);
  }
  const mac = (snapshot?.systemd as {
    mac?: { mac?: { mac?: string }; hardeningNote?: string };
  } | undefined)?.mac;
  console.log(`  MAC: ${mac?.mac?.mac ?? 'none'} — ${(mac?.hardeningNote ?? '').slice(0, 70)}`);

  const timers = ((snapshot?.systemd as {
    timers?: { optimization?: { collisions?: Array<{ slot?: string; units: string[] }> } };
  } | undefined)?.timers?.optimization?.collisions ?? []);
  if (timers.length) {
    console.log(`\n${bold}Timer collisions${reset}`);
    timers.slice(0, 3).forEach(c => console.log(`  ${c.slot}: ${c.units.join(', ')}`));
  }

  const cron = ((snapshot?.cron as {
    entries?: Array<{ id?: string; schedule?: string; command: string }>;
  } | undefined)?.entries ?? []);
  if (cron.length) {
    console.log(`\n${bold}Cron entries${reset} (${cron.length})`);
    cron.slice(0, 5).forEach((c, idx) => console.log(`  ${idx + 1}. ${c.schedule} ${c.command.slice(0, 40)}`));
  }

  printSystemOpsTail(theme, snapshot);
  return { security, cron };
}

export { handleSystemOpsAction } from './systemops-actions.js';
