import type { DiagnosisContext, Finding } from '../finding.js';

export function memoryManagementRule(ctx: Pick<DiagnosisContext, 'linuxWide'>): Finding[] {
  const mem = ctx.linuxWide?.subsystems?.memory;
  if (!mem) return [];

  const findings: Finding[] = [];

  if (mem.minFree?.level === 'critical' || mem.minFree?.level === 'warning') {
    findings.push({
      id: 'min-free-kbytes-low',
      severity: mem.minFree.level === 'critical' ? 'critical' : 'warning',
      title: 'vm.min_free_kbytes reserve is low',
      detail: mem.minFree.message,
      category: 'memory',
      suggestedFix: mem.minFree.recommended
        ? {
            label: `Set vm.min_free_kbytes=${mem.minFree.recommended}`,
            type: 'applyMinFreeKbytes',
            params: { value: mem.minFree.recommended },
          }
        : null,
    });
  }

  if (mem.zswapZram?.advice?.length) {
    findings.push({
      id: 'zswap-zram-conflict-wide',
      severity: 'warning',
      title: 'zswap and zram may conflict',
      detail: mem.zswapZram.advice[0],
      category: 'memory',
    });
  }

  if (mem.swappiness?.shouldChange) {
    findings.push({
      id: 'swappiness-workload-mismatch',
      severity: 'info',
      title: 'Swappiness may not match workload',
      detail: mem.swappiness.reason,
      category: 'memory',
      suggestedFix: {
        label: `Set vm.swappiness=${mem.swappiness.recommended}`,
        type: 'applySwappiness',
        params: { value: mem.swappiness.recommended },
      },
    });
  }

  const oomTotal = mem.oomTimeline?.total ?? 0;
  if (oomTotal > 0) {
    findings.push({
      id: 'recent-oom-kills',
      severity: 'critical',
      title: 'Recent OOM kills detected',
      detail: `${oomTotal} OOM event(s) in kernel log — review OOM score dashboard.`,
      category: 'memory',
    });
  }

  if (mem.pressure?.level === 'critical' || mem.pressure?.level === 'warning') {
    findings.push({
      id: 'memory-psi-pressure-wide',
      severity: mem.pressure.level === 'critical' ? 'critical' : 'warning',
      title: 'Memory pressure stall detected',
      detail: (mem.pressure.suggestions ?? [])[0] ?? 'PSI memory pressure elevated.',
      category: 'memory',
    });
  }

  return findings;
}
