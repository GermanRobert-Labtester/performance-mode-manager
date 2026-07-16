// Wayland/Electron app telemetry — GPU process health and compositor hints.

const ELECTRON_PROCESS_PATTERN = /electron|chrome.*--type=gpu-process|chromium.*gpu/i;
const WAYLAND_FLAGS = ['--enable-features=UseOzonePlatform', '--ozone-platform=wayland'];

export function detectElectronProcesses(processes = []) {
  return processes
    .filter(p => ELECTRON_PROCESS_PATTERN.test(p.command ?? p.name ?? ''))
    .map(p => ({
      pid: p.pid,
      name: p.name,
      command: p.command,
      cpu: p.cpu ?? 0,
      isGpuProcess: /--type=gpu-process/i.test(p.command ?? ''),
    }));
}

export function suggestWaylandFlags(command = '') {
  const missing = WAYLAND_FLAGS.filter(f => !command.includes(f.split('=')[0]));
  if (missing.length === 0) return { needed: false, flags: [] };
  return {
    needed: true,
    flags: WAYLAND_FLAGS,
    desktopEntry: `Exec=${command.split(' ')[0]} ${WAYLAND_FLAGS.join(' ')} %U`,
    note: 'Add Ozone Wayland flags to reduce XWayland compositor submission delays on Fedora/KDE.',
  };
}

export function analyzeElectronHealth({ processes = [], compositorLag = 0 } = {}) {
  const electron = detectElectronProcesses(processes);
  const gpuProcs = electron.filter(e => e.isGpuProcess);
  const highCpuGpu = gpuProcs.filter(e => e.cpu >= 30);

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