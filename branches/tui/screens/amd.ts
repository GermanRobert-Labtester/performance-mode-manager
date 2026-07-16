// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
// TUI screen mixin: amd
import { sensitiveAuth } from '../../shared/tuning/sensitive-auth.js';
import { applyKernelParam } from '../../shared/tuning/kernel-cmdline-service.js';
import benchmarkService from '../../shared/reporting/benchmark-service.js';
import amdService from '../../shared/monitoring/amd-service.js';
import ryzenadjService from '../../shared/tuning/ryzenadj-service.js';
import amdGpuTuning from '../../shared/tuning/amd-gpu-tuning-service.js';

export const showAmdMixin = {
  async showAmd() {
    while (this.running) {
      this.clear();
      this.printHeader();
      const { bold, dim, reset, warning } = this.theme;
      console.log(`${bold}🔴 AMD CPU/APU/GPU${reset}`);
      console.log(`${dim}RyzenAdj, amdgpu telemetry, P-State, ROCm, AGESA, firmware.${reset}\n`);
      this.showLoading('Sampling AMD telemetry');

      let snapshot = null;
      try {
        snapshot = await amdService.getAmdSnapshot();
        this.clearLoading();
      } catch (error) {
        this.clearLoading();
        this.showError(`AMD unavailable: ${error.message}`);
      }

      const hw = snapshot?.hardware ?? {};
      console.log(`${bold}Hardware${reset}`);
      console.log(`  ${hw.modelName ?? '—'} · ${hw.family ?? '—'}${hw.apu ? ' APU' : ''}`);

      const r = snapshot?.ryzenadj;
      console.log(`\n${bold}RyzenAdj${reset}`);
      if (!r?.available) {
        console.log(`  ${dim}ryzenadj not installed (sudo dnf install ryzenadj)${reset}`);
      } else if (r.info?.rawAvailable) {
        const i = r.info;
        console.log(`  STAPM ${i.stapmValueMw ?? '—'}/${i.stapmLimitMw ?? '—'} mW · tCTL ${i.tctlValueC ?? '—'}/${i.tctlLimitC ?? '—'}°C`);
      }

      const scenario = snapshot?.scenario;
      if (scenario) {
        console.log(`\n${bold}Scenario${reset}`);
        console.log(`  ${scenario.reason} → ${scenario.profile?.label ?? scenario.profileId}`);
      }

      const pstate = snapshot?.pstate;
      console.log(`\n${bold}AMD P-State${reset}`);
      console.log(`  status ${pstate?.status ?? '—'} · boot param ${pstate?.bootParam ?? '—'}`);

      const gpu = snapshot?.gpu?.devices ?? [];
      if (gpu.length) {
        console.log(`\n${bold}AMDGPU${reset}`);
        gpu.forEach(dev => {
          console.log(
            `  ${dev.card} ${dev.vbios ?? ''} · ${dev.busyPercent ?? '—'}% · ` +
            `${dev.powerW != null ? `${dev.powerW.toFixed(1)}W` : '—'} · ` +
            `edge ${dev.edgeTempC?.toFixed?.(0) ?? '—'}°C · DPM ${dev.dpmLevel ?? '—'}`
          );
        });
      }

      const fw = snapshot?.firmware;
      if (fw?.rebootRecommended) {
        console.log(`\n${warning}⚠ linux-firmware update may need reboot to load new amdgpu blobs${reset}`);
      }

      const rocm = snapshot?.rocm;
      if (rocm?.available && rocm.parsed) {
        console.log(`\n${bold}ROCm${reset}`);
        console.log(`  GPU ${rocm.parsed.gpuUsePct ?? '—'}% · ${rocm.parsed.powerW ?? '—'} W · VRAM ${rocm.parsed.vramPct ?? '—'}%`);
      }

      const agesa = snapshot?.agesa;
      console.log(`\n${bold}AGESA / BIOS${reset}`);
      console.log(`  ${agesa?.version ?? '—'} (${agesa?.source ?? '—'})`);
      for (const issue of (agesa?.issues ?? []).slice(0, 2)) {
        console.log(`  ${dim}note:${reset} ${issue.note}`);
      }

      const ifab = snapshot?.infinityFabric;
      if (ifab?.infinityFabricMhz != null || ifab?.memoryClockMhz != null) {
        console.log(`\n${bold}Infinity Fabric${reset}`);
        console.log(`  IF ${ifab.infinityFabricMhz ?? '—'} MHz · MEM ${ifab.memoryClockMhz ?? '—'} MHz`);
      }

      console.log(`\n${dim}Commands: g gaming · b battery · c compile · s scenario · p active|passive|guided · d auto|low|high DPM · t stress · r refresh · Enter back${reset}`);
      const answer = (await this.ask(`${this.theme.primary}> ${reset}`)).toLowerCase();
      if (!this.running || answer === '') return;
      if (answer === 'r') continue;

      const profileMap = { g: 'gaming', b: 'battery', c: 'compile' };
      if (profileMap[answer]) {
        const auth = await sensitiveAuth.authenticateFresh();
        if (!auth.ok) {
          this.showWarning('Authentication cancelled');
          await this.delay(800);
          continue;
        }
        const result = await ryzenadjService.applyProfile(profileMap[answer], sensitiveAuth);
        if (result.success) this.showSuccess(`Applied ${profileMap[answer]} profile`);
        else this.showError(result.error || 'RyzenAdj failed');
        await this.delay(1200);
        continue;
      }

      if (answer === 's' && scenario?.profileId) {
        const auth = await sensitiveAuth.authenticateFresh();
        if (!auth.ok) {
          this.showWarning('Authentication cancelled');
          await this.delay(800);
          continue;
        }
        const result = await ryzenadjService.applyProfile(scenario.profileId, sensitiveAuth);
        if (result.success) this.showSuccess(`Applied scenario profile ${scenario.profileId}`);
        else this.showError(result.error || 'RyzenAdj failed');
        await this.delay(1200);
        continue;
      }

      if (['active', 'passive', 'guided'].includes(answer) || answer === 'p') {
        const mode = answer === 'p'
          ? (await this.ask(`${dim}Mode (active/passive/guided): ${reset}`)).trim().toLowerCase()
          : answer;
        if (['active', 'passive', 'guided'].includes(mode)) {
          const auth = await sensitiveAuth.authenticateFresh();
          if (!auth.ok) {
            this.showWarning('Authentication cancelled');
            await this.delay(800);
            continue;
          }
          const result = await applyKernelParam('amd_pstate', mode, sensitiveAuth);
          if (result.success) this.showSuccess(`amd_pstate=${mode} queued — reboot required`);
          else this.showError(result.stderr || 'grubby failed');
          await this.delay(1200);
        }
        continue;
      }

      if (['auto', 'low', 'high'].includes(answer) || answer === 'd') {
        const level = answer === 'd'
          ? (await this.ask(`${dim}DPM level (auto/low/high): ${reset}`)).trim().toLowerCase()
          : answer;
        const card = gpu[0]?.card;
        if (card && ['auto', 'low', 'high'].includes(level)) {
          const auth = await sensitiveAuth.authenticateFresh();
          if (!auth.ok) {
            this.showWarning('Authentication cancelled');
            await this.delay(800);
            continue;
          }
          const result = await amdGpuTuning.setPowerDpmLevel(card, level, { authSession: sensitiveAuth });
          if (result.success) this.showSuccess(`Set ${card} DPM to ${level}`);
          else this.showError(result.error || 'DPM write failed');
          await this.delay(1200);
        }
        continue;
      }

      if (answer === 't') {
        try {
          const result = await benchmarkService.runQuickSuite('amd-tui');
          if (result.available) {
            const cmp = result.comparison;
            const delta = cmp?.deltaPct != null ? ` (${cmp.deltaPct >= 0 ? '+' : ''}${cmp.deltaPct.toFixed(1)}%)` : '';
            this.showSuccess(`stress-ng: ${result.score?.toFixed?.(0) ?? '—'} ops/s${delta}`);
          } else {
            this.showWarning(result.note || 'stress-ng unavailable');
          }
        } catch (error) {
          this.showError(`Benchmark failed: ${error.message}`);
        }
        await this.delay(1200);
        continue;
      }
    }
  }
};
