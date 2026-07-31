// Typed multi-profile quick-switcher with labelled optimisation bundles.

import { PROFILES, type PerformanceProfile } from '../tuning/core-profiles.js';

export interface NamedProfileBaseline {
  readonly bootTimeMs?: number | null;
  readonly psiCpu?: number | null;
  readonly thermalIdle?: number | null;
}

export interface NamedProfileSettings {
  readonly epp?: string;
  readonly swappiness?: number;
  readonly audioPowerSave?: boolean;
  readonly scheduler?: string;
  readonly realtimeHint?: boolean;
  readonly disableNotifications?: boolean;
}

export interface NamedProfile {
  readonly id: string;
  readonly label: string;
  readonly icon: string;
  readonly baseProfile: string;
  readonly settings: NamedProfileSettings;
  readonly baseline: NamedProfileBaseline;
}

export interface NamedProfileMetrics {
  readonly bootTimeMs?: number | null;
  readonly psiCpu?: number | null;
  readonly thermalIdle?: number | null;
}

export interface BaselineDeltas {
  bootTimePct?: number;
  psiCpu?: number;
  thermalIdle?: number;
}

export const NAMED_PROFILES: Readonly<Record<string, NamedProfile>> = Object.freeze({
  'battery-save': {
    id: 'battery-save',
    label: 'Battery Save',
    icon: '🔋',
    baseProfile: 'power-saver',
    settings: { epp: 'power', swappiness: 80, audioPowerSave: true },
    baseline: { bootTimeMs: null, psiCpu: null, thermalIdle: null },
  },
  gaming: {
    id: 'gaming',
    label: 'Gaming',
    icon: '🎮',
    baseProfile: 'performance',
    settings: { epp: 'performance', swappiness: 30, scheduler: 'mq-deadline' },
    baseline: {},
  },
  'audio-production': {
    id: 'audio-production',
    label: 'Audio Production',
    icon: '🎵',
    baseProfile: 'balanced',
    settings: { audioPowerSave: false, swappiness: 40, realtimeHint: true },
    baseline: {},
  },
  'compile-farm': {
    id: 'compile-farm',
    label: 'Compile Farm',
    icon: '🔨',
    baseProfile: 'extreme-performance',
    settings: { swappiness: 10, epp: 'balance_performance' },
    baseline: {},
  },
  'presentation-mode': {
    id: 'presentation-mode',
    label: 'Presentation Mode',
    icon: '📽️',
    baseProfile: 'balanced',
    settings: { disableNotifications: true, epp: 'balance_power' },
    baseline: {},
  },
});

export function resolveNamedProfile(id: string): (NamedProfile & { profile: PerformanceProfile; profileKey: string }) | null {
  const named = NAMED_PROFILES[id];
  if (!named) return null;
  const base = PROFILES[named.baseProfile];
  if (!base) return null;
  return {
    ...named,
    profile: {
      ...base,
      settings: { ...base.settings, ...named.settings },
    },
    profileKey: named.baseProfile,
  };
}

export function compareToBaseline(named: Pick<NamedProfile, 'baseline'>, metrics: NamedProfileMetrics) {
  const b = named.baseline ?? {};
  const deltas: BaselineDeltas = {};
  if (b.bootTimeMs != null && metrics.bootTimeMs != null) {
    deltas.bootTimePct = ((metrics.bootTimeMs - b.bootTimeMs) / b.bootTimeMs) * 100;
  }
  if (b.psiCpu != null && metrics.psiCpu != null) deltas.psiCpu = metrics.psiCpu - b.psiCpu;
  if (b.thermalIdle != null && metrics.thermalIdle != null) deltas.thermalIdle = metrics.thermalIdle - b.thermalIdle;
  const improved = Object.values(deltas).some(v => Number.isFinite(v) && v < 0);
  return { deltas, improved, expectedImprovement: !Object.keys(deltas).length ? null : improved };
}

export function listNamedProfiles(): NamedProfile[] {
  return Object.values(NAMED_PROFILES);
}

export default { NAMED_PROFILES, resolveNamedProfile, compareToBaseline, listNamedProfiles };
