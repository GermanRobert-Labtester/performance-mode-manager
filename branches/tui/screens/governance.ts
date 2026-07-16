// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
// TUI screen mixin: governance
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
import fs from 'fs/promises';
import path from 'path';
import { CONFIG_DIR } from '../tui-constants.js';

export const showGovernanceMixin = {
  async showGovernance() {
    while (this.running) {
      this.clear();
      this.printHeader();
      const { bold, dim, reset, warning } = this.theme;
      console.log(`${bold}⚖ Process & Resource Governance${reset}`);
      console.log(`${dim}Impact ranking, cgroup limits, Flatpak sandboxes, audit/SELinux overhead.${reset}\n`);
      this.showLoading('Sampling governance');

      let snapshot = null;
      let snapshots = [];
      try {
        [snapshot, snapshots] = await Promise.all([
          governance.getGovernanceSnapshot(),
          configSnapshots.listSnapshots(),
        ]);
        this.clearLoading();
      } catch (error) {
        this.clearLoading();
        this.showError(`Governance unavailable: ${error.message}`);
      }

      const ranked = snapshot?.processes?.ranked ?? [];
      if (ranked.length) {
        console.log(`${bold}Process impact (top 12)${reset}`);
        ranked.slice(0, 12).forEach((proc, idx) => {
          const tax = proc.hiddenTax ? ` ${warning}hidden-tax${reset}` : '';
          console.log(
            `${String(idx + 1).padStart(2)}. ${proc.name.substring(0, 18).padEnd(18)} ` +
            `${dim}pid${reset} ${String(proc.pid).padStart(6)} ` +
            `${dim}impact${reset} ${(proc.impactScore?.toFixed?.(1) ?? '—').padStart(5)} ` +
            `${dim}cpu${reset} ${proc.cpu?.toFixed?.(1) ?? '—'}%${tax}`
          );
        });
      } else {
        console.log(`${dim}No process impact data.${reset}`);
      }

      const flatpak = snapshot?.flatpak?.running ?? [];
      if (flatpak.length) {
        console.log(`\n${bold}Flatpak sandboxes${reset}`);
        flatpak.slice(0, 6).forEach(app => {
          console.log(`  ${app.appId}: ${formatBytes(app.memoryBytes)} · impact ${app.impactScore?.toFixed?.(1) ?? '—'}`);
        });
      }

      const audit = snapshot?.security?.audit;
      const selinux = snapshot?.security?.selinux;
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

      console.log(`\n${dim}Commands: <n> limit process · b benchmark · h health report · r refresh · Enter back${reset}`);
      const answer = (await this.ask(`${this.theme.primary}> ${reset}`)).toLowerCase();
      if (!this.running || answer === '') return;
      if (answer === 'r') continue;

      if (answer === 'b') {
        this.showLoading('Running stress-ng quick benchmark');
        try {
          const result = await benchmarkService.runQuickSuite('tui');
          this.clearLoading();
          if (result.available) {
            const cmp = result.comparison;
            const delta = cmp?.deltaPct != null ? ` (${cmp.deltaPct >= 0 ? '+' : ''}${cmp.deltaPct.toFixed(1)}% vs previous)` : '';
            this.showSuccess(`stress-ng: ${result.score?.toFixed?.(0) ?? '—'} ops/s${delta}`);
          } else {
            this.showWarning(result.note || 'stress-ng not available');
          }
        } catch (error) {
          this.clearLoading();
          this.showError(`Benchmark failed: ${error.message}`);
        }
        await this.delay(1200);
        continue;
      }

      if (answer === 'h') {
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
            stats,
            extendedStats,
            findings,
            intelligence,
            governance: govSnap,
            snapshots: snapList,
            profileKey,
          });
          const reportPath = path.join(CONFIG_DIR, `health-report-${Date.now()}.md`);
          await fs.writeFile(reportPath, markdown, 'utf8');
          this.showSuccess(`Health report written: ${reportPath}`);
        } catch (error) {
          this.showError(`Report failed: ${error.message}`);
        }
        await this.delay(1200);
        continue;
      }

      const procIndex = parseInt(answer, 10) - 1;
      const proc = ranked[procIndex];
      if (proc) {
        const cpuAnswer = await this.ask(`${dim}CPU cores limit (e.g. 2, blank=skip): ${reset}`);
        const memAnswer = await this.ask(`${dim}Memory MB limit (e.g. 4096, blank=skip): ${reset}`);
        const cpuCores = cpuAnswer.trim() ? Number.parseFloat(cpuAnswer) : null;
        const memoryMb = memAnswer.trim() ? Number.parseInt(memAnswer, 10) : null;
        await configSnapshots.captureState(`pre-cgroup:${proc.pid}`).catch(() => {});
        const result = await cgroupLimits.applyProcessLimits(proc.pid, { cpuCores, memoryMb });
        if (result.success) {
          this.showSuccess(`Limits applied to ${proc.name} (pid ${proc.pid})`);
        } else {
          this.showError(result.error || 'Failed to apply limits');
        }
        await this.delay(1200);
        continue;
      }

    }
  }
};
