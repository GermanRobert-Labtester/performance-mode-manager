// Render + action helpers for the Governance screen.
import monitor from '../../shared/monitoring/monitor-service.js';
import tuning from '../../shared/tuning/tuning-service.js';
import diagnosis from '../../shared/diagnosis/diagnosis-service.js';
import systemIntelligence from '../../shared/monitoring/system-intelligence-service.js';
import governance from '../../shared/monitoring/governance-service.js';
import cgroupLimits from '../../shared/tuning/cgroup-limits-service.js';
import configSnapshots from '../../shared/tuning/config-snapshot-service.js';
import { buildHealthReportMarkdown } from '../../shared/reporting/health-report-service.js';
import benchmarkService from '../../shared/reporting/benchmark-service.js';
import { formatBytes } from '../../shared/format.js';
import { resultField } from './result-text.js';
import fs from 'fs/promises';
import path from 'path';
import { CONFIG_DIR } from '../tui-constants.js';

type Theme = { bold: string; dim: string; reset: string; warning: string };

export function printGovernancePanels(
  theme: Theme,
  snapshot: Record<string, unknown> | null,
  snapshots: Array<{ capturedAt: string; label?: string; id?: string }>,
): Array<{ name: string; pid: number; impactScore?: number; cpu?: number; hiddenTax?: boolean }> {
  const { bold, dim, reset, warning } = theme;
  const ranked = ((snapshot?.processes as { ranked?: unknown[] } | undefined)?.ranked ?? []) as Array<{
    name: string; pid: number; impactScore?: number; cpu?: number; hiddenTax?: boolean;
  }>;

  if (ranked.length) {
    console.log(`${bold}Process impact (top 12)${reset}`);
    ranked.slice(0, 12).forEach((proc, idx) => {
      const tax = proc.hiddenTax ? ` ${warning}hidden-tax${reset}` : '';
      console.log(
        `${String(idx + 1).padStart(2)}. ${proc.name.substring(0, 18).padEnd(18)} ` +
        `${dim}pid${reset} ${String(proc.pid).padStart(6)} ` +
        `${dim}impact${reset} ${(proc.impactScore?.toFixed?.(1) ?? '—').padStart(5)} ` +
        `${dim}cpu${reset} ${proc.cpu?.toFixed?.(1) ?? '—'}%${tax}`,
      );
    });
  } else {
    console.log(`${dim}No process impact data.${reset}`);
  }

  const flatpak = ((snapshot?.flatpak as { running?: Array<{ appId?: string; memoryBytes?: number; impactScore?: number }> } | undefined)?.running ?? []);
  if (flatpak.length) {
    console.log(`\n${bold}Flatpak sandboxes${reset}`);
    flatpak.slice(0, 6).forEach(app => {
      console.log(`  ${app.appId}: ${formatBytes(app.memoryBytes)} · impact ${app.impactScore?.toFixed?.(1) ?? '—'}`);
    });
  }

  const audit = (snapshot?.security as { audit?: {
    active?: boolean; cpuPercent?: number; assessment?: { suggestions?: string[] };
  } } | undefined)?.audit;
  const selinux = (snapshot?.security as { selinux?: {
    mode?: string; denialsPerHour?: number; assessment?: { suggestions?: string[] };
  } } | undefined)?.selinux;
  console.log(`\n${bold}Security / performance${reset}`);
  if (audit) {
    console.log(`  auditd: ${audit.active ? 'active' : 'inactive'}${audit.cpuPercent != null ? ` · ${audit.cpuPercent.toFixed(1)}% CPU` : ''}`);
    for (const hint of (audit.assessment?.suggestions ?? []).slice(0, 2)) {
      console.log(`  ${dim}audit tip:${reset} ${hint}`);
    }
  }
  if (selinux) {
    console.log(`  SELinux: ${selinux.mode} · ${selinux.denialsPerHour?.toFixed?.(0) ?? 0} denials/h`);
    for (const hint of (selinux.assessment?.suggestions ?? []).slice(0, 2)) {
      console.log(`  ${dim}selinux tip:${reset} ${hint}`);
    }
  }

  if (snapshots.length) {
    console.log(`\n${bold}Config snapshots${reset}`);
    snapshots.slice(0, 4).forEach((snap, idx) => {
      console.log(`  ${idx + 1}. ${new Date(snap.capturedAt).toLocaleString()} — ${snap.label ?? snap.id}`);
    });
  }

  return ranked;
}

