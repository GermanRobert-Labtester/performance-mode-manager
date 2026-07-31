import type { DiagnosisContext, Finding } from '../finding.js';

export function ioSchedulerSuboptimalRule(context: DiagnosisContext): Finding[] {
  const devices = context.intelligence?.storage?.suboptimalSchedulers ?? [];
  if (!devices.length) return [];
  const worst = devices[0];
  return [
    {
      id: 'io-scheduler-suboptimal',
      severity: 'info',
      category: 'storage',
      title: `Suboptimal I/O scheduler on ${worst.name}`,
      detail: `${worst.deviceClass.toUpperCase()} device uses "${worst.scheduler}" but "${worst.recommendation.suggested}" is recommended. ${worst.recommendation.reason}`,
      suggestedFix: {
        label: `Set ${worst.name} scheduler to ${worst.recommendation.suggested}`,
        type: 'applyIoScheduler',
        params: { device: worst.name, scheduler: worst.recommendation.suggested },
      },
    },
  ];
}
