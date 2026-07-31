// Flags the "why is my disk thrashing" combination: heavy swap usage while
// swappiness is also set high, which actively favors moving RAM to swap.
//
// Read-only: only reads context.extendedStats/tunableCurrentValues. The
// suggested fix is data (type + params), not a call into Tuning — see
// ../../apply-fix.js.

const SWAP_USAGE_WARN_RATIO = 0.3;
const HIGH_SWAPPINESS_THRESHOLD = 80;
const RECOMMENDED_SWAPPINESS = 60;

import type { DiagnosisContext, Finding } from '../finding.js';

export function swapPressureRule(context: DiagnosisContext): Finding[] {
  const mem = context.extendedStats?.memDetails;
  const swappiness = context.tunableCurrentValues?.swappiness;
  if (!mem || !mem.swapTotal) return [];
  const zramActive =
    (context.intelligence?.memory?.zramDevices?.length ?? 0) > 0 ||
    context.intelligence?.memory?.swapEntries?.some((entry) => entry.isZram);
  if (zramActive) return [];

  const ratio = (mem.swapUsed ?? 0) / mem.swapTotal;
  if (ratio <= SWAP_USAGE_WARN_RATIO) return [];
  if (typeof swappiness !== 'number' || swappiness < HIGH_SWAPPINESS_THRESHOLD) return [];

  return [
    {
      id: 'swap-pressure',
      severity: 'warning',
      category: 'memory',
      title: `Heavy swap usage with high swappiness (${swappiness})`,
      detail:
        `${(ratio * 100).toFixed(0)}% of swap is in use while swappiness is set to ` +
        `${swappiness}, which favors moving RAM to swap. If the system feels sluggish, ` +
        `lowering swappiness will keep more in RAM.`,
      suggestedFix: {
        label: `Lower swappiness to ${RECOMMENDED_SWAPPINESS}`,
        type: 'applySetting',
        params: { key: 'swappiness', value: RECOMMENDED_SWAPPINESS },
      },
    },
  ];
}
