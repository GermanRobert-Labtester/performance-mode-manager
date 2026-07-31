// Render helpers for Codex deep diagnostics.
import {
  printSensors,
  printClock,
  printResourceLimits,
  printDriftAndPerf,
} from './codex-panels-core.js';
import {
  printNetworkServices,
  printLinuxSurface,
  printLinuxWide,
  printCrashesPlugins,
} from './codex-panels-linux.js';

type Theme = {
  bold: string; dim: string; reset: string; warning: string; danger: string; success: string;
};

export function printCodexPanels(theme: Theme, snap: Record<string, unknown> | null): void {
  if (!snap) return;
  printSensors(theme, snap.sensors as Record<string, unknown> | undefined);
  printClock(theme, snap.clock as Record<string, unknown> | undefined);
  printResourceLimits(theme, snap.resourceLimits as Record<string, unknown> | undefined);
  printDriftAndPerf(theme, snap);
  printNetworkServices(theme, snap);
  printLinuxSurface(theme, snap.linuxSurface as Record<string, unknown> | undefined);
  printLinuxWide(theme, snap.linuxWide as Record<string, unknown> | undefined);
  printCrashesPlugins(theme, snap);
}

export async function handleCodexAction(
  host,
  choice: string,
  snap: Record<string, unknown> | null,
  saveBaseline?: () => Promise<{ saved: number }>,
): Promise<boolean> {
  if (choice === 'q' || choice === '') return false;
  const { bold, reset } = host.theme;
  if (choice === 'p') {
    const installed = (snap?.plugins as { installed?: Array<{ id?: string }> } | undefined)?.installed ?? [];
    const catalog = (snap?.plugins as { catalog?: Array<{ id?: string }> } | undefined)?.catalog ?? [];
    console.log(`\n${bold}Plugins${reset} — installed: ${installed.map(p => p.id).join(', ') || 'none'}`);
    console.log(`  catalog: ${catalog.slice(0, 5).map(p => p.id).join(', ') || 'offline'}`);
    await host.pause();
    return true;
  }
  if (choice === 't') {
    const scripts = (snap?.bpftraceLibrary as Array<{ id?: string; title?: string }> | undefined) ?? [];
    console.log(`\n${bold}bpftrace${reset} — ${scripts.length} scripts`);
    for (const s of scripts.slice(0, 8)) console.log(`  ${s.id}: ${s.title}`);
    await host.pause();
    return true;
  }
  if (choice === 'b' && saveBaseline) {
    try {
      const res = await saveBaseline();
      host.showSuccess(`Saved ${res.saved} sysctl values as baseline`);
    } catch (error) {
      host.showError(error.message);
    }
    await host.pause();
  }
  return true;
}
