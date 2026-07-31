import type { DiagnosisContext, Finding } from '../finding.js';

export function bootRegressionRule(context: DiagnosisContext): Finding[] {
  const diff = context.intelligence?.boot?.diff;
  if (!diff || !diff.regressions?.length || (diff.totalDeltaSec ?? 0) < 1) return [];
  const top = diff.regressions[0];
  const totalDeltaSec = diff.totalDeltaSec ?? 0;
  const finding: Finding = {
    id: 'boot-regression',
    severity: 'info',
    category: 'boot',
    title: `Boot slowed by ${totalDeltaSec.toFixed(1)}s since last snapshot`,
    detail: `Largest regression: ${top.unit} (+${top.deltaSec.toFixed(1)}s). Review boot optimizations in the Intelligence tab.`,
  };
  const hint = context.intelligence?.boot?.optimizations?.[0];
  if (hint?.action === 'mask') {
    const serviceName = hint.unit.replace(/\.service$/, '');
    finding.suggestedFix = {
      label: `Mask ${serviceName} to save ~${Math.round(hint.estimatedSavingSec)}s`,
      type: 'maskService',
      params: { name: serviceName },
    };
  }
  return [finding];
}
