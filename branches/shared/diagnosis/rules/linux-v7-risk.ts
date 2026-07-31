import type { DiagnosisContext, Finding } from '../finding.js';
import { linuxVersionRiskFindings } from './linux-version-risk.js';

export function linuxV7RiskRule(context: Pick<DiagnosisContext, 'linuxV7'>): Finding[] {
  const v7 = context.linuxV7;
  return linuxVersionRiskFindings(
    v7?.crossSubsystem,
    v7?.crossSubsystem?.tracing,
    {
      id: 'linux-v7-cross-risk',
      title: 'Linux V7 developer-tools risk elevated',
      navTarget: 'nav.linuxV7',
      dashboardLabel: 'Open Linux V7 dashboard',
      versionLabel: 'V7',
    },
  );
}

export default linuxV7RiskRule;
