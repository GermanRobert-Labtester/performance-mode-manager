import type { DiagnosisContext, Finding } from '../finding.js';
import { linuxVersionRiskFindings } from './linux-version-risk.js';

export function linuxV6RiskRule(context: Pick<DiagnosisContext, 'linuxV6'>): Finding[] {
  const v6 = context.linuxV6;
  return linuxVersionRiskFindings(
    v6?.crossSubsystem,
    v6?.crossSubsystem?.peripherals,
    {
      id: 'linux-v6-cross-risk',
      title: 'Linux V6 desktop/peripheral risk elevated',
      navTarget: 'nav.linuxV6',
      dashboardLabel: 'Open Linux V6 dashboard',
      versionLabel: 'V6',
    },
  );
}

export default linuxV6RiskRule;
