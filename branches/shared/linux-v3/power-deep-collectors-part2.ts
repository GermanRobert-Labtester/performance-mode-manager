// Power-deep collectors (part 2).
import {
  cmd, readSys, makeFeature,
} from './helpers.js';
import {
  parseRaplCounterPaths,
  estimateRaplWatts,
  detectPowerDaemonConflicts,
} from './power-deep-pure.js';
import { findRaplEnergyPaths } from './power-deep-collectors.js';
import { POWER_DAEMONS } from '../monitoring/desktop-stability-intelligence.js';

export async function sampleRaplEnergyCounters() {
  const paths = await findRaplEnergyPaths();
  const counters: Array<{ path: string; energyUj: number | null; maxEnergyUj: number | null }> = [];
  for (const raplPath of paths.slice(0, 4)) {
    const energyUj = Number.parseInt(await readSys(raplPath) ?? '', 10);
    const maxEnergy = await readSys(raplPath.replace(/energy_uj$/, 'max_energy_range_uj'));
    counters.push({
      path: raplPath,
      energyUj: Number.isFinite(energyUj) ? energyUj : null,
      maxEnergyUj: Number.parseInt(maxEnergy ?? '', 10) || null,
    });
  }
  const available = counters.length > 0;
  return {
    available,
    features: {
      79: makeFeature(
        available ? 'ok' : 'unavailable',
        { counters: parseRaplCounterPaths(paths) },
        available
          ? `${counters.length} RAPL energy counter(s) readable`
          : 'RAPL powercap sysfs unavailable on this host',
        [],
      ),
    },
  };
}
export async function estimateRaplPackagePower() {
  const paths = await findRaplEnergyPaths();
  const raplPath = paths[0] ?? null;
  if (!raplPath) {
    return {
      available: false,
      features: {
        80: makeFeature('unavailable', {}, 'RAPL package power estimation unavailable', []),
      },
    };
  }
  const startUj = Number.parseInt(await readSys(raplPath) ?? '', 10);
  const startMs = Date.now();
  await new Promise(r => setTimeout(r, 120));
  const endUj = Number.parseInt(await readSys(raplPath) ?? '', 10);
  const watts = estimateRaplWatts({ energyUjStart: startUj, energyUjEnd: endUj, deltaMs: Date.now() - startMs });
  const available = watts !== null && Number.isFinite(watts);
  return {
    available,
    features: {
      80: makeFeature(
        available ? 'ok' : 'unavailable',
        { watts, path: raplPath, sampleMs: Date.now() - startMs },
        watts !== null ? `Estimated package power ~${watts.toFixed(2)} W (RAPL delta sample)` : 'Could not sample RAPL counter',
        [],
      ),
    },
  };
}
export async function inspectTlpStatus() {
  const active = (await cmd('systemctl', ['is-active', 'tlp.service']))?.trim();
  const enabled = (await cmd('systemctl', ['is-enabled', 'tlp.service']))?.trim();
  const config = await readSys('/etc/tlp.conf');
  const available = active != null || config != null;
  const running = active === 'active';
  return {
    available,
    features: {
      81: makeFeature(
        available ? (running ? 'info' : 'ok') : 'unavailable',
        { active, enabled, hasConfig: Boolean(config) },
        available
          ? `TLP service: ${active ?? 'unknown'} (enabled=${enabled ?? 'n/a'})`
          : 'TLP status unavailable',
        running ? ['TLP manages power — avoid conflicting cpufreq changes from multiple tools'] : [],
      ),
    },
  };
}
export async function inspectTunedProfile() {
  const active = (await cmd('systemctl', ['is-active', 'tuned.service']))?.trim();
  const profile = (await cmd('tuned-adm', ['active']))?.trim() ?? null;
  const recommended = (await cmd('tuned-adm', ['recommend']))?.trim().split('\n')[0] ?? null;
  const available = active != null || profile != null;
  const running = active === 'active';
  return {
    available,
    features: {
      82: makeFeature(
        available ? 'ok' : 'unavailable',
        { active, profile, recommended },
        available
          ? running
            ? `tuned active profile: ${profile ?? 'unknown'}`
            : 'tuned installed but service not active'
          : 'tuned unavailable',
        running && recommended && !String(profile).includes(recommended)
          ? [`tuned-adm recommends "${recommended}" for this hardware (guidance only)`]
          : [],
      ),
    },
  };
}
export async function detectPowerDaemonConflictsFeature() {
  const active: string[] = [];
  for (const daemon of POWER_DAEMONS) {
    const state = (await cmd('systemctl', ['is-active', daemon.service]))?.trim();
    if (state === 'active') active.push(daemon.name);
  }
  const ppd = (await cmd('systemctl', ['is-active', 'power-profiles-daemon.service']))?.trim();
  if (ppd === 'active' && !active.includes('power-profiles-daemon')) active.push('power-profiles-daemon');
  const result = detectPowerDaemonConflicts(active);
  const available = true;
  return {
    available,
    features: {
      83: makeFeature(
        result.conflicts.length ? 'warning' : 'ok',
        result,
        result.conflicts.length
          ? `${result.conflicts.length} power daemon conflict(s): ${result.conflicts.map(c => c.daemon).join(', ')}`
          : `Active power tools: ${result.active.join(', ') || 'none detected'}`,
        result.conflicts.length
          ? ['Run only one cpufreq/battery governor stack — disable redundant daemons (guidance only)']
          : [],
      ),
    },
  };
}

export {
  snapshotCpufreqGovernors,
  inspectCpufreqBoost,
  snapshotEnergyPerformancePref,
  inventoryWakeLocks,
  rankWakeupSourcesFeature,
  powertopAvailability,
  inspectIdleCstates,
} from './power-deep-collectors-part3.js';
