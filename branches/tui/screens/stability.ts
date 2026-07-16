// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
// TUI screen mixin: stability
import { sensitiveAuth } from '../../shared/tuning/sensitive-auth.js';
import desktopStability from '../../shared/monitoring/desktop-stability-service.js';
import desktopStabilityTuning from '../../shared/tuning/desktop-stability-tuning-service.js';

export const showStabilityMixin = {
  async showStability() {
    while (this.running) {
      this.clear();
      this.printHeader();
      const { bold, dim, reset } = this.theme;
      console.log(`${bold}🛡️ Desktop Stability & Responsiveness${reset}`);
      console.log(`${dim}Watchdog, OOM, hung tasks, scheduler, priorities, C-states, power conflicts.${reset}\n`);
      this.showLoading('Sampling stability');

      let snap = null;
      try {
        snap = await desktopStability.getDesktopStabilitySnapshot({ workload: 'desktop' });
        this.clearLoading();
      } catch (error) {
        this.clearLoading();
        this.showError(`Stability unavailable: ${error.message}`);
      }

      if (snap?.alerts?.length) {
        console.log(`${bold}Alerts${reset}`);
        for (const a of snap.alerts.slice(0, 6)) console.log(`  ${this.severityPrefix('warning')} ${a}`);
      }

      if (snap?.watchdog) {
        console.log(`\n${bold}Watchdog${reset}`);
        for (const v of snap.watchdog.values ?? []) {
          const rec = snap.watchdog.recommendations?.find(r => r.key === v.key);
          const mark = rec && v.current !== rec.recommended ? 'warning' : 'healthy';
          console.log(`  ${this.severityPrefix(mark)} ${v.key}=${v.current ?? '—'}${rec ? ` → ${rec.recommended}` : ''}`);
        }
        const hw = snap.watchdog.hardware ?? {};
        console.log(`  /dev/watchdog ${hw.devWatchdog ? 'yes' : 'no'} · sp5100_tco ${hw.sp5100Loaded ? 'loaded' : 'no'}`);
      }

      if (snap?.oom) {
        console.log(`\n${bold}OOM${reset} PSI=${snap.oom.psi?.level ?? '—'} · ${snap.oom.events?.length ?? 0} kills (30d)`);
        for (const e of (snap.oom.events ?? []).slice(0, 4)) {
          console.log(`  ${e.comm} pid ${e.pid}`);
        }
      }

      if (snap?.hung?.tasks?.length) {
        console.log(`\n${bold}Hung tasks${reset}`);
        for (const t of snap.hung.tasks.slice(0, 4)) {
          console.log(`  ${this.severityPrefix('critical')} ${t.comm} pid ${t.pid} · ${t.seconds}s`);
        }
      }

      if (snap?.scheduler) {
        console.log(`\n${bold}Scheduler${reset} (${snap.scheduler.scheduler})`);
        for (const tu of (snap.scheduler.tunables ?? []).slice(0, 4)) {
          console.log(`  ${tu.key}=${tu.current ?? '—'}`);
        }
      }

      if (snap?.priorities?.audited?.length) {
        const mm = snap.priorities.audited.filter(r => r.mismatch).slice(0, 4);
        if (mm.length) {
          console.log(`\n${bold}Priority mismatches${reset}`);
          for (const r of mm) console.log(`  ${r.name} nice=${r.nice} → rule ${r.rule?.label}`);
        }
      }

      if (snap?.cstates?.states?.length) {
        console.log(`\n${bold}C-states${reset}`);
        for (const s of snap.cstates.states.slice(0, 4)) {
          console.log(`  ${s.name} ${s.residencyPct?.toFixed?.(1) ?? '—'}%`);
        }
      }

      if (snap?.power?.conflicts?.length) {
        console.log(`\n${bold}Power conflicts${reset}`);
        for (const c of snap.power.conflicts) console.log(`  ${c.a} + ${c.b}`);
      }

      console.log(`\n${dim}Commands: z zen preset · w softlockup_panic=1 · s systemd watchdog · r refresh · Enter back${reset}`);
      const answer = (await this.ask(`${this.theme.primary}> ${reset}`)).toLowerCase();
      if (!this.running || answer === '') return;
      if (answer === 'r') continue;
      if (answer === 'z') {
        const result = await desktopStabilityTuning.applySchedulerPreset('zen-desktop');
        if (result.success) this.showSuccess('Zen Desktop scheduler preset applied');
        else this.showError(result.error || 'Preset failed');
        await this.delay(1200);
        continue;
      }
      if (answer === 'w') {
        const result = await desktopStabilityTuning.applyWatchdogSysctl('softlockup_panic', 1, sensitiveAuth);
        if (result.success) this.showSuccess('softlockup_panic=1');
        else this.showError(result.error || 'Watchdog apply failed');
        await this.delay(1200);
        continue;
      }
      if (answer === 's') {
        const result = await desktopStabilityTuning.setSystemdWatchdog('30s', '10min', sensitiveAuth);
        if (result.success) this.showSuccess('systemd watchdog drop-in written');
        else this.showError(result.error || 'systemd watchdog failed');
        await this.delay(1200);
        continue;
      }
    }
  }
};
