// Slider bounds derived from TUNABLE_SETTINGS validate() — single source of truth.

import { TUNABLE_SETTINGS } from './tunable-settings.js';

const NUMERIC_SLIDERS = {
  swappiness: { min: 0, max: 200, default: 60, safeMin: 10, safeMax: 180 },
  pageCluster: { min: 0, max: 3, default: 0, safeMin: 0, safeMax: 0 },
  vmDirtyRatio: { min: 1, max: 100, default: 20, safeMin: 5, safeMax: 40 },
  vmDirtyBackgroundRatio: { min: 0, max: 100, default: 10, safeMin: 3, safeMax: 20 },
  gpuPowerPercent: { min: 0, max: 100, default: 100, safeMin: 50, safeMax: 100 },
};

export function getSliderMetadata(settingId) {
  const entry = TUNABLE_SETTINGS.find(s => s.id === settingId);
  const bounds = NUMERIC_SLIDERS[settingId];
  if (!entry || !bounds) return null;
  return {
    id: settingId,
    min: bounds.min,
    max: bounds.max,
    default: bounds.default,
    safeMin: bounds.safeMin,
    safeMax: bounds.safeMax,
    validate: entry.validate,
  };
}

export function listSliderMetadata() {
  return Object.keys(NUMERIC_SLIDERS)
    .map(getSliderMetadata)
    .filter(Boolean);
}

export function isDangerousValue(meta, value) {
  if (!meta) return true;
  if (!meta.validate(value)) return true;
  return value < meta.safeMin || value > meta.safeMax;
}

export function clampSliderValue(meta, value) {
  if (!meta) return value;
  const n = Number(value);
  if (!Number.isFinite(n)) return meta.default;
  return Math.min(meta.max, Math.max(meta.min, n));
}