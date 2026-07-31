// Aggregate system health snapshot.
import { SystemHealthEnv } from './system-health-env.js';
import { buildMotdHealthScript } from './system-health-intelligence.js';
import { buildPsiMotdLine } from './psi-intelligence.js';
import psiService from './psi-service.js';

export class SystemHealthOps extends SystemHealthEnv {
  async getSystemHealthSnapshot() {
    const [
      dns, journal, usb, coredump, smart, packages, logrotate, cron,
      environment, locale, dot, sandbox, tempCache, timerGantt, restartAudit,
      kernelRing, deepMetrics,
    ] = await Promise.all([
      this.getDnsCacheStats(),
      this.getJournalUsage(),
      this.getUsbAutosuspend(),
      this.getCoredumpUsage(),
      this.getSmartHealth(),
      this.getPackageCacheAnalyzer(),
      this.getLogrotateInspector(),
      this.getCronHealth(),
      this.getEnvironmentInspector(),
      this.getLocaleTimezone(),
      this.getDnsOverTlsWizard(),
      this.getSandboxAudit(),
      this.getTempCacheAnalyzer(),
      this.getTimerGantt(),
      this.getServiceRestartAudit(),
      this.getKernelRingBuffer(),
      this.getDeepMetricsStatus(),
    ]);

    const alerts: string[] = [];
    if (dns.slow) alerts.push(`DNS cache hit rate ${dns.hitRatePct?.toFixed?.(1)}% (<50%)`);
    if (dns.multiUpstream) alerts.push('Multiple upstream DNS servers configured');
    if (journal.level === 'warning') alerts.push(`Journal usage ${journal.human} (warn threshold)`);
    if (journal.level === 'critical') alerts.push(`Journal usage ${journal.human} (critical)`);
    if ((coredump.bytes ?? 0) > 500 * 1024 * 1024) alerts.push('Coredump storage exceeds 500 MB');
    for (const d of smart.devices ?? []) {
      if (d.level === 'warning') alerts.push(`Disk ${d.device} health warning`);
    }
    if (!tempCache.tmpOnTmpfs) alerts.push('/tmp is not tmpfs — consider tmpfs mount for faster I/O');
    for (const m of kernelRing.messages ?? []) {
      if (m.match) alerts.push(`${m.match.id}: ${m.match.fix}`);
    }

    let psiLine: string | null = null;
    try {
      const system = await psiService.readSystemPressure();
      psiLine = buildPsiMotdLine(system);
    } catch {
      psiLine = null;
    }

    const motdPreview = buildMotdHealthScript({ journal, dns, smart, alerts, psiLine });

    return {
      timestamp: Date.now(),
      dns,
      journal,
      usb,
      coredump,
      smart,
      packages,
      logrotate,
      cron,
      environment,
      locale,
      dot,
      sandbox,
      tempCache,
      timerGantt,
      restartAudit,
      kernelRing,
      deepMetrics,
      alerts,
      motdPreview,
      launchProfiler: { available: deepMetrics.perf, note: 'Use perf record on app start for flamegraphs — orchestration not automated.' },
      livepatch: { available: deepMetrics.kpatch, note: 'Run kpatch list after kernel updates to verify live patch stack.' },
    };
  }
}
