// Pure AMD CPU/APU/GPU parsers, profile metadata, and kernel-parameter database.

export const AMD_APU_PROFILES = Object.freeze({
  gaming: {
    id: 'gaming',
    label: 'Gaming (25 W)',
    stapmMw: 25_000,
    fastLimitMw: 25_000,
    slowLimitMw: 25_000,
    tctlC: 95,
    description: 'Higher STAPM/fast/slow PPT and 95°C tCTL for sustained gaming on AC.',
  },
  battery: {
    id: 'battery',
    label: 'Battery saver (15 W)',
    stapmMw: 15_000,
    fastLimitMw: 15_000,
    slowLimitMw: 15_000,
    tctlC: 80,
    description: 'Lower power envelope and 80°C tCTL for unplugged light use.',
  },
  compile: {
    id: 'compile',
    label: 'Compile / build (balanced)',
    stapmMw: 22_000,
    fastLimitMw: 28_000,
    slowLimitMw: 20_000,
    tctlC: 90,
    description: 'Allows boost bursts but caps sustained power for long builds.',
  },
});

export const AMD_PSTATE_MODES = Object.freeze([
  {
    id: 'active',
    label: 'active',
    param: 'amd_pstate=active',
    description: 'Hardware-managed CPPC — best responsiveness on modern Zen laptops.',
    tradeoff: 'May interact with legacy tools expecting acpi-cpufreq.',
  },
  {
    id: 'passive',
    label: 'passive',
    param: 'amd_pstate=passive',
    description: 'Kernel-guided frequency control without full hardware CPPC.',
    tradeoff: 'Lower peak responsiveness; sometimes smoother on problematic firmware.',
  },
  {
    id: 'guided',
    label: 'guided',
    param: 'amd_pstate=guided',
    description: 'Hybrid mode — hardware hints with kernel policy overlay.',
    tradeoff: 'Behavior varies by AGESA/BIOS; test after switching.',
  },
]);

export const AMD_KERNEL_PARAMS = Object.freeze([
  {
    key: 'amd_pstate',
    label: 'AMD P-State driver mode',
    valueHint: 'active, passive, or guided',
    description: 'Selects how the amd_pstate cpufreq driver operates.',
    effect: 'Changes boost/governor interaction for Zen 2+ systems.',
    dangerLevel: 'medium',
    sideEffects: 'Wrong mode can cause instability or poor battery life until reverted.',
    families: ['zen2', 'zen3', 'zen4', 'zen5', 'apu'],
  },
  {
    key: 'iomem',
    label: 'Relaxed /dev/mem access (RyzenAdj)',
    valueHint: 'relaxed',
    description: 'Allows user-space tools like RyzenAdj to access SMU MSRs.',
    effect: 'Required on many systems for RyzenAdj without root-only hacks.',
    dangerLevel: 'high',
    sideEffects: 'Broadens MSR access surface — only enable if you use RyzenAdj.',
    families: ['apu', 'zen2', 'zen3', 'zen4'],
  },
  {
    key: 'amdgpu.ppfeaturemask',
    label: 'AMDGPU PowerPlay feature mask',
    valueHint: 'hex bitmask',
    description: 'Enables/disables PowerPlay features (overdrive, etc.).',
    effect: 'Unlocks manual clock/voltage controls when bits permit.',
    dangerLevel: 'high',
    sideEffects: 'Wrong mask can break power management or display.',
    families: ['rdna2', 'rdna3', 'apu'],
  },
  {
    key: 'amdgpu.runpm',
    label: 'AMDGPU runtime power management',
    valueHint: '0, 1, or -1',
    description: 'Controls whether the dGPU can runtime-suspend.',
    effect: 'Disabling can fix resume glitches; enabling saves idle power.',
    dangerLevel: 'medium',
    sideEffects: 'Impacts hybrid-GPU laptop switching behavior.',
    families: ['rdna2', 'rdna3', 'apu'],
  },
]);

export const AGESA_KNOWN_ISSUES = Object.freeze([
  {
    pattern: /1\.2\.0\.[0-7]/i,
    severity: 'warning',
    note: 'Some AGESA 1.2.0.x builds had USB4/DP stability regressions on Renoir/Cezanne APUs.',
  },
  {
    pattern: /combo.*pi.*1\.2\.0\.3/i,
    severity: 'info',
    note: 'Community reports of S3 resume issues — verify after BIOS updates.',
  },
]);

const SCENARIO_PROCESS_HINTS = Object.freeze({
  gaming: ['lutris', 'steam', 'gamescope', 'wine', 'proton', 'heroic'],
  compile: ['gcc', 'g++', 'clang', 'rustc', 'cargo', 'make', 'cmake', 'ninja', 'cc1plus'],
  browser: ['firefox', 'chrome', 'chromium', 'brave', 'vivaldi'],
});

