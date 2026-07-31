// TUI screen mixin: power
import monitor from '../../shared/monitoring/monitor-service.js';
import { powertop, isRunningAsRoot } from '../../shared/monitoring/powertop-service.js';
import { runSnapshotActionLoop, type SnapshotLoopHost } from './snapshot-action-loop.js';

type PowerEntry = {
  name?: string;
  cpuPercent: number;
  estCpuPowerW: number;
  gpuPercent: number;
  estGpuPowerW?: number | null;
};

type PowerSnapshot = {
  entries: PowerEntry[];
  powertopEstimates: { available: boolean; byName: Record<string, number> };
};

function formatPowerRow(
  entry: PowerEntry,
  idx: number,
  theme: SnapshotLoopHost['theme'],
  powertopEstimates: PowerSnapshot['powertopEstimates'],
): string {
  const { dim, reset } = theme;
  const gpuLabel = entry.estGpuPowerW == null ? 'n/a' : `${entry.estGpuPowerW.toFixed(1)}W`;
  const powertopWatts = powertopEstimates.available
    ? powertopEstimates.byName[entry.name?.toLowerCase() ?? '']
    : undefined;
  const powertopLabel = powertopWatts != null
    ? ` ${dim}(powertop: ${powertopWatts.toFixed(2)}W)${reset}`
    : '';
  return (
    `${String(idx + 1).padStart(2)}. ${(entry.name ?? '').substring(0, 20).padEnd(20)} ` +
    `${dim}CPU${reset} ${entry.cpuPercent.toFixed(1).padStart(5)}%  ` +
    `${dim}Est.${reset} ${entry.estCpuPowerW.toFixed(1)}W  ` +
    `${dim}GPU${reset} ${entry.gpuPercent.toFixed(1).padStart(5)}%  ` +
    `${dim}Est.${reset} ${gpuLabel}${powertopLabel}`
  );
}

async function samplePower(): Promise<PowerSnapshot> {
  const entries = await monitor.getProcessPower();
  let powertopEstimates = { available: false, byName: {} as Record<string, number> };
  if (isRunningAsRoot()) {
    await powertop.refresh();
    powertopEstimates = powertop.getProcessEstimates();
  }
  return { entries, powertopEstimates };
}

function printPowerPanels(theme: SnapshotLoopHost['theme'], snapshot: unknown): null {
  const { dim, reset } = theme;
  const data = (snapshot ?? { entries: [], powertopEstimates: { available: false, byName: {} } }) as PowerSnapshot;
  if (data.entries.length === 0) {
    console.log(`${dim}No active CPU/GPU consumers detected.${reset}`);
    return null;
  }
  data.entries.slice(0, 15).forEach((entry, idx) => {
    console.log(formatPowerRow(entry, idx, theme, data.powertopEstimates));
  });
  return null;
}

export const showPowerMixin = {
  async showPower() {
    await runSnapshotActionLoop(this, {
      title: '🔋 Per-Process Power',
      subtitle: 'Estimated CPU/GPU power draw per process (proportional share, not true metering).',
      loadingLabel: 'Sampling CPU/GPU power',
      errorLabel: 'Failed to sample process power',
      fetchSnapshot: () => samplePower(),
      printPanels: printPowerPanels,
      commands: 'Commands: r refresh · Enter back',
      handleAction: async () => {
        // Any non-empty answer (including r) just re-samples on the next loop.
      },
    });
  },
};
