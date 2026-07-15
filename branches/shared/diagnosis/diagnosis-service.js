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
import { zswapZramConflictRule } from './rules/zswap-zram-conflict.js';
import { memoryPsiPressureRule } from './rules/memory-psi-pressure.js';
import { zramVmTuningRule } from './rules/zram-vm-tuning.js';
import { ioSchedulerSuboptimalRule } from './rules/io-scheduler-suboptimal.js';
import { fstrimInactiveRule } from './rules/fstrim-inactive.js';
import { bootRegressionRule } from './rules/boot-regression.js';
import { thermalThrottleRule } from './rules/thermal-throttle.js';
import { governorMismatchRule } from './rules/governor-mismatch.js';
import { dnsSlowRule } from './rules/dns-slow.js';
import { networkSysctlSuboptimalRule } from './rules/network-sysctl-suboptimal.js';
import { hiddenTaxProcessesRule } from './rules/hidden-tax-processes.js';
import { auditOverheadRule } from './rules/audit-overhead.js';
import { selinuxDenialRateRule } from './rules/selinux-denial-rate.js';
import systemIntelligence from '../monitoring/system-intelligence-service.js';
import governance from '../monitoring/governance-service.js';
import { warn as logWarn, error as logError } from '../log.js';

const DEFAULT_RULES = [
  conflictingDaemonsRule,
  profileDriftRule,
  thermalRule,
  swapPressureRule,
  batteryMismatchRule,
  zswapZramConflictRule,
  memoryPsiPressureRule,
  zramVmTuningRule,
  ioSchedulerSuboptimalRule,
  fstrimInactiveRule,
  bootRegressionRule,
  thermalThrottleRule,
  governorMismatchRule,
  dnsSlowRule,
  networkSysctlSuboptimalRule,
  hiddenTaxProcessesRule,
  auditOverheadRule,
  selinuxDenialRateRule,
];

function asObject(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function normalizeContext(raw) {
  return {
    stats: asObject(raw.stats),
    extendedStats: asObject(raw.extendedStats),
    services: asArray(raw.services).filter(s => s && typeof s === 'object'),
    profileKey: typeof raw.profileKey === 'string' ? raw.profileKey : null,
    profile: raw.profile && typeof raw.profile === 'object' ? raw.profile : null,
    tunableCurrentValues: asObject(raw.tunableCurrentValues),
    tunableReadErrors: asArray(raw.tunableReadErrors),
    intelligence: raw.intelligence && typeof raw.intelligence === 'object' ? raw.intelligence : {},
    governance: raw.governance && typeof raw.governance === 'object' ? raw.governance : {},
  };
}

function isFinding(item) {
  return item
    && typeof item === 'object'
    && typeof item.id === 'string'
    && typeof item.title === 'string'
    && typeof item.severity === 'string';
}

export class DiagnosisService {
  constructor({
    monitor: monitorDep = monitor,
    tuning: tuningDep = tuning,
    profiles = PROFILES,
    tunableSettings = TUNABLE_SETTINGS,
    rules = DEFAULT_RULES
  } = {}) {
    // Dependencies are injectable so unit tests do not need real /proc or systemd.
    this.monitor = monitorDep;
    this.tuning = tuningDep;
    this.profiles = profiles;
    this.tunableSettings = tunableSettings;
    this.rules = [...rules];
  }

  registerRule(rule) {
    if (typeof rule !== 'function') return false;
    this.rules.push(rule);
    return true;
  }

  setRules(rules) {
    if (!Array.isArray(rules)) return;
    this.rules = rules.filter(rule => typeof rule === 'function');
  }

  runRule(rule, context) {
    try {
      const result = rule(context);
      if (!Array.isArray(result)) return [];
      return result.filter(isFinding);
    } catch (error) {
      logWarn('Diagnosis rule failed:', rule?.name || 'anonymous', error);
      return [{
        id: `rule-error-${rule?.name || 'anonymous'}`,
        severity: 'info',
        category: 'diagnosis',
        title: 'A diagnosis check failed',
        detail: error?.message || String(error)
      }];
    }
  }

  async getFindings() {
    try {
      if (!this.monitor || !this.tuning) {
        logError('DiagnosisService is missing monitor/tuning dependencies');
        return [];
      }

      const [statsResult, extendedResult, servicesResult] = await Promise.allSettled([
        this.monitor.getSystemStats(),
        this.monitor.getExtendedStats(),
        this.monitor.getServices(),
      ]);
      const rejectedInputs = [
        ['stats', statsResult],
        ['extendedStats', extendedResult],
        ['services', servicesResult],
      ].filter(([, result]) => result.status === 'rejected');
      for (const [name, result] of rejectedInputs) {
        logWarn(`Diagnosis input ${name} failed:`, result.reason);
      }
      const stats = statsResult.status === 'fulfilled' ? statsResult.value : {};
      const extendedStats = extendedResult.status === 'fulfilled' ? extendedResult.value : {};
      const services = servicesResult.status === 'fulfilled' ? servicesResult.value : [];
      const profileKey = this.tuning.getCurrentProfileKey?.() ?? null;
      const profile = profileKey ? this.profiles[profileKey] : null;

      const tunableCurrentValues = {};
      const tunableReadErrors = [];
      for (const entry of this.tunableSettings) {
        if (!entry?.readCurrent || typeof entry.id !== 'string') continue;
        try {
          tunableCurrentValues[entry.id] = await entry.readCurrent(this.monitor);
        } catch (error) {
          logWarn(`Diagnosis could not read tunable ${entry.id}:`, error);
          tunableCurrentValues[entry.id] = null;
          tunableReadErrors.push(entry.id);
        }
      }

      let intelligence = {};
      let governanceSnapshot = {};
      try {
        [intelligence, governanceSnapshot] = await Promise.all([
          systemIntelligence.getSystemIntelligence({
            recordSnapshot: true,
            profileKey,
          }),
          governance.getGovernanceSnapshot(),
        ]);
      } catch (error) {
        logWarn('Diagnosis intelligence/governance snapshot failed:', error);
      }

      const context = normalizeContext({
        stats,
        extendedStats,
        services,
        profileKey,
        profile,
        tunableCurrentValues,
        tunableReadErrors,
        intelligence,
        governance: governanceSnapshot,
      });

      const findings = this.rules.flatMap(rule => this.runRule(rule, context));

      if (tunableReadErrors.length > 0) {
        findings.push({
          id: 'tunable-read-partial',
          severity: 'info',
          category: 'monitoring',
          title: 'Some tuning values could not be read',
          detail: `Unable to sample: ${tunableReadErrors.join(', ')}. Profile drift checks for those settings may be incomplete.`,
        });
      }
      if (servicesResult.status === 'rejected') {
        findings.push({
          id: 'monitor-services-unavailable',
          severity: 'warning',
          category: 'monitoring',
          title: 'Service monitoring is unavailable',
          detail: servicesResult.reason?.message || 'Could not query the systemd service manager.',
        });
      }
      if (statsResult.status === 'rejected' || extendedResult.status === 'rejected') {
        findings.push({
          id: 'monitor-stats-unavailable',
          severity: 'warning',
          category: 'monitoring',
          title: 'Some system statistics are unavailable',
          detail: 'One or more monitoring sources failed. Values may be incomplete until the next refresh.',
        });
      }
      return findings.sort((a, b) =>
        (SEVERITY_ORDER[a.severity] ?? 99) - (SEVERITY_ORDER[b.severity] ?? 99));
    } catch (e) {
      logError('Error computing diagnosis findings:', e);
      return [];
    }
  }
}

export default new DiagnosisService();
