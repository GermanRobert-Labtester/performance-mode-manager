// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
// TUI screen mixin: psi
import { sensitiveAuth } from '../../shared/tuning/sensitive-auth.js';
import psiService from '../../shared/monitoring/psi-service.js';
import psiTuning from '../../shared/tuning/psi-tuning-service.js';
import { buildSparklineSeries } from '../../shared/monitoring/psi-intelligence.js';
import { renderSparkline } from '../../shared/monitoring/advanced-tuning-intelligence.js';

export const showPsiMixin = {
  async showPsi() {
    while (this.running) {
      this.clear();
      this.printHeader();
      const { bold, dim, reset } = this.theme;
      console.log(`${bold}📊 PSI — Pressure Stall Information${reset}`);
      console.log(`${dim}CPU/memory/I/O stall %, slices, Flatpak, triggers, kernel correlation.${reset}\n`);
      this.showLoading('Sampling PSI');

      let snap = null;
      try {
        snap = await psiService.getPsiSnapshot();
        this.clearLoading();
      } catch (error) {
        this.clearLoading();
        this.showError(`PSI unavailable: ${error.message}`);
      }

      const sys = snap?.system;
      if (sys) {
        console.log(`${bold}Live${reset} bottleneck=${sys.bottleneck ?? 'none'}`);
        for (const res of ['cpu', 'memory', 'io']) {
          const row = sys[res];
          const mark = row?.level === 'critical' ? 'critical' : row?.level === 'warning' ? 'warning' : 'healthy';
          const series = buildSparklineSeries(snap.history ?? [], res, 'some', 'avg10', 32);
          console.log(`  ${this.severityPrefix(mark)} ${res} some=${row?.some?.avg10?.toFixed?.(2) ?? '—'}% full=${row?.full?.avg10?.toFixed?.(2) ?? '—'}% ${renderSparkline(series, 20)}`);
        }
      }

      if (snap?.slices?.length) {
        console.log(`\n${bold}Slices${reset}`);
        for (const s of snap.slices) {
          console.log(`  ${this.severityPrefix(s.level ?? 'info')} ${s.label} mem some ${s.memory?.some?.avg10?.toFixed?.(2) ?? '—'}%`);
        }
      }

      if (snap?.flatpak?.length) {
        console.log(`\n${bold}Flatpak${reset}`);
        for (const a of snap.flatpak.slice(0, 5)) {
          console.log(`  ${a.appId ?? a.name} peak ${a.peakAvg10?.toFixed?.(2) ?? '—'}%`);
        }
      }

      if (snap?.anomalies?.length) {
        console.log(`\n${bold}Anomalies${reset}`);
        for (const a of snap.anomalies.slice(0, 4)) {
          console.log(`  ${this.severityPrefix(a.severity)} ${a.resource} ${a.metric} ${a.current?.toFixed?.(1) ?? '—'}%`);
        }
      }

      if (snap?.kernelCorrelation?.length) {
        console.log(`\n${bold}Kernel correlation${reset}`);
        for (const e of snap.kernelCorrelation.slice(0, 4)) {
          console.log(`  [${e.kind}] ${e.message.slice(0, 80)}`);
        }
      }

      if (snap?.snapshots?.length) {
        console.log(`\n${bold}Snapshots${reset}`);
        for (const s of snap.snapshots.slice(0, 2)) {
          const top = s.topMemory?.[0];
          console.log(`  ${new Date(s.capturedAt).toLocaleString()} top mem: ${top?.name ?? '—'}`);
        }
      }

      console.log(`\n${dim}Commands: b baseline · d drop caches · o oomd kill · r refresh · Enter back${reset}`);
      const answer = (await this.ask(`${this.theme.primary}> ${reset}`)).toLowerCase();
      if (!this.running || answer === '') return;
      if (answer === 'r') continue;
      if (answer === 'b') {
        await psiService.updateBaselineFromHistory();
        this.showSuccess('PSI baseline updated from history');
        await this.delay(1200);
        continue;
      }
      if (answer === 'd') {
        const result = await psiTuning.applyRemediation('drop_caches', sensitiveAuth);
        if (result.success) this.showSuccess('Clean page caches dropped');
        else this.showError(result.error || 'drop_caches failed');
        await this.delay(1200);
        continue;
      }
      if (answer === 'o') {
        const result = await psiTuning.applyRemediation('oomd_kill');
        if (result.success) this.showSuccess(`Terminated pid ${result.pid ?? 'candidate'}`);
        else this.showError(result.error || 'No killable candidate');
        await this.delay(1200);
        continue;
      }
    }
  }
};
