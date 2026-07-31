// Power deep intelligence — features 79–90 (RAPL, TLP, tuned, wake locks, cpufreq).
// Async collectors extracted from power-deep-intelligence.ts.
import fs from 'fs/promises';
import path from 'path';
import { readSys } from './helpers.js';
import { parseWakeupSources } from '../monitoring/sleep-state-intelligence.js';
import type { WakeupSourceInput } from '../monitoring/sleep-state-intelligence.js';
import {
  parseCpufreqGovernorRow,
  RAPL_PREFERRED_PATHS,
  type WakeupSource,
} from './power-deep-pure.js';

export async function findRaplEnergyPaths() {
  const found: string[] = [];
  for (const preferred of RAPL_PREFERRED_PATHS) {
    try {
      await fs.access(preferred);
      found.push(preferred);
    } catch { /* try next */ }
  }
  if (found.length) return found;
  try {
    const caps = await fs.readdir('/sys/devices/virtual/powercap');
    for (const cap of caps) {
      const p = `/sys/devices/virtual/powercap/${cap}/energy_uj`;
      try {
        await fs.access(p);
        found.push(p);
      } catch { /* skip */ }
    }
  } catch { /* no powercap */ }
  return found;
}

export async function readCpufreqRows({ maxCpus = 8 }: { readonly maxCpus?: number } = {}) {
  const rows: ReturnType<typeof parseCpufreqGovernorRow>[] = [];
  for (let i = 0; i < maxCpus; i += 1) {
    const base = `/sys/devices/system/cpu/cpu${i}/cpufreq`;
    const governor = await readSys(path.join(base, 'scaling_governor'));
    if (governor == null) break;
    const curFreq = Number.parseInt(await readSys(path.join(base, 'scaling_cur_freq')) ?? '', 10);
    const minFreq = Number.parseInt(await readSys(path.join(base, 'scaling_min_freq')) ?? '', 10);
    const maxFreq = Number.parseInt(await readSys(path.join(base, 'scaling_max_freq')) ?? '', 10);
    const epp = await readSys(path.join(base, 'energy_performance_preference'))
      ?? await readSys(path.join(base, 'energy_performance_available_preferences'));
    rows.push(parseCpufreqGovernorRow({ cpu: i, governor, curFreq, minFreq, maxFreq, epp }));
  }
  return rows;
}

async function readWakeupEntry(base: string, entry: string): Promise<WakeupSourceInput | null> {
  const name = (await readSys(path.join(base, 'name')))
    ?? (await readSys(path.join(base, 'product')))
    ?? entry;
  const enabled = await readSys(path.join(base, 'power', 'wakeup'));
  const count = await readSys(path.join(base, 'power', 'wakeup_count'));
  if (enabled == null && count == null) return null;
  return {
    path: base,
    name: String(name ?? entry).trim(),
    enabled,
    count,
  };
}

async function scanWakeupRoot(root: string, max: number, sources: WakeupSourceInput[]): Promise<void> {
  let entries: string[] = [];
  try {
    entries = await fs.readdir(root);
  } catch {
    return;
  }
  for (const entry of entries.slice(0, max)) {
    const item = await readWakeupEntry(path.join(root, entry), entry);
    if (!item) continue;
    sources.push(item);
    if (sources.length >= max) return;
  }
}

export async function scanWakeupSourceFiles({ max = 24 }: { readonly max?: number } = {}): Promise<WakeupSource[]> {
  const sources: WakeupSourceInput[] = [];
  const roots = ['/sys/devices', '/sys/bus/usb/devices', '/sys/bus/pci/devices'];
  for (const root of roots) {
    await scanWakeupRoot(root, max, sources);
    if (sources.length >= max) break;
  }
  return parseWakeupSources(sources);
}

export {
  sampleRaplEnergyCounters,
  estimateRaplPackagePower,
  inspectTlpStatus,
  inspectTunedProfile,
  detectPowerDaemonConflictsFeature,
  snapshotCpufreqGovernors,
  inspectCpufreqBoost,
  snapshotEnergyPerformancePref,
  inventoryWakeLocks,
  rankWakeupSourcesFeature,
  powertopAvailability,
  inspectIdleCstates,
} from './power-deep-collectors-part2.js';
