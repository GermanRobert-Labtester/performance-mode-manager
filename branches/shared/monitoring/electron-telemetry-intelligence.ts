// Wayland/Electron app telemetry — GPU process health and compositor hints.

const ELECTRON_PROCESS_PATTERN = /electron|chrome.*--type=gpu-process|chromium.*gpu/i;
const WAYLAND_FLAGS = ['--enable-features=UseOzonePlatform', '--ozone-platform=wayland'];

export interface ElectronProcess {
  pid: number;
  name: string;
  command: string;
  cpu: number;
  isGpuProcess: boolean;
}

function asElectronProcess(value: unknown): ElectronProcess | null {
  if (typeof value !== 'object' || value === null) return null;
  const pid = Reflect.get(value, 'pid');
  const rawName = Reflect.get(value, 'name');
  const rawCommand = Reflect.get(value, 'command');
  const rawCpu = Reflect.get(value, 'cpu');
  const name = typeof rawName === 'string' ? rawName : '';
  const command = typeof rawCommand === 'string' ? rawCommand : '';
  const cpu = typeof rawCpu === 'number' && Number.isFinite(rawCpu) ? rawCpu : 0;
  if (!Number.isSafeInteger(pid) || pid <= 0 || !ELECTRON_PROCESS_PATTERN.test(command || name)) {
    return null;
  }
  return { pid, name, command, cpu, isGpuProcess: /--type=gpu-process/i.test(command) };
}

export function detectElectronProcesses(processes: readonly unknown[] = []): ElectronProcess[] {
  return processes.flatMap((process) => {
    const parsed = asElectronProcess(process);
    return parsed ? [parsed] : [];
  });
}

export function suggestWaylandFlags(command: string = '') {
  const missing = WAYLAND_FLAGS.filter(f => !command.includes(f.split('=')[0]));
  if (missing.length === 0) return { needed: false, flags: [] };
  return {
    needed: true,
    flags: WAYLAND_FLAGS,
    desktopEntry: `Exec=${command.split(' ')[0]} ${WAYLAND_FLAGS.join(' ')} %U`,
    note: 'Add Ozone Wayland flags to reduce XWayland compositor submission delays on Fedora/KDE.',
  };
}

export function analyzeElectronHealth({
  processes = [],
  compositorLag = 0,
}: { processes?: readonly unknown[]; compositorLag?: number } = {}) {
  const electron = detectElectronProcesses(processes);
  const gpuProcs = electron.filter((process) => process.isGpuProcess);
  const highCpuGpu = gpuProcs.filter((process) => process.cpu >= 30);

  return {
    electronCount: electron.length,
    gpuProcessCount: gpuProcs.length,
    highCpuGpu,
    compositorLag,
    degraded: highCpuGpu.length > 0 || compositorLag >= 3,
    recommendation: highCpuGpu.length > 0
      ? 'Electron GPU process using significant CPU — try native Wayland flags or disable hardware acceleration.'
      : compositorLag > 0
        ? 'Compositor lag with Electron apps — enable Ozone Wayland platform flags.'
        : 'No Electron GPU anomalies detected.',
    waylandFlags: suggestWaylandFlags(electron[0]?.command ?? 'electron'),
  };
}
