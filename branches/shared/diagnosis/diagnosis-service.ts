// Diagnosis layer: takes Monitoring's current readings and Tuning's current
// state, runs every rule against them, and returns the combined, severity-
// sorted Finding[]. Rules live one-per-file in ./rules/ so adding one is an
// additive change, not an edit to a growing function.
import monitor from '../monitoring/monitor-service.js';
import tuning from '../tuning/tuning-service.js';
import { PROFILES } from '../tuning/core-profiles.js';
import { TUNABLE_SETTINGS, type TunableSetting } from '../tuning/tunable-settings.js';
import { SEVERITY_ORDER } from './finding.js';
import type { DiagnosisContext, DiagnosisRule, Finding } from './finding.js';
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

type MonitorDependency = Pick<
  typeof monitor,
  | 'getSystemStats'
  | 'getExtendedStats'
  | 'getServices'
  | 'readCpuDetails'
  | 'readSwappiness'
  | 'readPageCluster'
>;

interface TuningDependency {
  getCurrentProfileKey?: () => string | null;
}

type DiagnosisProfile = NonNullable<DiagnosisContext['profile']>;

interface DiagnosisServiceOptions {
  monitor?: MonitorDependency;
  tuning?: TuningDependency;
  profiles?: Record<string, DiagnosisProfile>;
  tunableSettings?: readonly TunableSetting[];
  rules?: DiagnosisRule[];
}

function asObjectField<T extends object>(value: unknown, fallback: T): T {
  return value && typeof value === 'object' ? (value as T) : fallback;
}

function normalizeContext(raw: Partial<DiagnosisContext>): DiagnosisContext {
  const empty = {} as const;
  return {
    stats: asObjectField(raw.stats, empty),
    extendedStats: asObjectField(raw.extendedStats, empty),
    services: Array.isArray(raw.services)
      ? raw.services.filter((service) => service && typeof service === 'object')
      : [],
    profileKey: typeof raw.profileKey === 'string' ? raw.profileKey : null,
    profile: raw.profile && typeof raw.profile === 'object'
      ? (raw.profile as DiagnosisContext['profile'])
      : null,
    tunableCurrentValues: asObjectField(raw.tunableCurrentValues, empty),
    tunableReadErrors: Array.isArray(raw.tunableReadErrors) ? raw.tunableReadErrors : [],
    intelligence: asObjectField(raw.intelligence, empty),
    governance: asObjectField(raw.governance, empty),
    platformHealth: asObjectField(raw.platformHealth, empty),
    linuxSurface: asObjectField(raw.linuxSurface, empty),
    linuxWide: asObjectField(raw.linuxWide, empty),
    linuxDeep: asObjectField(raw.linuxDeep, empty),
    linuxV3: asObjectField(raw.linuxV3, empty),
    linuxV4: asObjectField(raw.linuxV4, empty),
    linuxV5: asObjectField(raw.linuxV5, empty),
    linuxV6: asObjectField(raw.linuxV6, empty),
    linuxV7: asObjectField(raw.linuxV7, empty),
  };
}

function normalizeServices(value: unknown): DiagnosisContext['services'] {
  if (!Array.isArray(value)) return [];
  const services: DiagnosisContext['services'] = [];
  for (const service of value) {
    if (!service || typeof service !== 'object') continue;
    const name = Reflect.get(service, 'name');
    const active = Reflect.get(service, 'active');
    if (typeof name !== 'string' || typeof active !== 'boolean') continue;
    services.push({ name, active });
  }
  return services;
}

/**
 * Race an optional heavy collector against a deadline, resolving `{}` on
 * timeout so the diagnosis pipeline never stalls. Promise.race does not
 * cancel losers, so the timer is cleared once settled and unref'd —
 * otherwise every successful run would log a false "timed out" warning
 * up to `ms` later and hold the event loop open (matches the pattern in
 * perf/async.js withTimeout). Exported for tests.
 */
