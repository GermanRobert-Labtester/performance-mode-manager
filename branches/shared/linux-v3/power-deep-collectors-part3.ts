// Power-deep collectors (part 3).
import {
  cmd, readSys, makeFeature,
} from './helpers.js';
import {
  parseSystemdInhibitLines,
  rankWakeupSourcesByCount,
} from './power-deep-pure.js';
import { readCpufreqRows, scanWakeupSourceFiles } from './power-deep-collectors.js';

export async function snapshotCpufreqGovernors() {
  const rows = await readCpufreqRows({ maxCpus: 12 });
  const governors = [...new Set(rows.map(r => r.governor).filter(Boolean))];
  const available = rows.length > 0;
  const mixed = governors.length > 1;
  return {
    available,
    features: {
      84: makeFeature(
        available ? (mixed ? 'info' : 'ok') : 'unavailable',
        { rows, governors },
        available
          ? `cpufreq governors on ${rows.length} CPU(s): ${governors.join(', ')}`
          : 'cpufreq sysfs unavailable',
        mixed ? ['Mixed governors across CPUs — verify driver/ppd profile consistency'] : [],
      ),
    },
  };
}
export async function inspectCpufreqBoost() {
  const globalBoost = await readSys('/sys/devices/system/cpu/cpufreq/boost');
  const intelNoTurbo = await readSys('/sys/devices/system/cpu/intel_pstate/no_turbo');
  const amdBoost = await readSys('/sys/devices/system/cpu/cpufreq/boost');
  const available = globalBoost != null || intelNoTurbo != null || amdBoost != null;
  const boostOff = globalBoost === '0' || intelNoTurbo === '1';
  return {
    available,
    features: {
      85: makeFeature(
        available ? (boostOff ? 'info' : 'ok') : 'unavailable',
        { boost: globalBoost ?? amdBoost, intelNoTurbo },
        available
          ? boostOff ? 'CPU boost/turbo appears disabled' : 'CPU boost/turbo enabled'
          : 'cpufreq boost sysfs unavailable',
        boostOff ? ['Boost disabled — higher multi-core efficiency, lower peak single-thread performance'] : [],
      ),
    },
  };
}
export async function snapshotEnergyPerformancePref() {
  const rows = await readCpufreqRows({ maxCpus: 4 });
  const eppValues = [...new Set(rows.map(r => r.epp).filter(Boolean))];
  const available = eppValues.length > 0;
  const powerBiased = eppValues.some(v => /power|balance_power/i.test(String(v)));
  return {
    available,
    features: {
      86: makeFeature(
        available ? 'ok' : 'unavailable',
        { eppValues, sample: rows.slice(0, 4) },
        available
          ? `Energy performance preference: ${eppValues.join(', ')}`
          : 'EPP sysfs unavailable (driver may not expose energy_performance_preference)',
        powerBiased ? [] : ['Desktop on battery may benefit from balance_power EPP (guidance only)'],
      ),
    },
  };
}
export async function inventoryWakeLocks() {
  const inhibit = parseSystemdInhibitLines(await cmd('systemd-inhibit', ['--list'], 8000));
  const wakeupCount = await readSys('/sys/power/wakeup_count');
  const available = inhibit.length > 0 || wakeupCount != null;
  const blockers = inhibit.filter(r => /sleep|idle|shutdown/i.test(r.what ?? ''));
  return {
    available,
    features: {
      87: makeFeature(
        available ? (blockers.length ? 'warning' : 'ok') : 'unavailable',
        { inhibit: inhibit.slice(0, 12), wakeupCount, blockers: blockers.length },
        available
          ? `${inhibit.length} systemd inhibitor(s); wakeup_count=${wakeupCount ?? 'n/a'}`
          : 'Wake lock / inhibitor inventory unavailable',
        blockers.length ? ['Inhibitors may block suspend — review systemd-inhibit --list entries'] : [],
      ),
    },
  };
}
export async function rankWakeupSourcesFeature() {
  const sources = await scanWakeupSourceFiles({ max: 32 });
  const ranked = rankWakeupSourcesByCount(sources, 10);
  const available = sources.length > 0;
  return {
    available,
    features: {
      88: makeFeature(
        available ? (ranked.length ? 'info' : 'ok') : 'unavailable',
        { ranked, totalScanned: sources.length },
        available
          ? ranked.length
            ? `Top wakeup source: ${ranked[0].name} (${ranked[0].count} events)`
            : 'No nonzero wakeup_count sources in sysfs scan'
          : 'Wakeup source sysfs scan unavailable',
        ranked.length ? ['High wakeup counts can prevent package C-states — review USB/PCI devices'] : [],
      ),
    },
  };
}
export async function powertopAvailability() {
  const which = await cmd('which', ['powertop']);
  const version = await cmd('powertop', ['--version']);
  const available = Boolean(which);
  return {
    available,
    features: {
      89: makeFeature(
        available ? 'ok' : 'info',
        { path: which?.trim() ?? null, version: version?.trim().split('\n')[0] ?? null },
        available
          ? `powertop available at ${which?.trim()}`
          : 'powertop not installed — per-process power estimates unavailable',
        available ? [] : ['Install powertop for sudo-mode per-process power cross-check'],
      ),
    },
  };
}
export async function inspectIdleCstates() {
  const idle = await cmd('cpupower', ['idle-info']);
  const driver = await readSys('/sys/devices/system/cpu/cpu0/cpufreq/scaling_driver');
  const available = idle != null || driver != null;
  const shallowOnly = idle != null && !/C-state 3|C3|C-state 6|C6|PKG C-state 6/.test(idle);
  return {
    available,
    features: {
      90: makeFeature(
        available ? (shallowOnly ? 'info' : 'ok') : 'unavailable',
        {
          driver,
          idleExcerpt: (idle ?? '').split('\n').slice(0, 16),
        },
        available
          ? `cpufreq driver=${driver ?? 'n/a'}; idle states ${idle ? 'sampled via cpupower' : 'unavailable'}`
          : 'CPU idle state information unavailable',
        shallowOnly ? ['Limited deep C-states — check kernel params, NVMe/link power, and wakeup sources'] : [],
      ),
    },
  };
}

