// Pure battery aggregation helpers for MonitorService.

import type { BatteryDevice, BatterySnapshot } from './monitor-service-types.js';

export function aggregateBatteryDevices(batteries: readonly BatteryDevice[]): BatterySnapshot | null {
  if (batteries.length === 0) return null;

  const weighted = batteries.filter(battery => battery.energyFull > 0 && battery.capacity != null);
  const capacities = batteries
    .map(battery => battery.capacity)
    .filter((capacity): capacity is number => typeof capacity === 'number' && Number.isFinite(capacity));
  const totalFull = weighted.reduce((sum, battery) => sum + battery.energyFull, 0);
  const capacity = totalFull > 0
    ? Math.round(weighted.reduce((sum, battery) => sum + (battery.capacity ?? 0) * battery.energyFull, 0) / totalFull)
    : capacities.length ? Math.round(capacities.reduce((sum, value) => sum + value, 0) / capacities.length) : null;

  const discharging = batteries.some(battery => battery.status === 'Discharging');
  const charging = batteries.some(battery => battery.status === 'Charging');
  const allFull = batteries.every(battery => battery.status === 'Full');
  const status = discharging ? 'Discharging' : charging ? 'Charging' : allFull ? 'Full' : 'Unknown';

  const totalPowerUw = batteries.reduce((sum, battery) => sum + Math.max(0, battery.powerUw), 0);
  const totalNow = batteries.reduce((sum, battery) => sum + Math.max(0, battery.energyNow), 0);
  let timeRemainingMin: number | null = null;
  if (totalPowerUw > 0 && weighted.length === batteries.length) {
    const energy = status === 'Charging' ? Math.max(0, totalFull - totalNow) : totalNow;
    timeRemainingMin = Math.round((energy / totalPowerUw) * 60);
  }
  return {
    name: batteries.map(battery => battery.name).join(' + '),
    status,
    capacity,
    timeRemainingMin,
    powerNowW: totalPowerUw > 0 ? totalPowerUw / 1e6 : null,
  };
}

export function batteryCapacityFromFields(
  capStr: string | null,
  energyNow: number,
  energyFull: number,
): number | null {
  if (capStr) {
    const parsed = parseInt(capStr, 10);
    return Number.isFinite(parsed) ? parsed : null;
  }
  if (energyFull > 0) return Math.round((energyNow / energyFull) * 100);
  return null;
}
