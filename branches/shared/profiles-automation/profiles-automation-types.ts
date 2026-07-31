import type { PerformanceProfile } from '../tuning/core-profiles.js';

export interface AutomationTuning {
  getCurrentProfileKey?: () => string | null;
  applyProfile(profile: PerformanceProfile, profileKey: string): unknown | Promise<unknown>;
}