export async function runBenchmark(host): Promise<void> {
  host.showLoading('Running stress-ng quick benchmark');
  try {
    const result = await benchmarkService.runQuickSuite('tui');
    host.clearLoading();
    if (result.available) {
      const deltaPct = resultField(result.comparison, 'deltaPct');
      const delta = typeof deltaPct === 'number' ? ` (${deltaPct >= 0 ? '+' : ''}${deltaPct.toFixed(1)}% vs previous)` : '';
      host.showSuccess(`stress-ng: ${result.score?.toFixed?.(0) ?? '—'} ops/s${delta}`);
    } else {
      host.showWarning(result.note || 'stress-ng not available');
    }
  } catch (error) {
    host.clearLoading();
    host.showError(`Benchmark failed: ${error.message}`);
  }
  await host.delay(1200);
}

export async function writeHealthReport(host): Promise<void> {
  try {
    const [stats, extendedStats, findings, intelligence, govSnap, snapList, profileKey] = await Promise.all([
      monitor.getSystemStats(),
      monitor.getExtendedStats(),
      diagnosis.getFindings(),
      systemIntelligence.getSystemIntelligence({ recordSnapshot: false }),
      governance.getGovernanceSnapshot(),
      configSnapshots.listSnapshots(),
      Promise.resolve(tuning.getCurrentProfileKey()),
    ]);
    const markdown = buildHealthReportMarkdown({
      stats, extendedStats, findings, intelligence,
      governance: govSnap, snapshots: snapList, profileKey,
    });
    const reportPath = path.join(CONFIG_DIR, `health-report-${Date.now()}.md`);
    await fs.writeFile(reportPath, markdown, 'utf8');
    host.showSuccess(`Health report written: ${reportPath}`);
  } catch (error) {
    host.showError(`Report failed: ${error.message}`);
  }
  await host.delay(1200);
}

export async function applyProcessLimit(host, proc: { name: string; pid: number }): Promise<void> {
  const { dim, reset } = host.theme;
  const cpuAnswer = await host.ask(`${dim}CPU cores limit (e.g. 2, blank=skip): ${reset}`);
  const memAnswer = await host.ask(`${dim}Memory MB limit (e.g. 4096, blank=skip): ${reset}`);
  const cpuCores = cpuAnswer.trim() ? Number.parseFloat(cpuAnswer) : null;
  const memoryMb = memAnswer.trim() ? Number.parseInt(memAnswer, 10) : null;
  await configSnapshots.captureStateLogged(`pre-cgroup:${proc.pid}`);
  const result = await cgroupLimits.applyProcessLimits(proc.pid, { cpuCores, memoryMb });
  if (result.success) host.showSuccess(`Limits applied to ${proc.name} (pid ${proc.pid})`);
  else host.showError(result.error || 'Failed to apply limits');
  await host.delay(1200);
}

export async function handleGovernanceAction(
  host,
  answer: string,
  ranked: Array<{ name: string; pid: number }>,
): Promise<void> {
  if (answer === 'r') return;
  if (answer === 'b') {
    await runBenchmark(host);
    return;
  }
  if (answer === 'h') {
    await writeHealthReport(host);
    return;
  }
  const procIndex = parseInt(answer, 10) - 1;
  const proc = ranked[procIndex];
  if (proc) await applyProcessLimit(host, proc);
}
