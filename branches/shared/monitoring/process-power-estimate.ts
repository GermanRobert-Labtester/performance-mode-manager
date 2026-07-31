// Pure combination of per-process CPU/GPU activity into wattage estimates.
// No I/O here — MonitorService supplies the raw samples; this module only
// does arithmetic, so it's testable with plain objects.

// Matches MonitorService.getProcesses()'s own cpu>0.1 filter, so this list
// and the existing Processes view agree on what counts as "idle."
const IDLE_CPU_THRESHOLD = 0.1;

export type EngineTimeMap = Readonly<Record<string, number>>;

export function computeGpuBusyPercents(
  previousEngineNs: EngineTimeMap | null,
  currentEngineNs: EngineTimeMap | null,
  deltaMs: number,
): Record<string, number> {
  if (!previousEngineNs || !currentEngineNs || !Number.isFinite(deltaMs) || deltaMs <= 0) return {};
  const deltaSec = deltaMs / 1000;
  const result: Record<string, number> = {};
  for (const [pid, currentNs] of Object.entries(currentEngineNs)) {
    const previousNs = previousEngineNs[pid];
    if (!Number.isFinite(previousNs) || !Number.isFinite(currentNs)) continue;
    let deltaNs = currentNs - previousNs;
    if (deltaNs < 0) deltaNs = 0; // counter reset (pid reused) or wrapped
    const busySeconds = deltaNs / 1e9;
    result[pid] = Math.min(100, Math.max(0, (busySeconds / deltaSec) * 100));
  }
  return result;
}

export interface ProcessPowerInput {
  pid: number;
  name: string;
  cpu?: number;
}

function safePercent(value: unknown): number {
  return Number.isFinite(value) ? Number(value) : 0;
}

function estimateCpuShare(cpuPercent: number, totalCpuPercent: number, totalPowerW: number): number {
  if (totalCpuPercent <= 0 || totalPowerW <= 0) return 0;
  return totalPowerW * (cpuPercent / totalCpuPercent);
}

function estimateGpuShare(
  gpuPercent: number,
  totalGpuPercent: number,
  totalGpuPowerW: number,
  gpuPowerAvailable: boolean,
): number | null {
  if (!gpuPowerAvailable) return null;
  if (totalGpuPercent <= 0) return 0;
  return totalGpuPowerW * (gpuPercent / totalGpuPercent);
}

export function estimateProcessPower({
  processes,
  gpuBusyPercents = {},
  totalPowerW = 0,
  totalGpuPowerW = 0,
}: {
  processes: readonly ProcessPowerInput[];
  gpuBusyPercents?: Readonly<Record<string, number>>;
  totalPowerW?: number;
  totalGpuPowerW?: number;
}) {
  const safeProcesses = Array.isArray(processes) ? processes : [];
  const totalCpuPercent = safeProcesses.reduce((sum, process) => sum + safePercent(process.cpu), 0);
  const totalGpuPercent = Object.values(gpuBusyPercents).reduce((sum, value) => sum + safePercent(value), 0);
  const gpuPowerAvailable = Number.isFinite(totalGpuPowerW) && totalGpuPowerW > 0;

  return safeProcesses
    .map(process => {
      const cpuPercent = safePercent(process.cpu);
      const gpuPercent = safePercent(gpuBusyPercents[process.pid]);
      return {
        pid: process.pid,
        name: process.name,
        cpuPercent,
        estCpuPowerW: estimateCpuShare(cpuPercent, totalCpuPercent, totalPowerW),
        gpuPercent,
        estGpuPowerW: estimateGpuShare(gpuPercent, totalGpuPercent, totalGpuPowerW, gpuPowerAvailable),
      };
    })
    .filter(entry => entry.cpuPercent > IDLE_CPU_THRESHOLD || entry.gpuPercent > 0)
    .sort((a, b) => (b.estCpuPowerW + (b.estGpuPowerW ?? 0)) - (a.estCpuPowerW + (a.estGpuPowerW ?? 0)));
}
