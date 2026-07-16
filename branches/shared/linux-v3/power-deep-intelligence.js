// Power deep intelligence — features 79–90 (RAPL, TLP, tuned, wake locks, cpufreq).

import fs from 'fs/promises';
import path from 'path';
import {
  cmd, readSys, makeFeature,
} from './helpers.js';
import { POWER_DAEMONS } from '../monitoring/desktop-stability-intelligence.js';
import { parseWakeupSources } from '../monitoring/sleep-state-intelligence.js';

const RAPL_PREFERRED_PATHS = [
  '/sys/devices/virtual/powercap/intel-rapl/intel-rapl:0/intel-rapl:0:0/energy_uj',
  '/sys/devices/virtual/powercap/intel-rapl/intel-rapl:0/energy_uj',
];

export function parseRaplCounterPaths(paths = []) {
  return paths.map(p => ({
    path: p,
    domain: p.includes('intel-rapl:0:0') ? 'package-core' : 'package',
  }));
}

export function estimateRaplWatts({ energyUjStart, energyUjEnd, deltaMs }) {
  if (!Number.isFinite(energyUjStart) || !Number.isFinite(energyUjEnd) || !Number.isFinite(deltaMs) || deltaMs <= 0) {
    return null;
  }
  let deltaUj = energyUjEnd - energyUjStart;
  if (deltaUj < 0) deltaUj = 0;
  const deltaSec = deltaMs / 1000;
  return Math.max(0, (deltaUj / 1e6) / deltaSec);
}

export function parseCpufreqGovernorRow({ cpu, governor, curFreq, minFreq, maxFreq, epp }) {
  return {
    cpu,
    governor: governor ?? null,
    curMhz: Number.isFinite(curFreq) ? Math.round(curFreq / 1000) : null,
    minMhz: Number.isFinite(minFreq) ? Math.round(minFreq / 1000) : null,
    maxMhz: Number.isFinite(maxFreq) ? Math.round(maxFreq / 1000) : null,
    epp: epp ?? null,
  };
}

export function detectPowerDaemonConflicts(activeDaemons = []) {
  const active = new Set(activeDaemons);
  const conflicts = [];
  for (const daemon of POWER_DAEMONS) {
    if (!active.has(daemon.name)) continue;
    const hits = daemon.conflicts.filter(c => active.has(c));
    if (hits.length) conflicts.push({ daemon: daemon.name, conflictsWith: hits });
  }
  return {
    active: [...active],
    conflicts,
    level: conflicts.length ? 'warning' : 'ok',
  };
}

export function parseSystemdInhibitLines(text) {
  const rows = [];
  for (const line of String(text ?? '').trim().split('\n').filter(Boolean)) {
    if (/WHO|WHAT|WHY|MODE|UID/.test(line)) continue;
    const cols = line.split(/\t+/);
    if (cols.length < 4) continue;
    rows.push({
      who: cols[0]?.trim() ?? null,
      what: cols[1]?.trim() ?? null,
      why: cols[2]?.trim() ?? null,
      mode: cols[3]?.trim() ?? null,
    });
  }
  return rows;
}

export function rankWakeupSourcesByCount(sources = [], limit = 12) {
  return [...sources]
    .filter(s => Number.isFinite(s.count) && s.count > 0)
    .sort((a, b) => b.count - a.count)
    .slice(0, limit);
}

export async function findRaplEnergyPaths() {
  const found = [];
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

export async function readCpufreqRows({ maxCpus = 8 } = {}) {
  const rows = [];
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

export async function scanWakeupSourceFiles({ max = 24 } = {}) {
  const sources = [];
  const roots = ['/sys/devices', '/sys/bus/usb/devices', '/sys/bus/pci/devices'];
  for (const root of roots) {
    let entries = [];
    try {
      entries = await fs.readdir(root);
    } catch { continue; }
    for (const entry of entries.slice(0, max)) {
      const base = path.join(root, entry);
      const name = (await readSys(path.join(base, 'name')))
        ?? (await readSys(path.join(base, 'product')))
        ?? entry;
      const enabled = await readSys(path.join(base, 'power', 'wakeup'));
      const count = await readSys(path.join(base, 'power', 'wakeup_count'));
      if (enabled == null && count == null) continue;
      sources.push({
        path: base,
        name: String(name ?? entry).trim(),
        enabled,
        count,
      });
      if (sources.length >= max) break;
    }
    if (sources.length >= max) break;
  }
  return parseWakeupSources(sources);
}

export async function sampleRaplEnergyCounters() {
  const paths = await findRaplEnergyPaths();
  const counters = [];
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
  const available = Number.isFinite(watts);
  return {
    available,
    features: {
      80: makeFeature(
        available ? 'ok' : 'unavailable',
        { watts, path: raplPath, sampleMs: Date.now() - startMs },
        available ? `Estimated package power ~${watts.toFixed(2)} W (RAPL delta sample)` : 'Could not sample RAPL counter',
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
  const active = [];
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

export async function collectPowerDeepIntelligence() {
  const parts = await Promise.all([
    sampleRaplEnergyCounters(),
    estimateRaplPackagePower(),
    inspectTlpStatus(),
    inspectTunedProfile(),
    detectPowerDaemonConflictsFeature(),
    snapshotCpufreqGovernors(),
    inspectCpufreqBoost(),
    snapshotEnergyPerformancePref(),
    inventoryWakeLocks(),
    rankWakeupSourcesFeature(),
    powertopAvailability(),
    inspectIdleCstates(),
  ]);
  const features = {};
  let available = false;
  for (const part of parts) {
    if (part.available) available = true;
    Object.assign(features, part.features);
  }
  return { available, features };
}