export function classifyAmdCpuFamily(modelName = '') {
  const model = String(modelName).toLowerCase();
  if (/ryzen\s*[9]/.test(model) && /\b(9\d{3}|7950|7900|7800)\b/.test(model)) {
    return { family: 'zen4-desktop', ccds: model.includes('x3d') ? 2 : null, apu: false };
  }
  if (/barcelo|cezanne|renoir|phoenix|hawk|krackan|strix/i.test(model)) {
    return { family: 'apu', ccds: 1, apu: true };
  }
  if (/ryzen\s*(5|7|9)/i.test(model)) return { family: 'zen-desktop', ccds: null, apu: false };
  if (/amd.*(epyc|threadripper)/i.test(model)) return { family: 'server', ccds: null, apu: false };
  return { family: 'unknown', ccds: null, apu: null };
}

export function parseRyzenAdjInfo(text) {
  const raw = String(text ?? '');
  const pick = (patterns) => {
    for (const pattern of patterns) {
      const match = pattern.exec(raw);
      if (match) return Number.parseFloat(match[1]);
    }
    return null;
  };
  const pickText = (patterns) => {
    for (const pattern of patterns) {
      const match = pattern.exec(raw);
      if (match) return match[1].trim();
    }
    return null;
  };
  return {
    cpuFamily: pickText([/CPU Family:\s*(.+)/i, /Family:\s*(.+)/i]),
    stapmLimitMw: pick([/STAPM LIMIT:\s*(\d+)/i, /stapm-limit:\s*(\d+)/i]),
    stapmValueMw: pick([/STAPM VALUE:\s*(\d+)/i]),
    fastLimitMw: pick([/PPT LIMIT FAST:\s*(\d+)/i, /fast-limit:\s*(\d+)/i]),
    fastValueMw: pick([/PPT VALUE FAST:\s*(\d+)/i]),
    slowLimitMw: pick([/PPT LIMIT SLOW:\s*(\d+)/i, /slow-limit:\s*(\d+)/i]),
    slowValueMw: pick([/PPT VALUE SLOW:\s*(\d+)/i]),
    tctlLimitC: pick([/TCTL LIMIT:\s*(\d+)/i, /tctl-temp:\s*(\d+)/i]),
    tctlValueC: pick([/TCTL VALUE:\s*(\d+)/i]),
    vrmCurrentMa: pick([/VRM CURRENT:\s*(\d+)/i, /vrm-current:\s*(\d+)/i]),
    vrmMaxMa: pick([/VRMMAX CURRENT:\s*(\d+)/i, /vrmmax-current:\s*(\d+)/i]),
    infinityFabricMhz: pick([/Infinity Fabric Frequency.*:\s*(\d+)/i, /fclk.*:\s*(\d+)/i]),
    memoryClockMhz: pick([/Memory Clock.*:\s*(\d+)/i, /mclk.*:\s*(\d+)/i]),
    rawAvailable: raw.length > 0,
  };
}

export function buildRyzenadjCliArgs(profile) {
  if (!profile || typeof profile !== 'object') return null;
  const args = [];
  const pushMw = (flag, value) => {
    const n = Number(value);
    if (Number.isFinite(n) && n > 0 && n <= 120_000) args.push(`${flag}=${Math.round(n)}`);
  };
  const pushC = (flag, value) => {
    const n = Number(value);
    if (Number.isFinite(n) && n >= 60 && n <= 105) args.push(`${flag}=${Math.round(n)}`);
  };
  pushMw('--stapm-limit', profile.stapmMw);
  pushMw('--fast-limit', profile.fastLimitMw);
  pushMw('--slow-limit', profile.slowLimitMw);
  pushC('--tctl-temp', profile.tctlC);
  if (profile.vrmCurrentMa != null) pushMw('--vrm-current', profile.vrmCurrentMa);
  return args.length ? args : null;
}

export function detectApuScenario(processes = [], { onBattery = false } = {}) {
  const names = (processes ?? []).map(p => String(p?.name ?? '').toLowerCase());
  const has = hints => hints.some(h => names.some(n => n.includes(h)));
  if (has(SCENARIO_PROCESS_HINTS.gaming)) {
    return { scenario: 'gaming', profileId: 'gaming', reason: 'Game launcher/runtime detected' };
  }
  if (has(SCENARIO_PROCESS_HINTS.compile)) {
    return { scenario: 'compile', profileId: 'compile', reason: 'Compiler toolchain active' };
  }
  if (onBattery && has(SCENARIO_PROCESS_HINTS.browser) && !has(SCENARIO_PROCESS_HINTS.gaming)) {
    return { scenario: 'battery', profileId: 'battery', reason: 'On battery with light browser workload' };
  }
  return { scenario: 'balanced', profileId: 'compile', reason: 'Default balanced envelope' };
}

