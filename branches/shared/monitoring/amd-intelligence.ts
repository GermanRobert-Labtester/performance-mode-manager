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
} as const);

export type AmdApuProfileId = keyof typeof AMD_APU_PROFILES;
export type AmdApuProfile = (typeof AMD_APU_PROFILES)[AmdApuProfileId];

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
] as const);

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
] as const);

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
] as const);

const SCENARIO_PROCESS_HINTS = Object.freeze({
  gaming: ['lutris', 'steam', 'gamescope', 'wine', 'proton', 'heroic'],
  compile: ['gcc', 'g++', 'clang', 'rustc', 'cargo', 'make', 'cmake', 'ninja', 'cc1plus'],
  browser: ['firefox', 'chrome', 'chromium', 'brave', 'vivaldi'],
});

interface UnknownRecord {
  readonly [key: string]: unknown;
}

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function finiteNumber(value: unknown): number | null {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function parsedMetric(value: string | null): number | null {
  if (value == null || value.trim() === '') return null;
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function classifyAmdCpuFamily(modelName: unknown = '') {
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

export interface RyzenAdjInfo {
  readonly cpuFamily: string | null;
  readonly stapmLimitMw: number | null;
  readonly stapmValueMw: number | null;
  readonly fastLimitMw: number | null;
  readonly fastValueMw: number | null;
  readonly slowLimitMw: number | null;
  readonly slowValueMw: number | null;
  readonly tctlLimitC: number | null;
  readonly tctlValueC: number | null;
  readonly vrmCurrentMa: number | null;
  readonly vrmMaxMa: number | null;
  readonly infinityFabricMhz: number | null;
  readonly memoryClockMhz: number | null;
  readonly rawAvailable: boolean;
}

export function parseRyzenAdjInfo(text: unknown): RyzenAdjInfo {
  const raw = String(text ?? '');
  const pick = (patterns: readonly RegExp[]): number | null => {
    for (const pattern of patterns) {
      const match = pattern.exec(raw);
      if (match) return Number.parseFloat(match[1]);
    }
    return null;
  };
  const pickText = (patterns: readonly RegExp[]): string | null => {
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

export function buildRyzenadjCliArgs(profile: unknown): string[] | null {
  if (!isRecord(profile)) return null;
  const args: string[] = [];
  const pushMw = (flag: string, value: unknown): void => {
    const n = finiteNumber(value);
    if (n != null && n > 0 && n <= 120_000) args.push(`${flag}=${Math.round(n)}`);
  };
  const pushC = (flag: string, value: unknown): void => {
    const n = finiteNumber(value);
    if (n != null && n >= 60 && n <= 105) args.push(`${flag}=${Math.round(n)}`);
  };
  pushMw('--stapm-limit', profile.stapmMw);
  pushMw('--fast-limit', profile.fastLimitMw);
  pushMw('--slow-limit', profile.slowLimitMw);
  pushC('--tctl-temp', profile.tctlC);
  if (profile.vrmCurrentMa != null) pushMw('--vrm-current', profile.vrmCurrentMa);
  return args.length ? args : null;
}

export interface ApuScenarioRecommendation {
  readonly scenario: 'gaming' | 'compile' | 'battery' | 'balanced';
  readonly profileId: AmdApuProfileId;
  readonly reason: string;
}

export const APU_SCENARIO_RULES: ReadonlyArray<{
  scenario: ApuScenarioRecommendation['scenario'];
  profileId: AmdApuProfileId;
  reason: string;
  match: (has: (hints: readonly string[]) => boolean, onBattery: boolean) => boolean;
}> = [
  {
    scenario: 'gaming',
    profileId: 'gaming',
    reason: 'Game launcher/runtime detected',
    match: (has) => has(SCENARIO_PROCESS_HINTS.gaming),
  },
  {
    scenario: 'compile',
    profileId: 'compile',
    reason: 'Compiler toolchain active',
    match: (has) => has(SCENARIO_PROCESS_HINTS.compile),
  },
  {
    scenario: 'battery',
    profileId: 'battery',
    reason: 'On battery with light browser workload',
    match: (has, onBattery) => onBattery && has(SCENARIO_PROCESS_HINTS.browser) && !has(SCENARIO_PROCESS_HINTS.gaming),
  },
];


export {
  detectApuScenario,
  parseAmdPstateStatus,
  parseAmdPstateFromCmdline,
  parseAmdgpuDmesgFirmware,
  compareFirmwareOnDisk,
  parseRocmSmiSections,
  lookupAgesaIssues,
  parseAgesaFromText,
  parseAmdctlList,
  summarizeInfinityFabric,
  type AmdPstateStatus,
  type AmdctlState,
} from './amd-intelligence-more.js';
