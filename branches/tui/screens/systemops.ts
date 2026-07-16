// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
// TUI screen mixin: systemops
import { sensitiveAuth } from '../../shared/tuning/sensitive-auth.js';
import systemOps from '../../shared/monitoring/system-ops-service.js';
import systemdHardening from '../../shared/tuning/systemd-hardening-service.js';
import cronMigration from '../../shared/tuning/cron-migration-service.js';
import etcConfig from '../../shared/tuning/etc-config-service.js';
import dracutTuning from '../../shared/tuning/dracut-tuning-service.js';
import kernelTuning from '../../shared/monitoring/kernel-tuning-service.js';

export const showSystemOpsMixin = {
  async showSystemOps() {
    while (this.running) {
      this.clear();
      this.printHeader();
      const { bold, dim, reset, warning } = this.theme;
      console.log(`${bold}⚙ System Administration${reset}`);
      console.log(`${dim}Packages, systemd security, timers, cron, /etc/ config, desktop.${reset}\n`);
      this.showLoading('Sampling system ops');

      let snapshot = null;
      try {
        snapshot = await systemOps.getSystemOpsSnapshot();
        this.clearLoading();
      } catch (error) {
        this.clearLoading();
        this.showError(`System ops unavailable: ${error.message}`);
      }

      const pred = snapshot?.packages?.prediction;
      console.log(`${bold}Package boot impact${reset}`);
      console.log(`  pending ${pred?.packageCount ?? 0} · Δboot ~${pred?.estimatedBootDeltaSec?.toFixed?.(1) ?? '—'}s`);
      for (const w of (pred?.warnings ?? []).slice(0, 3)) console.log(`  ${warning}${w}${reset}`);

      const security = snapshot?.systemd?.security?.services ?? [];
      console.log(`\n${bold}Security audit${reset} (top exposure)`);
      for (const s of security.slice(0, 8)) {
        console.log(`  ${s.unit.padEnd(32)} ${String(s.exposure).padStart(4)} ${s.predicate}`);
      }
      const mac = snapshot?.systemd?.mac;
      console.log(`  MAC: ${mac?.mac?.mac ?? 'none'} — ${(mac?.hardeningNote ?? '').slice(0, 70)}`);

      const timers = snapshot?.systemd?.timers?.optimization?.collisions ?? [];
      if (timers.length) {
        console.log(`\n${bold}Timer collisions${reset}`);
        timers.slice(0, 3).forEach(c => console.log(`  ${c.slot}: ${c.units.join(', ')}`));
      }

      const cron = snapshot?.cron?.entries ?? [];
      if (cron.length) {
        console.log(`\n${bold}Cron entries${reset} (${cron.length})`);
        cron.slice(0, 5).forEach((c, idx) => console.log(`  ${idx + 1}. ${c.schedule} ${c.command.slice(0, 40)}`));
      }

      const backend = snapshot?.bootBackend;
      console.log(`\n${bold}Kernel params${reset} · ${backend?.backend ?? '—'} (${backend?.distroFamily ?? ''})`);
      for (const p of (snapshot?.kernelParams ?? []).slice(0, 6)) {
        console.log(`  ${p.key.padEnd(36)} ${p.category} · ${p.source}`);
      }

      const desktop = snapshot?.desktop;
      console.log(`\n${bold}Desktop${reset}`);
      console.log(`  autostart ${desktop?.autostart?.enabledCount ?? 0} · ${desktop?.wayland?.sessionType ?? ''} · flatpak ${desktop?.flatpak?.count ?? 0}`);

      const boot = snapshot?.bootOptimization;
      console.log(`\n${bold}Boot / initramfs${reset}`);
      console.log(`  omit ${boot?.omitModules?.length ?? 0} modules · est −${boot?.estimatedInitrdSavingsSec?.toFixed?.(1) ?? '—'}s`);
      console.log(`  initrd ${boot?.initrd?.sizeMb?.toFixed?.(1) ?? '—'} MiB · microcode ${boot?.microcode?.ok ? 'ok' : 'check'}`);
      console.log(`  hostonly: ${boot?.hostonly?.recommendation ?? '—'}`);
      console.log(`  compression: ${boot?.compressionPareto?.recommended?.label ?? '—'}`);

      const kTune = snapshot?.kernelTuning;
      console.log(`\n${bold}Kernel tuning${reset}`);
      console.log(`  preempt ${kTune?.config?.preemption?.id ?? '—'} → recommend ${kTune?.config?.recommended?.id ?? '—'}`);
      for (const s of (kTune?.schedulers ?? []).slice(0, 4)) {
        console.log(`  ${s.key.padEnd(30)} ${s.current ?? '—'}`);
      }
      console.log(`  kconfig next ${kTune?.kconfigTune?.plan?.next?.key ?? '—'}`);

      console.log(`\n${dim}Commands: d dracut conf · i regen initrd · t kconfig benchmark · c etc · h# harden · m# cron · r refresh · Enter back${reset}`);
      const answer = (await this.ask(`${this.theme.primary}> ${reset}`)).toLowerCase();
      if (!this.running || answer === '') return;
      if (answer === 'r') continue;

      if (answer === 'c') {
        const auth = await sensitiveAuth.authenticateFresh();
        if (auth.ok) {
          const result = await etcConfig.commitEtcSnapshot('tui', sensitiveAuth);
          if (result.success) this.showSuccess(`Etc snapshot: ${result.copied} files`);
          else this.showError(result.error || 'Commit failed');
        }
        await this.delay(1200);
        continue;
      }

      if (answer === 'd') {
        const auth = await sensitiveAuth.authenticateFresh();
        if (auth.ok) {
          const result = await dracutTuning.applyOptimizedConf(sensitiveAuth);
          if (result.success) this.showSuccess(`Dracut config: ${result.omitCount} modules omitted`);
          else this.showError(result.error || 'Failed');
        }
        await this.delay(1200);
        continue;
      }

      if (answer === 'i') {
        const auth = await sensitiveAuth.authenticateFresh();
        if (auth.ok) {
          const result = await dracutTuning.regenerateInitramfs(sensitiveAuth);
          if (result.success) this.showSuccess(`Initramfs regen for ${result.kernel}`);
          else this.showError(result.error || 'Failed');
        }
        await this.delay(1200);
        continue;
      }

      if (answer === 't') {
        const result = await kernelTuning.runKconfigTuneStep('tui-kconfig-tune');
        this.showSuccess(`Kconfig tune score ${result.run?.score ?? '—'} · next ${result.plan?.next?.key ?? ''}`);
        await this.delay(1200);
        continue;
      }

      if (answer.startsWith('h')) {
        const idx = Number.parseInt(answer.slice(1), 10) - 1;
        const unit = security[idx]?.unit;
        if (unit) {
          const auth = await sensitiveAuth.authenticateFresh();
          if (auth.ok) {
            const result = await systemdHardening.applyOverride(unit, sensitiveAuth);
            if (result.success) this.showSuccess(`Hardening drop-in: ${result.path}`);
            else this.showError(result.error || 'Failed');
          }
        }
        await this.delay(1200);
        continue;
      }

      if (answer.startsWith('m')) {
        const idx = Number.parseInt(answer.slice(1), 10) - 1;
        const entry = cron[idx];
        if (entry) {
          const auth = await sensitiveAuth.authenticateFresh();
          if (auth.ok) {
            const result = await cronMigration.applyMigration(entry.id, sensitiveAuth);
            if (result.success) this.showSuccess(`Migrated to ${result.timerPath}`);
            else this.showError(result.error || 'Failed');
          }
        }
        await this.delay(1200);
        continue;
      }
    }
  }
};
