// Build automation evaluation context from monitor + desktop signals.

import desktopStateReader from './desktop-state-reader.js';

function batteryContext(battery, stats) {
  const status = battery?.status ?? null;
  const percent = Number.isFinite(battery?.capacity) ? battery.capacity : null;
  const onBattery = status === 'Discharging';
  const onAc = status === 'Charging' || status === 'Full' || (!onBattery && percent != null);
  return {
    batteryPercent: percent,
    onBattery,
    onAc,
    hasBattery: percent != null || status != null,
    batteryStatus: status,
    dischargeW: stats?.power?.dischargeW ?? battery?.powerNowW ?? null,
  };
}

export async function collectAutomationContext({
  monitor,
  desktopReader = desktopStateReader,
  now = new Date(),
  processes = null,
} = {}) {
  if (!monitor) {
    return {
      hour: now.getHours(),
      dayOfWeek: now.getDay(),
      cpuTempC: null,
      runningApps: [],
      timestamp: Date.now(),
    };
  }
  const [stats, extended, procList, desktop] = await Promise.all([
    monitor.getSystemStats().catch(() => ({})),
    monitor.getExtendedStats().catch(() => ({})),
    processes ?? monitor.getProcesses().catch(() => []),
    desktopReader.read().catch(() => ({})),
  ]);
  const power = batteryContext(extended?.battery, stats);
  const runningApps = (procList ?? []).map(p => p.name).filter(Boolean);
  const cpuTempC = Number.isFinite(stats?.temp) && stats.temp > 0
    ? stats.temp
    : extended?.cpuDetails?.tempC ?? null;
  return {
    hour: now.getHours(),
    dayOfWeek: now.getDay(),
    minute: now.getMinutes(),
    cpuTempC,
    tempC: cpuTempC,
    cpuUsage: stats?.cpu ?? null,
    loadOne: extended?.loadAvg?.one ?? null,
    ...power,
    lowBatteryThreshold: 20,
    idleSeconds: desktop.idleSeconds ?? 0,
    screenState: desktop.screenState ?? 'on',
    networkState: desktop.networkState ?? 'offline',
    runningApps,
    runningExecutables: runningApps,
    timestamp: Date.now(),
  };
}

export default collectAutomationContext;