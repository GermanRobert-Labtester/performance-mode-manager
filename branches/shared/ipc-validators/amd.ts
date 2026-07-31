export const RYZENADJ_PROFILE_IDS = new Set(['gaming', 'battery', 'compile']);

export const AMD_GPU_DPM_LEVELS = new Set([
  'auto',
  'low',
  'high',
  'manual',
  'profile_standard',
  'profile_min_sclk',
  'profile_min_mclk',
  'profile_peak',
]);

export const AMD_PSTATE_MODES = new Set(['active', 'passive', 'guided']);

export function asRyzenadjProfileId(value: unknown): string | null {
  if (typeof value !== 'string' || !RYZENADJ_PROFILE_IDS.has(value)) return null;
  return value;
}

export function asAmdGpuCard(value: unknown): string | null {
  if (typeof value !== 'string' || !/^card\d+$/.test(value)) return null;
  return value;
}

export function asAmdGpuDpmLevel(value: unknown): string | null {
  if (typeof value !== 'string' || !AMD_GPU_DPM_LEVELS.has(value)) return null;
  return value;
}

export function asAmdPstateMode(value: unknown): string | null {
  if (typeof value !== 'string' || !AMD_PSTATE_MODES.has(value)) return null;
  return value;
}
