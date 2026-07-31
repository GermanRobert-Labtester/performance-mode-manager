import { analyzeI2cHealth } from '../../monitoring/i2c-health-intelligence.js';
import type { DiagnosisContext, Finding } from '../finding.js';

export function i2cTimeoutRule(
  context: {
    platformHealth: DiagnosisContext['platformHealth'];
    intelligence?: DiagnosisContext['intelligence'];
  },
): Finding[] {
  const events =
    context.platformHealth?.i2c?.recentEvents ?? context.intelligence?.i2c?.recentEvents ?? [];
  const analysis = analyzeI2cHealth({ events });
  if (!analysis.cascadeRisk && analysis.totalTimeouts === 0) return [];

  const findings: Finding[] = [];
  if (analysis.cascadeRisk) {
    findings.push({
      id: 'i2c-cascade-risk',
      severity: 'critical',
      category: 'i2c',
      title: `I2C bus timeout cascade (${analysis.totalTimeouts} events)`,
      detail: analysis.recommendation,
      confidence: analysis.confidence,
      sideEffects: analysis.sideEffects,
      suggestedFix: {
        label: 'Disable I2C designware runtime PM (kernel param)',
        type: 'applyKernelParam',
        params: { paramKey: 'i2c_designware.disable_runtime_pm', value: 'Y' },
      },
    });
  } else if (analysis.totalTimeouts > 0) {
    findings.push({
      id: 'i2c-timeout-sporadic',
      severity: 'warning',
      category: 'i2c',
      title: `Sporadic I2C timeouts (${analysis.totalTimeouts})`,
      detail: analysis.recommendation,
      confidence: analysis.confidence,
    });
  }
  return findings;
}
