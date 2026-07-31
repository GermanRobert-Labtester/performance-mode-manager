// Named snapshot-screen runners (AMD + System Ops) share one module so the
// run-loop wiring is not duplicated across sibling files.
import amdService from '../../shared/monitoring/amd-service.js';
import systemOps from '../../shared/monitoring/system-ops-service.js';
import { printAmdSnapshot } from './amd-panels.js';
import { handleAmdAction } from './amd-actions.js';
import { printSystemOpsPanels, handleSystemOpsAction } from './systemops-panels.js';
import { runSnapshotActionLoop, type SnapshotLoopHost } from './snapshot-action-loop.js';

export async function runAmdScreen(host: SnapshotLoopHost): Promise<void> {
  await runSnapshotActionLoop(host, {
    title: '🔴 AMD CPU/APU/GPU',
    subtitle: 'RyzenAdj, amdgpu telemetry, P-State, ROCm, AGESA, firmware.',
    loadingLabel: 'Sampling AMD telemetry',
    errorLabel: 'AMD unavailable',
    fetchSnapshot: () => amdService.getAmdSnapshot(),
    printPanels: (theme, snapshot) => printAmdSnapshot({ ...theme, warning: theme.primary }, snapshot as Record<string, unknown> | null),
    commands:
      'Commands: g gaming · b battery · c compile · s scenario · p active|passive|guided · d auto|low|high DPM · t stress · r refresh · Enter back',
    handleAction: (h, answer, ctx) => handleAmdAction(h, answer, ctx),
  });
}

export async function runSystemOpsScreen(host: SnapshotLoopHost): Promise<void> {
  await runSnapshotActionLoop(host, {
    title: '⚙ System Administration',
    subtitle: 'Packages, systemd security, timers, cron, /etc/ config, desktop.',
    loadingLabel: 'Sampling system ops',
    errorLabel: 'System ops unavailable',
    fetchSnapshot: () => systemOps.getSystemOpsSnapshot(),
    printPanels: (theme, snapshot) => printSystemOpsPanels({ ...theme, warning: theme.primary }, snapshot as Record<string, unknown> | null),
    commands:
      'Commands: d dracut conf · i regen initrd · t kconfig benchmark · c etc · h# harden · m# cron · r refresh · Enter back',
    handleAction: (h, answer, ctx) => handleSystemOpsAction(h, answer, ctx),
  });
}
