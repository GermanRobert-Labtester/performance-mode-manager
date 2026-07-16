// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
// TUI screen mixin: health
import { sensitiveAuth } from '../../shared/tuning/sensitive-auth.js';
import systemHealth from '../../shared/monitoring/system-health-service.js';
import systemHealthTuning from '../../shared/tuning/system-health-tuning-service.js';
import { formatBytes } from '../../shared/format.js';

export const showHealthMixin = {
  async showHealth() {
    while (this.running) {
      this.clear();
      this.printHeader();
      const { bold, dim, reset } = this.theme;
      console.log(`${bold}🩹 System Health${reset}`);
      console.log(`${dim}DNS cache, journal, USB, coredumps, SMART, packages, env, timers, kernel.${reset}\n`);
      this.showLoading('Sampling system health');

      let snap = null;
      try {
        snap = await systemHealth.getSystemHealthSnapshot();
        this.clearLoading();
      } catch (error) {
        this.clearLoading();
        this.showError(`Health unavailable: ${error.message}`);
      }

      if (snap?.alerts?.length) {
        console.log(`${bold}Alerts${reset}`);
        for (const a of snap.alerts.slice(0, 8)) {
          console.log(`  ${this.severityPrefix('warning')} ${a}`);
        }
      }

      if (snap?.dns?.available) {
        const d = snap.dns;
        console.log(`\n${bold}DNS cache${reset}`);
        console.log(`  ${this.severityPrefix(d.slow ? 'warning' : 'healthy')} hit rate ${d.hitRatePct?.toFixed?.(1) ?? '—'}% · upstream ${d.upstreamCount ?? '—'}`);
        if (d.suggestion) console.log(`  ${dim}${d.suggestion}${reset}`);
      }

      if (snap?.journal) {
        const j = snap.journal;
        console.log(`\n${bold}Journal${reset}`);
        console.log(`  ${this.severityPrefix(j.level ?? 'info')} ${j.human ?? '—'} (SystemMaxUse=${j.conf?.systemMaxUse ?? 'default'})`);
      }

      if (snap?.usb?.devices?.length) {
        console.log(`\n${bold}USB autosuspend${reset}`);
        for (const u of snap.usb.devices.slice(0, 6)) {
          console.log(`  ${u.sysfsName} ${u.product ?? ''} · ${u.label}`);
        }
      }

      if (snap?.coredump) {
        console.log(`\n${bold}Coredumps${reset}`);
        console.log(`  ${snap.coredump.count} entries · ${snap.coredump.bytes != null ? formatBytes(snap.coredump.bytes) : '—'}`);
      }

      if (snap?.smart?.devices?.length) {
        console.log(`\n${bold}Disk health${reset}`);
        for (const d of snap.smart.devices.slice(0, 4)) {
          const extra = d.type === 'nvme' ? `wear ${d.percentageUsed ?? '—'}%` : `SMART ${d.health ?? '—'}`;
          console.log(`  ${this.severityPrefix(d.level)} ${d.device} ${extra}`);
        }
      }

      if (snap?.packages?.rows?.length) {
        console.log(`\n${bold}Package caches${reset}`);
        for (const r of snap.packages.rows) {
          const size = r.bytes != null ? formatBytes(r.bytes) : `${r.count ?? 0} items`;
          console.log(`  ${r.category}: ${size}`);
        }
      }

      if (snap?.environment?.waylandHints?.length) {
        console.log(`\n${bold}Env hints${reset}`);
        for (const h of snap.environment.waylandHints) console.log(`  ${this.severityPrefix('suggestion')} ${h}`);
      }

      if (snap?.locale?.issues?.length) {
        console.log(`\n${bold}Locale/time${reset}`);
        for (const i of snap.locale.issues) console.log(`  ${this.severityPrefix('warning')} ${i}`);
      }

      if (snap?.timerGantt?.collisions?.length) {
        console.log(`\n${bold}Timer collisions${reset}`);
        console.log(`  ${snap.timerGantt.collisions.length} clusters among ${snap.timerGantt.rawCount} timers`);
      }

      if (snap?.kernelRing?.messages?.length) {
        const matched = snap.kernelRing.messages.filter(m => m.match);
        if (matched.length) {
          console.log(`\n${bold}Kernel matches${reset}`);
          for (const m of matched.slice(0, 4)) {
            console.log(`  ${this.severityPrefix('warning')} ${m.match.fix}`);
          }
        }
      }

      if (snap?.deepMetrics) {
        console.log(`\n${bold}Deep tooling${reset}`);
        console.log(`  bpftrace=${snap.deepMetrics.bpftrace} perf=${snap.deepMetrics.perf} kpatch=${snap.deepMetrics.kpatch}`);
      }

      console.log(`\n${dim}Commands: v vacuum journal · p purge coredumps · m MOTD · c clean dnf · d DoT cloudflare · r refresh · Enter back${reset}`);
      const answer = (await this.ask(`${this.theme.primary}> ${reset}`)).toLowerCase();
      if (!this.running || answer === '') return;
      if (answer === 'r') continue;
      if (answer === 'v') {
        const result = await systemHealthTuning.vacuumJournal('500M', sensitiveAuth);
        if (result.success) this.showSuccess('Journal vacuum complete');
        else this.showError(result.error || 'Vacuum failed');
        await this.delay(1200);
        continue;
      }
      if (answer === 'p') {
        const result = await systemHealthTuning.purgeCoredumps(sensitiveAuth);
        if (result.success) this.showSuccess('Coredumps purged');
        else this.showError(result.error || 'Purge failed');
        await this.delay(1200);
        continue;
      }
      if (answer === 'm' && snap?.motdPreview) {
        const result = await systemHealthTuning.installMotdScript(snap.motdPreview, sensitiveAuth);
        if (result.success) this.showSuccess(`MOTD installed: ${result.path ?? result.userCopy}`);
        else this.showError(result.error || 'MOTD failed');
        await this.delay(1200);
        continue;
      }
      if (answer === 'c') {
        const result = await systemHealthTuning.cleanPackageCache('dnf', sensitiveAuth);
        if (result.success) this.showSuccess('DNF cache cleaned');
        else this.showError(result.error || 'Clean failed');
        await this.delay(1200);
        continue;
      }
      if (answer === 'd') {
        const result = await systemHealthTuning.applyDnsOverTls('cloudflare', sensitiveAuth);
        if (result.success) this.showSuccess('DNS-over-TLS configured');
        else this.showError(result.error || 'DoT failed');
        await this.delay(1200);
        continue;
      }
    }
  }
};
