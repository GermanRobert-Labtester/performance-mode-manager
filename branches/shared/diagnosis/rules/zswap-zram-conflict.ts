import type { DiagnosisContext, Finding } from '../finding.js';
import { signalFixFinding } from './signal-fix-rule.js';

/** zswap+zram double-compression is a memory-path conflict, not a thermal issue. */
export function zswapZramConflictRule(context: DiagnosisContext): Finding[] {
  return signalFixFinding(Boolean(context.intelligence?.memory?.zswap?.conflict), {
    id: 'zswap-zram-conflict',
    category: 'memory',
    title: 'zswap and zram are both active',
    detail:
      context.intelligence?.memory?.zswap?.detail
      ?? 'Competing compressed swap layers increase latency and waste CPU.',
    suggestedFix: {
      label: 'Disable zswap (keep zram as the swap layer)',
      type: 'disableZswap',
      params: {},
    },
  });
}
