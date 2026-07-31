// Render + action helpers for System Health screen.
import { sensitiveAuth } from '../../shared/tuning/sensitive-auth.js';
import systemHealthTuning from '../../shared/tuning/system-health-tuning-service.js';
import { failureText } from './result-text.js';
import { printHealthBody, printHealthTail } from './health-panels-body.js';

type Host = {
  theme: { bold: string; dim: string; reset: string };
  severityPrefix(level: string): string;
  showSuccess(msg: string): void;
  showError(msg: string): void;
  delay(ms: number): Promise<unknown>;
};

export function printHealthPanels(host: Host, snap: Record<string, unknown> | null): void {
  if (!snap) return;
  printHealthBody(host, snap);
  printHealthTail(host, snap);
}

async function reportTuning(host: Host, result: { success?: boolean }, ok: string, fail: string): Promise<void> {
  if (result.success) host.showSuccess(ok);
  else host.showError(failureText(result, fail));
  await host.delay(1200);
}

export async function handleHealthAction(host: Host, answer: string, snap: { motdPreview?: string } | null): Promise<void> {
  if (answer === 'r') return;
  if (answer === 'v') {
    await reportTuning(host, await systemHealthTuning.vacuumJournal('500M', sensitiveAuth), 'Journal vacuum complete', 'Vacuum failed');
    return;
  }
  if (answer === 'p') {
    await reportTuning(host, await systemHealthTuning.purgeCoredumps(sensitiveAuth), 'Coredumps purged', 'Purge failed');
    return;
  }
  if (answer === 'm' && snap?.motdPreview) {
    const result = await systemHealthTuning.installMotdScript(snap.motdPreview, sensitiveAuth);
    if (result.success) {
      const path = 'path' in result && typeof result.path === 'string' ? result.path : undefined;
      const userCopy = 'userCopy' in result && typeof result.userCopy === 'string' ? result.userCopy : undefined;
      host.showSuccess(`MOTD installed: ${path ?? userCopy ?? 'ok'}`);
    } else {
      host.showError(failureText(result, 'MOTD failed'));
    }
    await host.delay(1200);
    return;
  }
  if (answer === 'c') {
    await reportTuning(host, await systemHealthTuning.cleanPackageCache('dnf', sensitiveAuth), 'DNF cache cleaned', 'Clean failed');
    return;
  }
  if (answer === 'd') {
    await reportTuning(host, await systemHealthTuning.applyDnsOverTls('cloudflare', sensitiveAuth), 'DNS-over-TLS configured', 'DoT failed');
  }
}
