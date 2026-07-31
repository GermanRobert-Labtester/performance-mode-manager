import {
  ZRAM_OPTIMAL_SWAPPINESS,
  ZRAM_OPTIMAL_PAGE_CLUSTER,
} from '../../monitoring/memory-intelligence.js';
import type { DiagnosisContext, Finding } from '../finding.js';

export function zramVmTuningRule(context: DiagnosisContext): Finding[] {
  const tuning = context.intelligence?.memory?.vm?.zramTuning;
  if (!tuning?.issues?.length) return [];
  const detail = tuning.issues
    .map((issue) => `${issue.key} is ${issue.current} (recommended ${issue.recommended})`)
    .join('; ');
  return [
    {
      id: 'zram-vm-tuning',
      severity: 'info',
      category: 'memory',
      title: 'zram VM knobs are not tuned for compressed swap',
      detail: `${detail}. Fedora zram setups usually use swappiness=${ZRAM_OPTIMAL_SWAPPINESS} and page-cluster=${ZRAM_OPTIMAL_PAGE_CLUSTER}.`,
      suggestedFix: {
        label: `Apply zram VM tuning (${ZRAM_OPTIMAL_SWAPPINESS}/${ZRAM_OPTIMAL_PAGE_CLUSTER})`,
        type: 'applyZramVmTuning',
        params: {},
      },
    },
  ];
}