export function parseAmdPstateStatus(text) {
  const raw = String(text ?? '').trim().toLowerCase();
  if (['active', 'passive', 'guided', 'disable', 'unknown'].includes(raw)) return raw;
  return 'unknown';
}

export function parseAmdPstateFromCmdline(cmdline) {
  const match = /(?:^|\s)amd_pstate=([^\s]+)/.exec(String(cmdline ?? ''));
  return match ? match[1] : null;
}

export function parseAmdgpuDmesgFirmware(lines) {
  const loaded = [];
  for (const line of lines ?? []) {
    const m = /amdgpu.*(?:firmware|loading|Using).*?(amdgpu\/[^\s'"]+\.bin)/i.exec(line)
      || /loading.*?([a-z0-9_/-]+\.bin)/i.exec(line);
    if (m) loaded.push(m[1].replace(/^.*\//, ''));
    const ver = /amdgpu:.*version\s+([0-9a-fx.]+)/i.exec(line);
    if (ver) loaded.push(`version:${ver[1]}`);
  }
  return [...new Set(loaded)];
}

export function compareFirmwareOnDisk(loadedBasenames = [], diskFiles = []) {
  const diskSet = new Set((diskFiles ?? []).map(f => f.replace(/^.*\//, '')));
  const loadedSet = new Set(loadedBasenames.filter(f => f.endsWith('.bin')));
  const pendingReboot = [...diskSet].filter(f => !loadedSet.has(f)).slice(0, 12);
  return {
    loaded: [...loadedSet],
    installedCount: diskSet.size,
    pendingReboot,
    rebootRecommended: pendingReboot.length > 0 && loadedSet.size > 0,
  };
}

export function parseRocmSmiSections(text) {
  const raw = String(text ?? '');
  const section = (title) => {
    const re = new RegExp(`${title}[\\s\\S]*?(?=\\n=|$)`, 'i');
    return (re.exec(raw) ?? [])[0] ?? '';
  };
  const pick = (body, pattern) => {
    const match = pattern.exec(body);
    return match ? match[1].trim() : null;
  };
  const tempBody = section('Temperature');
  const powerBody = section('Power Consumption');
  const useBody = section('% time GPU is busy');
  const memBody = section('Current Memory Use');
  return {
    edgeTempC: Number.parseFloat(pick(tempBody, /Temperature.*?:\s*([\d.]+)/) ?? ''),
    powerW: Number.parseFloat(pick(powerBody, /Power.*?:\s*([\d.]+)/) ?? ''),
    gpuUsePct: Number.parseFloat(pick(useBody, /GPU use.*?:\s*([\d.]+)/) ?? ''),
    vramPct: Number.parseFloat(pick(memBody, /VRAM%.*?:\s*([\d.]+)/) ?? ''),
    rawAvailable: raw.length > 0,
  };
}

export function lookupAgesaIssues(version = '') {
  const ver = String(version);
  if (!ver) return [];
  return AGESA_KNOWN_ISSUES.filter(entry => entry.pattern.test(ver));
}

export function parseAgesaFromText(text) {
  const match = /AGESA[^A-Za-z0-9]*([A-Za-z0-9!. _-]{4,64})/i.exec(String(text ?? ''));
  return match ? match[1].trim() : null;
}

export function parseAmdctlList(text) {
  const rows = [];
  for (const line of String(text ?? '').split('\n')) {
    const cols = line.trim().split(/\s+/);
    if (cols.length < 4 || !/^P\d/i.test(cols[0])) continue;
    rows.push({
      state: cols[0],
      fid: Number.parseInt(cols[1], 10),
      vid: Number.parseInt(cols[2], 10),
      frequencyMhz: Number.parseInt(cols[3], 10),
    });
  }
  return rows;
}

export function summarizeInfinityFabric(info, hardware = {}) {
  const ifMhz = info?.infinityFabricMhz;
  const memMhz = info?.memoryClockMhz;
  const notes = [];
  if (ifMhz != null && memMhz != null) {
    const ratio = memMhz > 0 ? (ifMhz / memMhz) : null;
    if (ratio != null && ratio < 0.9) notes.push('IF runs below memory clock — latency may be elevated.');
    if (ratio != null && ratio >= 1) notes.push('IF matched or above memory clock — good for latency-sensitive workloads.');
  }
  if (hardware.ccds && hardware.ccds > 1) {
    notes.push(`Multi-CCD topology (${hardware.ccds} CCDs) — inter-CCD latency matters for some workloads.`);
  }
  return {
    infinityFabricMhz: ifMhz,
    memoryClockMhz: memMhz,
    ccds: hardware.ccds,
    notes,
  };
}