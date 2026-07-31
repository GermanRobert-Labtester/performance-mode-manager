// Render panels for the Firmware screen.
import { buildProgressView, formatProgressBar } from '../../shared/ui/progress.js';
import {
  printFwupdDevices,
  printPoliciesOemNvidia,
  printDockValidationStaging,
} from './firmware-panels-body.js';

type Theme = { bold: string; dim: string; reset: string; warning: string };

export function printFirmwareProgress(progressStarted: number): void {
  const progress = buildProgressView({
    description: 'Firmware snapshot',
    step: 3,
    totalSteps: 3,
    startedAt: progressStarted,
  });
  console.log(`  ${formatProgressBar(progress.fraction, 20)} ${progress.stepLabel ?? ''}`);
}

export function printFirmwareSnapshot(theme: Theme, snapshot: Record<string, unknown> | null): {
  updates: Array<{ id?: string; updateName?: string; name?: string; updateVersion?: string; policy?: { action?: string } }>;
} {
  const updates = printFwupdDevices(theme, snapshot);
  printPoliciesOemNvidia(theme, snapshot);
  printDockValidationStaging(theme, snapshot);
  printPlatformBlock(theme, snapshot?.platform as Record<string, unknown> | undefined);
  return { updates };
}

function printPlatformBlock(theme: Theme, platform: Record<string, unknown> | undefined): void {
  const { bold, reset, warning } = theme;
  const bat = (platform?.battery as { supplies?: Array<{ capacityPercent?: number; conservationMode?: string }> } | undefined)?.supplies?.[0];
  console.log(`\n${bold}Platform${reset}`);
  console.log(`  battery ${bat?.capacityPercent ?? '—'}% · conservation ${bat?.conservationMode ?? '—'}`);
  const adaptive = platform?.adaptive as { headroom?: { headroomC?: number }; ryzenadjError?: string } | undefined;
  console.log(`  thermal headroom ${adaptive?.headroom?.headroomC?.toFixed?.(1) ?? '—'}°C`);
  if (adaptive?.ryzenadjError) console.log(`  ${warning}${adaptive.ryzenadjError}${reset}`);

  const hybrid = platform?.hybrid as { hybridCapable?: boolean; primeOffload?: string } | undefined;
  if (hybrid?.hybridCapable) {
    console.log(`  hybrid AMD+NVIDIA · PRIME ${hybrid.primeOffload ?? 'default'}`);
  }
  const psu = platform?.psu as { totalW?: number; loadPct?: number; efficiencyBand?: string } | undefined;
  if (psu?.totalW != null) {
    console.log(`  PSU est. ${psu.totalW.toFixed(0)} W (${psu.loadPct?.toFixed?.(0) ?? '—'}% · ${psu.efficiencyBand})`);
  }
  const pci = platform?.pci as { links?: Array<{ degraded?: boolean; slot?: string; currentWidth?: number }> } | undefined;
  const degraded = (pci?.links ?? []).filter(l => l.degraded);
  if (pci?.links?.length) {
    console.log(`  PCIe ${pci.links.map(l => `${l.slot} x${l.currentWidth ?? '?'}`).join(', ')}`);
    if (degraded.length) console.log(`  ${warning}PCIe lane degradation: ${degraded.map(l => l.slot).join(', ')}${reset}`);
  }
  const fans = (platform?.fans as { fans?: Array<{ name?: string; fan?: string; rpm?: number }> } | undefined)?.fans ?? [];
  if (fans.length) {
    console.log(`  fans ${fans.slice(0, 3).map(f => `${f.name}#${f.fan} ${f.rpm}rpm`).join(' · ')}`);
  }
}
