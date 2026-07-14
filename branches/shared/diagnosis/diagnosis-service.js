// Diagnosis layer: takes Monitoring's current readings and Tuning's current
// state, runs every rule against them, and returns the combined, severity-
// sorted Finding[]. Rules live one-per-file in ./rules/ so adding one is an
// additive change, not an edit to a growing function.
import monitor from '../monitoring/monitor-service.js';
import tuning from '../tuning/tuning-service.js';
import { PROFILES } from '../tuning/core-profiles.js';
import { TUNABLE_SETTINGS } from '../tuning/tunable-settings.js';
import { SEVERITY_ORDER } from './finding.js';
import { conflictingDaemonsRule } from './rules/conflicting-daemons.js';
import { profileDriftRule } from './rules/profile-drift.js';
import { thermalRule } from './rules/thermal.js';
import { swapPressureRule } from './rules/swap-pressure.js';
import { batteryMismatchRule } from './rules/battery-mismatch.js';

const RULES = [
  conflictingDaemonsRule,
  profileDriftRule,
  thermalRule,
  swapPressureRule,
  batteryMismatchRule,
];

export class DiagnosisService {
  async getFindings() {
    try {
      const [stats, extendedStats, services] = await Promise.all([
        monitor.getSystemStats(),
        monitor.getExtendedStats(),
        monitor.getServices(),
      ]);
      const profileKey = tuning.getCurrentProfileKey();
      const profile = profileKey ? PROFILES[profileKey] : null;

      const tunableCurrentValues = {};
      for (const entry of TUNABLE_SETTINGS) {
        if (!entry.readCurrent) continue;
        tunableCurrentValues[entry.id] = await entry.readCurrent(monitor);
      }

      const context = { stats, extendedStats, services, profileKey, profile, tunableCurrentValues };
      const findings = RULES.flatMap(rule => rule(context));
      return findings.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
    } catch (e) {
      console.error('Error computing diagnosis findings:', e);
      return [];
    }
  }

  async applyFix(findingId) {
    try {
      const findings = await this.getFindings();
      const finding = findings.find(f => f.id === findingId);
      if (!finding?.suggestedFix) return { success: false, error: 'No fix available for this finding' };
      const result = await finding.suggestedFix.action();
      return result ?? { success: true };
    } catch (e) {
      return { success: false, error: e.message };
    }
  }
}

export default new DiagnosisService();