export function snapshotWithTimeout<T>(
  promise: Promise<T>,
  ms: number,
  label: string,
  warn: (message: string) => void = logWarn,
): Promise<T | Record<string, never>> {
  let timer: NodeJS.Timeout | undefined;
  const deadline = new Promise<Record<string, never>>((resolve) => {
    timer = setTimeout(() => {
      warn(`Diagnosis snapshot timed out: ${label}`);
      resolve({});
    }, ms);
    timer.unref?.();
  });
  return Promise.race([promise, deadline]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

function isFinding(item: unknown): item is Finding {
  if (!item || typeof item !== 'object') return false;
  return (
    typeof Reflect.get(item, 'id') === 'string' &&
    typeof Reflect.get(item, 'title') === 'string' &&
    ['critical', 'warning', 'info'].includes(String(Reflect.get(item, 'severity')))
  );
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export class DiagnosisService {
  declare monitor: MonitorDependency;
  declare tuning: TuningDependency;
  declare profiles: Record<string, DiagnosisProfile>;
  declare tunableSettings: readonly TunableSetting[];
  declare rules: DiagnosisRule[];

  constructor({
    monitor: monitorDep = monitor,
    tuning: tuningDep = tuning,
    profiles = PROFILES,
    tunableSettings = TUNABLE_SETTINGS,
    rules = DEFAULT_RULES,
  }: DiagnosisServiceOptions = {}) {
    // Dependencies are injectable so unit tests do not need real /proc or systemd.
    this.monitor = monitorDep;
    this.tuning = tuningDep;
    this.profiles = profiles;
    this.tunableSettings = tunableSettings;
    this.rules = [...rules];
  }

  registerRule(rule: DiagnosisRule): boolean {
    if (typeof rule !== 'function') return false;
    this.rules.push(rule);
    return true;
  }

  setRules(rules: unknown): void {
    if (!Array.isArray(rules)) return;
    this.rules = rules.filter((rule): rule is DiagnosisRule => typeof rule === 'function');
  }

  runRule(rule: DiagnosisRule, context: DiagnosisContext): Finding[] {
    try {
      const result = rule(context);
      if (!Array.isArray(result)) return [];
      return result.filter(isFinding);
    } catch (error) {
      logWarn('Diagnosis rule failed:', rule?.name || 'anonymous', error);
      return [
        {
          id: `rule-error-${rule?.name || 'anonymous'}`,
          severity: 'info',
          category: 'diagnosis',
          title: 'A diagnosis check failed',
          detail: errorMessage(error),
        },
      ];
    }
  }

  private async readTunables(): Promise<{
    tunableCurrentValues: Record<string, unknown>;
    tunableReadErrors: string[];
  }> {
    const tunableCurrentValues: Record<string, unknown> = {};
    const tunableReadErrors: string[] = [];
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
    return { tunableCurrentValues, tunableReadErrors };
  }

  private async collectEnrichmentSnapshots(profileKey: string | null) {
    const withTimeout = snapshotWithTimeout;
    // Heavy optional collectors must not stall the diagnosis pipeline forever.
    const [
      intelligence,
      governanceSnapshot,
      platformHealthSnapshot,
      linuxSurfaceSnapshot,
      linuxWideSnapshot,
      linuxDeepSnapshot,
      linuxV3Snapshot,
      linuxV4Snapshot,
      linuxV5Snapshot,
      linuxV6Snapshot,
      linuxV7Snapshot,
    ] = await Promise.all([
      systemIntelligence.getSystemIntelligence({ recordSnapshot: true, profileKey }),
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
    return {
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
    };
  }

  private appendInputFindings(
    findings: Finding[],
    {
      tunableReadErrors,
      servicesResult,
      statsResult,
      extendedResult,
    }: {
      tunableReadErrors: string[];
      servicesResult: PromiseSettledResult<unknown>;
      statsResult: PromiseSettledResult<unknown>;
      extendedResult: PromiseSettledResult<unknown>;
    },
  ): void {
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
        detail:
          servicesResult.reason instanceof Error
            ? servicesResult.reason.message
            : 'Could not query the systemd service manager.',
      });
    }
    if (statsResult.status === 'rejected' || extendedResult.status === 'rejected') {
      findings.push({
        id: 'monitor-stats-unavailable',
        severity: 'warning',
        category: 'monitoring',
        title: 'Some system statistics are unavailable',
        detail:
          'One or more monitoring sources failed. Values may be incomplete until the next refresh.',
      });
    }
  }

  async getFindings(): Promise<Finding[]> {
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
      if (statsResult.status === 'rejected') logWarn('Diagnosis input stats failed:', statsResult.reason);
      if (extendedResult.status === 'rejected') logWarn('Diagnosis input extendedStats failed:', extendedResult.reason);
      if (servicesResult.status === 'rejected') logWarn('Diagnosis input services failed:', servicesResult.reason);

      const stats = statsResult.status === 'fulfilled' ? statsResult.value : {};
      const extendedStats = extendedResult.status === 'fulfilled' ? extendedResult.value : {};
      const services = normalizeServices(servicesResult.status === 'fulfilled' ? servicesResult.value : []);
      const profileKey = this.tuning.getCurrentProfileKey?.() ?? null;
      const profile = profileKey ? this.profiles[profileKey] : null;
      const { tunableCurrentValues, tunableReadErrors } = await this.readTunables();

      let enrichment = {
        intelligence: {},
        governance: {},
        platformHealth: {},
        linuxSurface: {},
        linuxWide: {},
        linuxDeep: {},
        linuxV3: {},
        linuxV4: {},
        linuxV5: {},
        linuxV6: {},
        linuxV7: {},
      };
      try {
        enrichment = await this.collectEnrichmentSnapshots(profileKey);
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
        ...enrichment,
      });

      const findings = this.rules.flatMap((rule) => this.runRule(rule, context));
      this.appendInputFindings(findings, { tunableReadErrors, servicesResult, statsResult, extendedResult });
      return findings.sort(
        (a, b) => (SEVERITY_ORDER[a.severity] ?? 99) - (SEVERITY_ORDER[b.severity] ?? 99),
      );
    } catch (e) {
      logError('Error computing diagnosis findings:', e);
      // Never return a bare empty list on total failure — UI would treat it as "healthy".
      return [
        {
          id: 'diagnosis-unavailable',
          severity: 'critical',
          category: 'monitoring',
          title: 'Diagnostics engine failed',
          detail:
            e instanceof Error
              ? `Could not compute findings: ${e.message}`
              : 'Could not compute findings. Retry after checking system monitors.',
        },
      ];
    }
  }
}

export default new DiagnosisService();
