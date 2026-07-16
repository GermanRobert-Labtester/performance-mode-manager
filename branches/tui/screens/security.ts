// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
// TUI screen: SELinux / AppArmor MAC wizard.
import { sensitiveAuth } from '../../shared/tuning/sensitive-auth.js';
import linuxWide from '../../shared/monitoring/linux-wide-service.js';
import linuxWideTuning from '../../shared/tuning/linux-wide-tuning-service.js';

export const showSecurityMixin = {
  async showSecurity() {
    while (this.running) {
      this.clear();
      this.printHeader();
      const { bold, dim, reset, warning } = this.theme;
      console.log(`${bold}🔒 Security / MAC${reset}`);
      console.log(`${dim}SELinux and AppArmor denial timeline with safe-fix ranking.${reset}\n`);
      this.showLoading('Sampling security');

      let surface = null;
      let extended = null;
      try {
        const snap = await linuxWide.getSnapshot();
        surface = snap?.surface ?? {};
        extended = snap?.subsystems?.security?.extended ?? null;
        this.clearLoading();
      } catch (error) {
        this.clearLoading();
        this.showError(`Security diagnostics unavailable: ${error.message}`);
      }

      const sel = surface?.selinux;
      const aa = surface?.apparmor;
      const mac = surface?.mac;
      if (!sel?.available && !aa?.available) {
        console.log(`${dim}No SELinux or AppArmor data available on this system.${reset}`);
      } else {
        console.log(`${bold}Framework${reset}`);
        console.log(`  MAC: ${mac?.framework?.label ?? mac?.primary ?? '—'} · SELinux: ${sel?.enforcing ?? '—'} · AppArmor profiles: ${aa?.status?.total ?? 0}`);
        if (sel?.timeline?.total) {
          console.log(`  ${warning}${sel.timeline.total} denial(s) in window${reset}`);
        }

        const offenders = sel?.timeline?.topOffenders ?? aa?.timeline?.topOffenders ?? [];
        if (offenders.length) {
          console.log(`\n${bold}Top offenders${reset}`);
          for (const o of offenders.slice(0, 8)) {
            console.log(`  ${o.comm} — ${o.count} denial(s)`);
          }
        }

        const fixes = sel?.fixes ?? aa?.fixes ?? [];
        if (fixes.length) {
          console.log(`\n${bold}Safe fixes${reset}`);
          fixes.slice(0, 6).forEach((f, i) => {
            console.log(`  ${i + 1}. ${f.title} (${Math.round((f.confidence ?? 0) * 100)}%) · ${f.type ?? 'hint'}`);
          });
        }

        const mismatches = sel?.mismatches ?? [];
        if (mismatches.length) {
          console.log(`\n${bold}Context mismatches${reset}`);
          for (const m of mismatches.slice(0, 5)) {
            console.log(`  ${m.path ?? m.comm ?? '—'}`);
          }
        }
      }

      if (extended?.capabilities?.highRisk?.length) {
        console.log(`\n${bold}High-risk capabilities${reset}`);
        for (const cap of extended.capabilities.highRisk.slice(0, 4)) {
          console.log(`  ${cap.comm ?? cap.pid} · ${cap.summary ?? cap.capability ?? 'cap'}`);
        }
      }

      console.log(`\n${dim}Commands: 1-6 apply ranked fix · r refresh · Enter back${reset}`);
      const answer = (await this.ask(`${this.theme.primary}> ${reset}`)).toLowerCase();
      if (!this.running || answer === '') return;
      if (answer === 'r') continue;

      const idx = Number.parseInt(answer, 10);
      if (Number.isFinite(idx) && idx >= 1 && idx <= 6) {
        const fix = (surface?.selinux?.fixes ?? surface?.apparmor?.fixes ?? [])[idx - 1];
        if (!fix) {
          this.showError('No fix at that index');
          await this.delay(1200);
          continue;
        }
        if (fix.type !== 'restorecon') {
          this.showError(`Fix "${fix.title}" is manual: ${fix.command ?? 'see diagnostics'}`);
          await this.delay(2000);
          continue;
        }
        const path = surface?.selinux?.mismatches?.find(m => m.comm === fix.title?.split(' ').pop())?.path
          ?? surface?.selinux?.mismatches?.[0]?.path;
        if (!path) {
          this.showError('No relabel path available for this fix');
          await this.delay(1200);
          continue;
        }
        const auth = await sensitiveAuth.authenticateFresh();
        if (!auth?.ok) {
          this.showError('Authentication required');
          await this.delay(1200);
          continue;
        }
        const result = await linuxWideTuning.applyRestorecon(path, auth);
        if (result.success) this.showSuccess(`restorecon ${path}`);
        else this.showError(result.error || 'restorecon failed');
        await this.delay(1200);
        continue;
      }
    }
  },
};