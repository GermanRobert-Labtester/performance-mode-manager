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
import { i2cTimeoutRule } from './rules/i2c-timeout.js';
import { kernelLogPatternsRule } from './rules/kernel-log-patterns.js';
import { sleepStateRule } from './rules/sleep-state.js';
import { storageHealthRiskRule } from './rules/storage-health-risk.js';
import { selinuxRepairRule } from './rules/selinux-repair.js';
import { pipewireAudioRule } from './rules/pipewire-audio.js';
import { systemdResilienceRule } from './rules/systemd-resilience.js';
import { firmwareReadinessRule } from './rules/firmware-readiness.js';
import systemIntelligence from '../monitoring/system-intelligence-service.js';
import governance from '../monitoring/governance-service.js';
import platformHealth from '../monitoring/platform-health-service.js';
import linuxSurface from '../monitoring/linux-surface-service.js';
import linuxWide from '../monitoring/linux-wide-service.js';
import { getLinuxDeepSnapshot } from '../linux-deep/index.js';
import { getLinuxV3Snapshot } from '../linux-v3/index.js';
import { getLinuxV4Snapshot } from '../linux-v4/index.js';
import { getLinuxV5Snapshot } from '../linux-v5/index.js';
import { getLinuxV6Snapshot } from '../linux-v6/index.js';
import { getLinuxV7Snapshot } from '../linux-v7/index.js';
import { memoryManagementRule } from './rules/memory-management.js';
import { linuxDeepRiskRule } from './rules/linux-deep-risk.js';
import { linuxV3RiskRule } from './rules/linux-v3-risk.js';
import { linuxV4RiskRule } from './rules/linux-v4-risk.js';
import { linuxV5RiskRule } from './rules/linux-v5-risk.js';
import { linuxV6RiskRule } from './rules/linux-v6-risk.js';
import { linuxV7RiskRule } from './rules/linux-v7-risk.js';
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
  i2cTimeoutRule,
  kernelLogPatternsRule,
  sleepStateRule,
  storageHealthRiskRule,
  selinuxRepairRule,
  pipewireAudioRule,
  systemdResilienceRule,
  firmwareReadinessRule,
  memoryManagementRule,
  linuxDeepRiskRule,
  linuxV3RiskRule,
  linuxV4RiskRule,
  linuxV5RiskRule,
  linuxV6RiskRule,
  linuxV7RiskRule,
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
    platformHealth: raw.platformHealth && typeof raw.platformHealth === 'object' ? raw.platformHealth : {},
    linuxSurface: raw.linuxSurface && typeof raw.linuxSurface === 'object' ? raw.linuxSurface : {},
    linuxWide: raw.linuxWide && typeof raw.linuxWide === 'object' ? raw.linuxWide : {},
    linuxDeep: raw.linuxDeep && typeof raw.linuxDeep === 'object' ? raw.linuxDeep : {},
    linuxV3: raw.linuxV3 && typeof raw.linuxV3 === 'object' ? raw.linuxV3 : {},
    linuxV4: raw.linuxV4 && typeof raw.linuxV4 === 'object' ? raw.linuxV4 : {},
    linuxV5: raw.linuxV5 && typeof raw.linuxV5 === 'object' ? raw.linuxV5 : {},
    linuxV6: raw.linuxV6 && typeof raw.linuxV6 === 'object' ? raw.linuxV6 : {},
    linuxV7: raw.linuxV7 && typeof raw.linuxV7 === 'object' ? raw.linuxV7 : {},
  };
}

/**
 * Race an optional heavy collector against a deadline, resolving `{}` on
 * timeout so the diagnosis pipeline never stalls. Promise.race does not
 * cancel losers, so the timer is cleared once settled and unref'd —
 * otherwise every successful run would log a false "timed out" warning
 * up to `ms` later and hold the event loop open (matches the pattern in
 * perf/async.js withTimeout). Exported for tests.
 */
export function snapshotWithTimeout(promise, ms, label, warn = logWarn) {
  let timer;
  const deadline = new Promise(resolve => {
    timer = setTimeout(() => {
      warn(`Diagnosis snapshot timed out: ${label}`);
      resolve({});
    }, ms);
    timer.unref?.();
  });
  return Promise.race([promise, deadline]).finally(() => clearTimeout(timer));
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
      let platformHealthSnapshot = {};
      let linuxSurfaceSnapshot = {};
      let linuxWideSnapshot = {};
      let linuxDeepSnapshot = {};
      let linuxV3Snapshot = {};
      let linuxV4Snapshot = {};
      let linuxV5Snapshot = {};
      let linuxV6Snapshot = {};
      let linuxV7Snapshot = {};
      // Heavy optional collectors must not stall the diagnosis pipeline forever.
      // Core intelligence/governance still drive most rules; deep/v3/v4/v5 enrich risk.
      const withTimeout = snapshotWithTimeout;
      try {
        [intelligence, governanceSnapshot, platformHealthSnapshot, linuxSurfaceSnapshot, linuxWideSnapshot, linuxDeepSnapshot, linuxV3Snapshot, linuxV4Snapshot, linuxV5Snapshot, linuxV6Snapshot, linuxV7Snapshot] = await Promise.all([
          systemIntelligence.getSystemIntelligence({
            recordSnapshot: true,
            profileKey,
          }),
          governance.getGovernanceSnapshot(),
          withTimeout(platformHealth.getSnapshot().catch(() => ({})), 12_000, 'platformHealth'),
          withTimeout(linuxSurface.getSnapshot().catch(() => ({})), 12_000, 'linuxSurface'),
          withTimeout(linuxWide.getSnapshot().catch(() => ({})), 12_000, 'linuxWide'),
          withTimeout(getLinuxDeepSnapshot().catch(() => ({})), 15_000, 'linuxDeep'),
          withTimeout(getLinuxV3Snapshot().catch(() => ({})), 15_000, 'linuxV3'),
          withTimeout(getLinuxV4Snapshot().catch(() => ({})), 15_000, 'linuxV4'),
          withTimeout(getLinuxV5Snapshot().catch(() => ({})), 18_000, 'linuxV5'),
          withTimeout(getLinuxV6Snapshot().catch(() => ({})), 18_000, 'linuxV6'),
          withTimeout(getLinuxV7Snapshot().catch(() => ({})), 18_000, 'linuxV7'),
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
        platformHealth: platformHealthSnapshot,
        linuxSurface: linuxSurfaceSnapshot,
        linuxWide: linuxWideSnapshot,
        linuxDeep: linuxDeepSnapshot,
        linuxV3: linuxV3Snapshot,
        linuxV4: linuxV4Snapshot,
        linuxV5: linuxV5Snapshot,
        linuxV6: linuxV6Snapshot,
        linuxV7: linuxV7Snapshot,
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
      // Never return a bare empty list on total failure — UI would treat it as "healthy".
      return [{
        id: 'diagnosis-unavailable',
        severity: 'critical',
        category: 'monitoring',
        title: 'Diagnostics engine failed',
        detail: e?.message
          ? `Could not compute findings: ${e.message}`
          : 'Could not compute findings. Retry after checking system monitors.',
      }];
    }
  }
}

export default new DiagnosisService();
