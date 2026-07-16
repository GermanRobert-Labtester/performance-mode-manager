// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
// TUI screen mixin: firmware
import monitor from '../../shared/monitoring/monitor-service.js';
import { sensitiveAuth } from '../../shared/tuning/sensitive-auth.js';
import firmwareService from '../../shared/monitoring/firmware-service.js';
import firmwareStaging from '../../shared/tuning/firmware-staging-service.js';
import firmwareValidation from '../../shared/monitoring/firmware-validation-service.js';
import platformService from '../../shared/monitoring/platform-service.js';
import { buildProgressView, formatProgressBar } from '../../shared/ui/progress.js';

export const showFirmwareMixin = {
  async showFirmware() {
    while (this.running) {
      this.clear();
      this.printHeader();
      const { bold, dim, reset, warning } = this.theme;
      console.log(`${bold}📦 Firmware & Platform${reset}`);
      console.log(`${dim}fwupd/LVFS, policies, OEM channel, battery, adaptive thermal.${reset}\n`);
      const progressStarted = Date.now();
      this.showLoading('Sampling firmware');

      let snapshot = null;
      try {
        snapshot = await firmwareService.getFirmwareDashboard();
        this.clearLoading();
        const progress = buildProgressView({
          description: 'Firmware snapshot',
          step: 3,
          totalSteps: 3,
          startedAt: progressStarted,
        });
        console.log(`  ${formatProgressBar(progress.fraction, 20)} ${progress.stepLabel ?? ''}`);
      } catch (error) {
        this.clearLoading();
        this.showError(`Firmware unavailable: ${error.message}`);
      }

      const timer = snapshot?.fwupd?.refreshTimer;
      console.log(`${bold}fwupd${reset}`);
      console.log(`  refresh.timer: ${timer?.enabled ? 'enabled' : 'disabled'}`);
      const devices = (snapshot?.devices ?? []).filter(d => d.updatable || d.internal).slice(0, 10);
      for (const dev of devices) {
        console.log(`  ${dev.name.substring(0, 28).padEnd(28)} ${dev.version ?? '—'} [${dev.category}]`);
      }

      const updates = snapshot?.fwupd?.updates ?? [];
      if (updates.length) {
        console.log(`\n${bold}Updates${reset}`);
        updates.forEach((up, idx) => {
          console.log(`  ${idx + 1}. ${up.updateName ?? up.name} → ${up.updateVersion ?? '—'} [${up.policy?.action ?? 'notify'}]`);
        });
      }

      const policies = snapshot?.policies;
      if (policies && Object.keys(policies).length) {
        console.log(`\n${bold}Policies${reset}`);
        for (const [cat, action] of Object.entries(policies).slice(0, 8)) {
          console.log(`  ${cat.padEnd(16)} ${action}`);
        }
      }

      const oem = snapshot?.oem;
      console.log(`\n${bold}OEM${reset}`);
      console.log(`  ${oem?.dmi?.sys_vendor ?? '—'} ${oem?.dmi?.product_name ?? ''} · BIOS ${oem?.lvfsBiosVersion ?? '—'}`);
      if (oem?.channel?.supportUrl) console.log(`  ${oem.channel.supportUrl}`);

      const nvidia = snapshot?.nvidia;
      if (nvidia?.available) {
        console.log(`\n${bold}NVIDIA${reset}`);
        console.log(`  GSP ${nvidia.gsp?.gspVersion ?? '—'} · VBIOS ${nvidia.vbios ?? '—'}`);
      }

      const dockPeriph = snapshot?.dockPeripheral ?? {};
      const dockCount = (dockPeriph.dock ?? []).length + (dockPeriph.peripheral ?? []).length;
      if (dockCount) {
        console.log(`\n${bold}Dock / peripherals${reset}`);
        for (const d of [...(dockPeriph.dock ?? []), ...(dockPeriph.peripheral ?? [])].slice(0, 5)) {
          console.log(`  ${d.name.substring(0, 28).padEnd(28)} ${d.version ?? '—'} [${d.category}]`);
        }
      }

      const platform = snapshot?.platform;
      const bat = platform?.battery?.supplies?.[0];
      console.log(`\n${bold}Platform${reset}`);
      console.log(`  battery ${bat?.capacityPercent ?? '—'}% · conservation ${bat?.conservationMode ?? '—'}`);
      const adaptive = platform?.adaptive;
      console.log(`  thermal headroom ${adaptive?.headroom?.headroomC?.toFixed?.(1) ?? '—'}°C`);
      if (adaptive?.ryzenadjError) console.log(`  ${warning}${adaptive.ryzenadjError}${reset}`);
      const hybrid = platform?.hybrid;
      if (hybrid?.hybridCapable) {
        console.log(`  hybrid AMD+NVIDIA · PRIME ${hybrid.primeOffload ?? 'default'}`);
      }
      const psu = platform?.psu;
      if (psu?.totalW != null) {
        console.log(`  PSU est. ${psu.totalW.toFixed(0)} W (${psu.loadPct?.toFixed?.(0) ?? '—'}% · ${psu.efficiencyBand})`);
      }
      const degraded = (platform?.pci?.links ?? []).filter(l => l.degraded);
      if (platform?.pci?.links?.length) {
        console.log(`  PCIe ${platform.pci.links.map(l => `${l.slot} x${l.currentWidth ?? '?'}`).join(', ')}`);
        if (degraded.length) console.log(`  ${warning}PCIe lane degradation: ${degraded.map(l => l.slot).join(', ')}${reset}`);
      }
      const fans = platform?.fans?.fans ?? [];
      if (fans.length) {
        console.log(`  fans ${fans.slice(0, 3).map(f => `${f.name}#${f.fan} ${f.rpm}rpm`).join(' · ')}`);
      }

      const validation = snapshot?.validation;
      if (validation?.available) {
        console.log(`\n${bold}Validation${reset}`);
        console.log(`  regressions ${validation.regressions?.length ?? 0}`);
      }

      const staging = snapshot?.staging?.queue ?? [];
      if (staging.length) {
        console.log(`\n${bold}Staged${reset} (${staging.length})`);
        staging.slice(0, 5).forEach(s => {
          const ok = s.schedule?.ok ? 'ready' : (s.schedule?.reasons?.[0] ?? 'blocked');
          console.log(`  ${s.name.substring(0, 24).padEnd(24)} [${s.category}] ${ok}`);
        });
      }

      console.log(`\n${dim}Commands: e enable refresh · s stage · p pre-validate · o post-validate · b80 battery · # apply update · r refresh · Enter back${reset}`);
      const answer = (await this.ask(`${this.theme.primary}> ${reset}`)).toLowerCase();
      if (!this.running || answer === '') return;
      if (answer === 'r') continue;

      if (answer === 'e') {
        const auth = await sensitiveAuth.authenticateFresh();
        if (auth.ok) {
          const result = await firmwareService.enableRefreshTimer(sensitiveAuth);
          if (result.success) this.showSuccess('fwupd-refresh.timer enabled');
          else this.showError(result.error || 'Failed');
        }
        await this.delay(1200);
        continue;
      }

      if (answer === 's') {
        if (updates.length) {
          const extended = await monitor.getExtendedStats();
          const battery = await platformService.getBatteryHealth();
          await firmwareStaging.stageDevices(
            updates,
            { onAc: extended?.battery?.status !== 'Discharging', batteryPercent: battery.supplies?.[0]?.capacityPercent }
          );
          this.showSuccess(`Staged ${updates.length} update(s)`);
        } else this.showWarning('No updates to stage');
        await this.delay(1200);
        continue;
      }

      if (answer === 'p') {
        await firmwareValidation.captureBaseline('pre');
        this.showSuccess('Pre-update baseline captured');
        await this.delay(1200);
        continue;
      }

      if (answer === 'o') {
        await firmwareValidation.captureBaseline('post');
        this.showSuccess('Post-update baseline captured');
        await this.delay(1200);
        continue;
      }

      if (answer.startsWith('b')) {
        const pct = Number.parseInt(answer.slice(1), 10) || Number.parseInt(
          (await this.ask(`${dim}Charge threshold (40-100): ${reset}`)).trim(), 10
        );
        if (Number.isFinite(pct)) {
          const result = await platformService.setBatteryChargeThreshold(pct);
          if (result.success) this.showSuccess(`Battery threshold set (${result.via ?? 'sysfs'})`);
          else this.showError(result.error || 'Failed');
        }
        await this.delay(1200);
        continue;
      }

      const upIdx = parseInt(answer, 10) - 1;
      if (updates[upIdx]) {
        const auth = await sensitiveAuth.authenticateFresh();
        if (auth.ok) {
          const result = await firmwareService.applyFwupdDevice(updates[upIdx].id, sensitiveAuth);
          if (result.success) this.showSuccess('Firmware update started');
          else this.showError(result.error || 'Update failed');
        }
        await this.delay(1200);
        continue;
      }
    }
  }
};
