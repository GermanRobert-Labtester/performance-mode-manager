// Markdown system health report generator.

import {
  pushFindings,
  pushGovernance,
  pushHeader,
  pushIntelligence,
  pushNextSteps,
  pushSecurity,
  pushSnapshots,
} from './health-report-sections.js';

/** Structural finding shape — intentionally loose so IPC Finding objects assign cleanly. */
export interface HealthReportFinding {
  readonly severity?: string;
  readonly title?: string;
  readonly detail?: string;
  readonly suggestedFix?: { readonly label?: string } | null;
}

export interface HealthReportStats {
  readonly cpu?: number | null;
  readonly ram?: number | null;
  readonly temp?: number | null;
  readonly power?: number | null;
}

interface HiddenTaxProcess {
  readonly name?: string;
  readonly pid?: number;
  readonly impactScore?: number | null;
  readonly cpu?: number | null;
}

interface FlatpakProcess {
  readonly appId?: string | null;
  readonly memoryBytes?: number | null;
}

export interface HealthReportInput {
  readonly generatedAt?: number;
  readonly stats?: HealthReportStats | null;
  readonly extendedStats?: {
    readonly cpuDetails?: { readonly modelName?: string | null } | null;
  } | null;
  readonly findings?: readonly HealthReportFinding[] | null;
  readonly intelligence?: {
    readonly memory?: { readonly pressure?: { readonly level?: string } } | null;
    readonly cpuThermal?: { readonly throttle?: { readonly throttling?: boolean } } | null;
    readonly network?: { readonly dns?: { readonly classification?: { readonly slow?: boolean } } } | null;
    readonly boot?: {
      readonly diff?: {
        readonly regressions?: ReadonlyArray<{ readonly unit?: string; readonly deltaSec?: number }> | null;
      } | null;
    } | null;
  } | null;
  readonly governance?: {
    readonly processes?: { readonly hiddenTax?: readonly HiddenTaxProcess[] | null } | null;
    readonly flatpak?: { readonly running?: readonly FlatpakProcess[] | null } | null;
    readonly security?: {
      readonly audit?: { readonly active?: boolean; readonly cpuPercent?: number | null } | null;
      readonly selinux?: { readonly mode?: string; readonly denialsPerHour?: number | null } | null;
    } | null;
  } | null;
  readonly profileKey?: string | null;
  readonly snapshots?: ReadonlyArray<{ readonly capturedAt?: number; readonly label?: string; readonly id?: string }> | null;
  readonly psiSection?: string | null;
}

export function buildHealthReportMarkdown({
  generatedAt = Date.now(),
  stats = {},
  extendedStats = {},
  findings = [],
  intelligence = {},
  governance = {},
  profileKey = null,
  snapshots = [],
  psiSection = null,
}: HealthReportInput = {}): string {
  const lines: string[] = [];
  const push = (text = ''): void => { lines.push(text); };
  const statsSafe = stats ?? {};
  const findingsSafe = findings ?? [];
  const intelligenceSafe = intelligence ?? {};
  const governanceSafe = governance ?? {};
  const snapshotsSafe = snapshots ?? [];

  pushHeader(push, { generatedAt, profileKey, statsSafe, extendedStats });
  pushFindings(push, findingsSafe);
  pushIntelligence(push, intelligenceSafe);
  if (psiSection) {
    push('');
    push(psiSection);
  }
  pushGovernance(push, governanceSafe);
  pushSecurity(push, governanceSafe);
  pushSnapshots(push, snapshotsSafe);
  pushNextSteps(push, findingsSafe);
  return lines.join('\n');
}

export default { buildHealthReportMarkdown };
