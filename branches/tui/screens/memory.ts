// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
// TUI screen: memory management (OOM dashboard, timeline, tuning).
import { sensitiveAuth } from '../../shared/tuning/sensitive-auth.js';
import linuxWide from '../../shared/monitoring/linux-wide-service.js';
import linuxWideTuning from '../../shared/tuning/linux-wide-tuning-service.js';
import tuning from '../../shared/tuning/tuning-service.js';

export const showMemoryMixin = {
  async showMemory() {
    while (this.running) {
      this.clear();
      this.printHeader();
      const { bold, dim, reset, warning, danger } = this.theme;
      console.log(`${bold}🧠 Memory Management${reset}`);
      console.log(`${dim}OOM score dashboard, kill timeline, swappiness and min_free_kbytes tuning.${reset}\n`);
      this.showLoading('Sampling memory');

      let mem = null;
      try {
        const snap = await linuxWide.getSnapshot();
        mem = snap?.subsystems?.memory ?? null;
        this.clearLoading();
      } catch (error) {
        this.clearLoading();
        this.showError(`Memory diagnostics unavailable: ${error.message}`);
      }

      if (mem?.oomDashboard?.topKillCandidates?.length) {
        console.log(`${bold}OOM kill candidates${reset}`);
        for (const row of mem.oomDashboard.topKillCandidates.slice(0, 10)) {
          const mark = row.band === 'critical' || row.band === 'elevated' ? danger
            : row.band === 'protected' || row.band === 'immune' ? reset : warning;
          console.log(`  ${mark}score ${row.oomScore} · ${row.comm} pid ${row.pid} · ${row.rssMb ?? '—'} MB · ${row.bandLabel ?? row.band}${reset}`);
        }
      } else {
        console.log(`${dim}No OOM candidates in the current process sample.${reset}`);
      }

      if (mem?.oomTimeline?.total) {
        console.log(`\n${bold}OOM timeline${reset} (${mem.oomTimeline.total} event(s))`);
        for (const v of (mem.oomTimeline.victims ?? []).slice(0, 5)) {
          console.log(`  ${v.comm ?? '?'} pid ${v.pid ?? '—'}${v.anonRssKb ? ` · ${Math.round(v.anonRssKb / 1024)} MB` : ''}`);
        }
      }

      if (mem?.swappiness) {
        console.log(`\n${bold}Tuning${reset}`);
        console.log(`  swappiness: ${mem.swappiness.current ?? '—'} → ${mem.swappiness.recommended ?? '—'} (${mem.swappiness.workload ?? ''})`);
        if (mem.minFree) {
          console.log(`  min_free_kbytes: ${mem.minFree.current ?? '—'} (rec ${mem.minFree.recommended ?? '—'})`);
        }
        if (mem.thp?.hint) console.log(`  THP: ${dim}${mem.thp.hint}${reset}`);
      }

      console.log(`\n${dim}Commands: p protect top PID · s apply swappiness · m min_free_kbytes · w protect pipewire · r refresh · Enter back${reset}`);
      const answer = (await this.ask(`${this.theme.primary}> ${reset}`)).toLowerCase();
      if (!this.running || answer === '') return;
      if (answer === 'r') continue;

      if (answer === 'p') {
        const top = mem?.oomDashboard?.topKillCandidates?.[0];
        if (!top?.pid) {
          this.showError('No process to protect');
          await this.delay(1200);
          continue;
        }
        const result = await linuxWideTuning.setProcessOomScoreAdj(top.pid, -500);
        if (result.success) this.showSuccess(`Protected ${top.comm} (pid ${top.pid})`);
        else this.showError(result.error || 'OOM adjust failed');
        await this.delay(1200);
        continue;
      }

      if (answer === 's' && mem?.swappiness?.shouldChange) {
        const result = await tuning.setSwappiness(mem.swappiness.recommended);
        if (result.success) this.showSuccess(`swappiness=${mem.swappiness.recommended}`);
        else this.showError(result.error || 'Swappiness apply failed');
        await this.delay(1200);
        continue;
      }

      if (answer === 'm' && mem?.minFree?.recommended) {
        const auth = await sensitiveAuth.authenticateFresh();
        if (!auth?.ok) {
          this.showError('Authentication required');
          await this.delay(1200);
          continue;
        }
        const result = await linuxWideTuning.setMinFreeKbytes(mem.minFree.recommended, auth);
        if (result.success) this.showSuccess(`min_free_kbytes=${mem.minFree.recommended}`);
        else this.showError(result.error || 'min_free_kbytes apply failed');
        await this.delay(1200);
        continue;
      }

      if (answer === 'w') {
        const auth = await sensitiveAuth.authenticateFresh();
        if (!auth?.ok) {
          this.showError('Authentication required');
          await this.delay(1200);
          continue;
        }
        const result = await linuxWideTuning.applyOomScoreAdjust('pipewire', 'hard', auth);
        if (result.success) this.showSuccess('pipewire OOM protection applied');
        else this.showError(result.error || 'OOM protection failed');
        await this.delay(1200);
        continue;
      }
    }
  },
};