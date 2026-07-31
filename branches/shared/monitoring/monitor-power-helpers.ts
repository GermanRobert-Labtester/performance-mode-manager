// RAPL / hwmon power helpers for MonitorService.

import type { RaplSample } from './monitor-service-types.js';

export function powerWattsFromDelta(
  previous: RaplSample | null,
  energyUj: number,
  now: number,
  lastPower: number,
): { power: number; sample: RaplSample; useLast: boolean } {
  const sample: RaplSample = { energyUj, timestamp: now };
  if (!previous) {
    return { power: 0, sample, useLast: false };
  }
  let deltaUj = energyUj - previous.energyUj;
  if (deltaUj < 0) deltaUj = 0;
  const deltaSec = (now - previous.timestamp) / 1000;
  if (deltaSec <= 0) return { power: lastPower, sample, useLast: true };
  return {
    power: Math.max(0, (deltaUj / 1e6) / deltaSec),
    sample,
    useLast: false,
  };
}

export function firstSamplePowerWatts(
  firstUj: number,
  firstTime: number,
  secondUj: number,
  secondTime: number,
): number {
  const deltaSec = (secondTime - firstTime) / 1000;
  if (deltaSec <= 0) return 0;
  const deltaUj = secondUj - firstUj;
  return Math.max(0, (deltaUj / 1e6) / deltaSec);
}

export function maxPowerUwFromEntries(
  entries: readonly string[],
  readUw: (entry: string) => number | null,
): number {
  let maxUw = 0;
  for (const entry of entries) {
    if (!/^power\d+_input$/.test(entry)) continue;
    const uw = readUw(entry);
    if (uw != null && uw > maxUw) maxUw = uw;
  }
  return maxUw;
}

export async function maxPowerUwFromHwmon(
  hwmons: readonly string[],
  listEntries: (hwmon: string) => Promise<string[] | null>,
  readInput: (hwmon: string, entry: string) => Promise<number | null>,
): Promise<number> {
  let maxUw = 0;
  for (const hwmon of hwmons) {
    const entries = await listEntries(hwmon);
    if (!entries) continue;
    for (const entry of entries) {
      if (!/^power\d+_input$/.test(entry)) continue;
      const uw = await readInput(hwmon, entry);
      if (uw != null && uw > maxUw) maxUw = uw;
    }
  }
  return maxUw;
}

export async function sumDrmEngineNs(
  entries: readonly string[],
  readContent: (fd: string) => Promise<string | null>,
  enginePattern: RegExp,
): Promise<{ totalNs: number; sawDrmClient: boolean }> {
  let totalNs = 0;
  let sawDrmClient = false;
  await Promise.allSettled(entries.map(async fd => {
    const content = await readContent(fd);
    if (!content || !content.includes('drm-driver:')) return;
    sawDrmClient = true;
    for (const line of content.split('\n')) {
      const match = enginePattern.exec(line);
      if (match) totalNs += parseInt(match[2], 10) || 0;
    }
  }));
  return { totalNs, sawDrmClient };
}
