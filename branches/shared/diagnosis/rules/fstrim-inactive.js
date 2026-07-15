export function fstrimInactiveRule(context) {
  const fstrim = context.intelligence?.storage?.fstrim;
  if (!fstrim || fstrim.healthy) return [];
  return [{
    id: 'fstrim-inactive',
    severity: 'warning',
    category: 'storage',
    title: 'SSD TRIM timer is not active',
    detail: fstrim.hint ?? 'fstrim.timer should run weekly on SSD systems to reclaim unused blocks.',
    suggestedFix: {
      label: 'Enable fstrim.timer',
      type: 'enableTimer',
      params: { name: 'fstrim' },
    },
  }];
}