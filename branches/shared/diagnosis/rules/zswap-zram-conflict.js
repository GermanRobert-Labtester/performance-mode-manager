export function zswapZramConflictRule(context) {
  const conflict = context.intelligence?.memory?.zswap;
  if (!conflict?.conflict) return [];
  return [{
    id: 'zswap-zram-conflict',
    severity: 'warning',
    category: 'memory',
    title: 'zswap and zram are both active',
    detail: conflict.detail ?? 'Competing compressed swap layers increase latency and waste CPU.',
    suggestedFix: {
      label: 'Disable zswap (keep zram as the swap layer)',
      type: 'disableZswap',
      params: {},
    },
  }];
}