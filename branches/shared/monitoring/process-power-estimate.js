// Pure combination of per-process CPU/GPU activity into wattage estimates.
// No I/O here — MonitorService supplies the raw samples; this module only
// does arithmetic, so it's testable with plain objects.

// Matches MonitorService.getProcesses()'s own cpu>0.1 filter, so this list
// and the existing Processes view agree on what counts as "idle."
const IDLE_CPU_THRESHOLD = 0.1;

export function computeGpuBusyPercents(previousEngineNs, currentEngineNs, deltaMs) {
  if (!previousEngineNs || !currentEngineNs || !Number.isFinite(deltaMs) || deltaMs <= 0) return {};
  const deltaSec = deltaMs / 1000;
  const result = {};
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

export function estimateProcessPower({ processes, gpuBusyPercents = {}, totalPowerW = 0, totalGpuPowerW = 0 }) {
  const safeProcesses = Array.isArray(processes) ? processes : [];
  const totalCpuPercent = safeProcesses.reduce((sum, p) => sum + (Number.isFinite(p.cpu) ? p.cpu : 0), 0);
  const totalGpuPercent = Object.values(gpuBusyPercents).reduce((sum, v) => sum + (Number.isFinite(v) ? v : 0), 0);
  const gpuPowerAvailable = Number.isFinite(totalGpuPowerW) && totalGpuPowerW > 0;

  return safeProcesses
    .map(process => {
      const cpuPercent = Number.isFinite(process.cpu) ? process.cpu : 0;
      const gpuPercent = Number.isFinite(gpuBusyPercents[process.pid]) ? gpuBusyPercents[process.pid] : 0;
      const estCpuPowerW = totalCpuPercent > 0 && totalPowerW > 0
        ? totalPowerW * (cpuPercent / totalCpuPercent)
        : 0;
      const estGpuPowerW = !gpuPowerAvailable
        ? null
        : totalGpuPercent > 0
          ? totalGpuPowerW * (gpuPercent / totalGpuPercent)
          : 0;
      return {
        pid: process.pid,
        name: process.name,
        cpuPercent,
        estCpuPowerW,
        gpuPercent,
        estGpuPowerW
      };
    })
    .filter(entry => entry.cpuPercent > IDLE_CPU_THRESHOLD || entry.gpuPercent > 0)
    .sort((a, b) => (b.estCpuPowerW + (b.estGpuPowerW ?? 0)) - (a.estCpuPowerW + (a.estGpuPowerW ?? 0)));
}
