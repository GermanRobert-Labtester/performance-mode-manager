// Cgroup governance collectors (part 2) — PSI monitors.
import {
  readSys, makeFeature,
} from './helpers.js';
import {
  parsePressureFile,
  summarizeResourcePsi,
} from '../monitoring/psi-intelligence.js';

async function monitorPsiResource(
  resource: 'memory' | 'cpu' | 'io',
  featureId: number,
  narrative: (summary: ReturnType<typeof summarizeResourcePsi>, available: boolean) => string,
  advice: (summary: ReturnType<typeof summarizeResourcePsi>) => string[],
  statusOf: (summary: ReturnType<typeof summarizeResourcePsi>, available: boolean) => string,
) {
  const psi = parsePressureFile(await readSys(`/proc/pressure/${resource}`));
  const summary = summarizeResourcePsi(resource, psi);
  const available = psi.some != null || psi.full != null;
  return {
    available,
    features: {
      [featureId]: makeFeature(
        statusOf(summary, available) as 'ok' | 'warning' | 'error' | 'unavailable' | 'info',
        summary,
        narrative(summary, available),
        advice(summary),
      ),
    },
  };
}

export async function monitorPsiMemory() {
  return monitorPsiResource(
    'memory',
    73,
    (summary, available) => available
      ? `PSI memory: some avg10=${summary.some?.avg10?.toFixed?.(2) ?? 'n/a'}%, full avg10=${summary.full?.avg10?.toFixed?.(2) ?? 'n/a'}%`
      : '/proc/pressure/memory unavailable',
    summary => summary.level !== 'ok' ? ['Review memory pressure; consider zram sizing or closing RSS-heavy apps'] : [],
    (summary, available) => {
      if (!available) return 'unavailable';
      if (summary.level === 'critical') return 'error';
      if (summary.level === 'warning') return 'warning';
      return 'ok';
    },
  );
}

export async function monitorPsiCpu() {
  return monitorPsiResource(
    'cpu',
    74,
    (summary, available) => available
      ? `PSI CPU: peak avg10=${summary.peakAvg10?.toFixed?.(2) ?? 'n/a'}%`
      : '/proc/pressure/cpu unavailable',
    summary => summary.level === 'warning' ? ['CPU scheduling stalls — inspect RT tasks and cgroup cpu.max'] : [],
    (summary, available) => available ? (summary.level === 'warning' ? 'warning' : 'ok') : 'unavailable',
  );
}

export async function monitorPsiIo() {
  return monitorPsiResource(
    'io',
    75,
    (summary, available) => available
      ? `PSI I/O: peak avg10=${summary.peakAvg10?.toFixed?.(2) ?? 'n/a'}%`
      : '/proc/pressure/io unavailable',
    summary => summary.level === 'warning' ? ['I/O stalls detected — review ionice, block scheduler, and swap churn'] : [],
    (summary, available) => available ? (summary.level === 'warning' ? 'warning' : 'ok') : 'unavailable',
  );
}

export {
  detectCgroupCpuThrottle,
  auditOomGroupPolicy,
  monitorMemoryHighBreaches,
} from './cgroup-governance-collectors-part3.js';
