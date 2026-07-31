// Slider bounds derived from TUNABLE_SETTINGS validate() — single source of truth.

import { TUNABLE_SETTINGS } from './tunable-settings.js';

export type SliderSettingId =
  | 'swappiness'
  | 'pageCluster'
  | 'vmDirtyRatio'
  | 'vmDirtyBackgroundRatio'
  | 'gpuPowerPercent';

interface SliderBounds {
  readonly min: number;
  readonly max: number;
  readonly default: number;
  readonly safeMin: number;
  readonly safeMax: number;
}

export interface SliderMetadata extends SliderBounds {
  readonly id: SliderSettingId;
  readonly validationSource: 'tunable-setting' | 'companion-setting' | 'preview-only';
  readonly validate: (value: unknown) => boolean;
}

const NUMERIC_SLIDERS: Readonly<Record<SliderSettingId, SliderBounds>> = {
  swappiness: { min: 0, max: 200, default: 60, safeMin: 10, safeMax: 180 },
  pageCluster: { min: 0, max: 3, default: 0, safeMin: 0, safeMax: 0 },
  vmDirtyRatio: { min: 1, max: 100, default: 20, safeMin: 5, safeMax: 40 },
  vmDirtyBackgroundRatio: { min: 0, max: 100, default: 10, safeMin: 3, safeMax: 20 },
  gpuPowerPercent: { min: 0, max: 100, default: 100, safeMin: 50, safeMax: 100 },
};

function isSliderId(value: unknown): value is SliderSettingId {
  return typeof value === 'string' && Object.hasOwn(NUMERIC_SLIDERS, value);
}

interface TunableSetting {
  readonly id: string;
  readonly validate: (value: unknown, allSettings?: Readonly<Record<string, unknown>>) => unknown;
}

function isTunableSetting(value: unknown): value is TunableSetting {
  if (typeof value !== 'object' || value === null) return false;
  return typeof Reflect.get(value, 'id') === 'string'
    && typeof Reflect.get(value, 'validate') === 'function';
}

export function getSliderMetadata(settingId: unknown): SliderMetadata | null {
  const settings: unknown = TUNABLE_SETTINGS;
  if (!isSliderId(settingId) || !Array.isArray(settings)) return null;
  const entry = settings.find(candidate => isTunableSetting(candidate) && candidate.id === settingId);
  const bounds = NUMERIC_SLIDERS[settingId];
  if (settingId === 'vmDirtyBackgroundRatio') {
    return {
      id: settingId,
      ...bounds,
      validationSource: 'companion-setting',
      validate: value => Number.isSafeInteger(value) && Number(value) >= bounds.min && Number(value) <= bounds.max,
    };
  }
  if (settingId === 'gpuPowerPercent') {
    return {
      id: settingId,
      ...bounds,
      validationSource: 'preview-only',
      validate: value => Number.isSafeInteger(value) && Number(value) >= bounds.min && Number(value) <= bounds.max,
    };
  }
  if (!isTunableSetting(entry)) return null;
  return {
    id: settingId,
    ...bounds,
    validationSource: 'tunable-setting',
    validate: (value: unknown): boolean => entry.validate(
      value,
      settingId === 'vmDirtyRatio' && typeof value === 'number'
        ? { vmDirtyBackgroundRatio: Math.min(5, value) }
        : undefined,
    ) === true,
  };
}

export function listSliderMetadata(): SliderMetadata[] {
  return Object.keys(NUMERIC_SLIDERS).flatMap((settingId) => {
    const metadata = getSliderMetadata(settingId);
    return metadata ? [metadata] : [];
  });
}

export function isDangerousValue(meta: SliderMetadata | null | undefined, value: unknown): boolean {
  if (!meta || typeof value !== 'number' || !Number.isFinite(value)) return true;
  if (!meta.validate(value)) return true;
  return value < meta.safeMin || value > meta.safeMax;
}

export function clampSliderValue(meta: SliderMetadata | null | undefined, value: unknown): number {
  if (!meta) return typeof value === 'number' && Number.isFinite(value) ? value : 0;
  const numeric = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(numeric)) return meta.default;
  return Math.min(meta.max, Math.max(meta.min, numeric));
}
