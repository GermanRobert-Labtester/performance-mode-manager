// Build automation evaluation context from monitor + desktop signals.

import desktopStateReader from './desktop-state-reader.js';
import { isJsonObject } from '../safe-json.js';
import type { AutomationContext, NetworkState, ScreenState } from './condition-types.js';

export interface AutomationMonitor {
  getSystemStats(): Promise<unknown>;
  getExtendedStats(): Promise<unknown>;
  getProcesses(): Promise<unknown>;
}

export interface AutomationDesktopReader {
  read(): Promise<unknown>;
}

function finite(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function batteryContext(batteryValue: unknown, statsValue: unknown) {
  const battery = isJsonObject(batteryValue) ? batteryValue : {};
  const stats = isJsonObject(statsValue) ? statsValue : {};
  const status = typeof battery.status === 'string' ? battery.status : null;
  const percent = finite(battery.capacity);
  const onBattery = status === 'Discharging';
  const onAc = status === 'Charging' || status === 'Full' || (!onBattery && percent != null);
  return {
    batteryPercent: percent,
    onBattery,
    onAc,
    hasBattery: percent != null || status != null,
    batteryStatus: status,
    dischargeW: isJsonObject(stats.power) ? finite(stats.power.dischargeW) : finite(battery.powerNowW),
  };
}

function screenState(value: unknown): ScreenState {
  return value === 'off' || value === 'locked' || value === 'presentation' ? value : 'on';
}

function networkState(value: unknown): NetworkState {
  return value === 'wifi' || value === 'ethernet' || value === 'metered' ? value : 'offline';
}

export async function collectAutomationContext({
  monitor,
  desktopReader = desktopStateReader,
  now = new Date(),
  processes = null,
}: {
  readonly monitor?: AutomationMonitor | null;
  readonly desktopReader?: AutomationDesktopReader;
  readonly now?: Date;
  readonly processes?: unknown;
} = {}): Promise<AutomationContext> {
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
  const statsRow = isJsonObject(stats) ? stats : {};
  const extendedRow = isJsonObject(extended) ? extended : {};
  const cpuDetails = isJsonObject(extendedRow.cpuDetails) ? extendedRow.cpuDetails : {};
  const loadAvg = isJsonObject(extendedRow.loadAvg) ? extendedRow.loadAvg : {};
  const desktopRow = isJsonObject(desktop) ? desktop : {};
  const power = batteryContext(extendedRow.battery, statsRow);
  const processRows = Array.isArray(procList) ? procList : [];
  const runningApps = processRows.flatMap(process => {
    const row = isJsonObject(process) ? process : null;
    return row && typeof row.name === 'string' ? [row.name] : [];
  });
  const statsTemp = finite(statsRow.temp);
  const cpuTempC = statsTemp !== null && statsTemp > 0 ? statsTemp : finite(cpuDetails.tempC);
  return {
    hour: now.getHours(),
    dayOfWeek: now.getDay(),
    minute: now.getMinutes(),
    cpuTempC,
    tempC: cpuTempC,
    cpuUsage: finite(statsRow.cpu),
    loadOne: finite(loadAvg.one),
    ...power,
    lowBatteryThreshold: 20,
    idleSeconds: finite(desktopRow.idleSeconds) ?? 0,
    screenState: screenState(desktopRow.screenState),
    networkState: networkState(desktopRow.networkState),
    runningApps,
    runningExecutables: runningApps,
    timestamp: Date.now(),
  };
}

export default collectAutomationContext;
