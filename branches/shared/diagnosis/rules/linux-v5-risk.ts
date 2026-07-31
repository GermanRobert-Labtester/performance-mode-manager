import type { DiagnosisContext, Finding } from '../finding.js';
import { linuxVersionRiskFindings } from './linux-version-risk.js';

export function linuxV5RiskRule(context: Pick<DiagnosisContext, 'linuxV5'>): Finding[] {
  const v5 = context.linuxV5;
  return linuxVersionRiskFindings(
    v5?.crossSubsystem,
    v5?.crossSubsystem?.storage,
    {
      id: 'linux-v5-cross-risk',
      title: 'Linux V5 infrastructure risk elevated',
      navTarget: 'nav.linuxV5',
      dashboardLabel: 'Open Linux V5 dashboard',
      versionLabel: 'V5',
    },
  );
}

export default linuxV5RiskRule;
