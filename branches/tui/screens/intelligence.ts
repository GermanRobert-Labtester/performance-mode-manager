// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
// TUI screen mixin: intelligence
import systemIntelligence from '../../shared/monitoring/system-intelligence-service.js';

export const showIntelligenceMixin = {
  async showIntelligence() {
    while (this.running) {
      this.clear();
      this.printHeader();
      const { bold, dim, reset } = this.theme;
      console.log(`${bold}🧠 System Intelligence${reset}`);
      console.log(`${dim}CPU/thermal, network, zram, boot diffs, and I/O scheduler guidance.${reset}\n`);
      this.showLoading('Sampling intelligence');

      let snapshot = null;
      try {
        snapshot = await systemIntelligence.getSystemIntelligence({ recordSnapshot: true });
        this.clearLoading();
      } catch (error) {
        this.clearLoading();
        this.showError(`Intelligence unavailable: ${error.message}`);
      }

      if (snapshot?.cpuThermal) {
        const cpu = snapshot.cpuThermal;
        console.log(`${bold}CPU / Thermal${reset}`);
        console.log(`  ${cpu.tempC?.toFixed?.(1) ?? '—'}°C · headroom ${cpu.headroom?.headroomC?.toFixed?.(1) ?? '—'}°C`);
        if (cpu.throttle?.throttling) {
          console.log(`  ${this.theme.warning}⚠ throttling: ${cpu.throttle.reason ?? 'yes'}${reset}`);
        }
        console.log(`  governor ${cpu.governor?.current ?? '—'} → ${cpu.governor?.recommended ?? '—'}`);
        console.log(`  EPP ${cpu.epp?.current ?? '—'} (recommended ${cpu.epp?.recommended ?? '—'})`);
      }

      if (snapshot?.network) {
        const net = snapshot.network;
        console.log(`\n${bold}Network${reset}`);
        console.log(`  gateway ${net.gateway ?? '—'}${net.gatewayRttMs != null ? ` · ${net.gatewayRttMs.toFixed(1)}ms` : ''}`);
        if (net.wifi?.signalDbm != null) {
          console.log(`  wifi ${net.wifi.iface}: ${net.wifi.signalDbm} dBm`);
        }
        for (const row of (net.dns?.ranked ?? []).slice(0, 3)) {
          console.log(`  dns ${row.label}: ${row.ok ? `${row.latencyMs?.toFixed?.(0)}ms` : 'failed'}`);
        }
        for (const hint of (net.bottleneck?.hints ?? []).slice(0, 2)) {
          console.log(`  bottleneck: ${hint}`);
        }
      }

      if (snapshot?.memory) {
        const mem = snapshot.memory;
        console.log(`\n${bold}Memory / zram${reset}`);
        if (mem.zswap?.conflict) {
          console.log(`  ${this.theme.warning}⚠ zswap + zram conflict detected${reset}`);
        }
        if (mem.pressure?.level && mem.pressure.level !== 'ok') {
          console.log(`  PSI: ${mem.pressure.level} (some ${mem.pressure.some10 ?? '—'}, full ${mem.pressure.full10 ?? '—'})`);
        }
        for (const dev of mem.zramDevices ?? []) {
          console.log(
            `  ${dev.name} ${dev.algorithm} ratio=${dev.compRatio?.toFixed?.(2) ?? '—'} saved=${dev.memorySavedBytes ?? 0}B`
          );
        }
        if (mem.vm?.zramTuning?.issues?.length) {
          console.log(`  VM tuning: ${mem.vm.swappiness}/${mem.vm.pageCluster} (recommended 180/0)`);
        }
      }

      if (snapshot?.boot?.available) {
        const timing = snapshot.boot.snapshot?.timing;
        console.log(`\n${bold}Boot${reset}`);
        console.log(`  total ${timing?.totalSec?.toFixed?.(1) ?? '—'}s · userspace ${timing?.userspaceSec?.toFixed?.(1) ?? '—'}s`);
        if (snapshot.boot.diff?.regressions?.length) {
          const top = snapshot.boot.diff.regressions[0];
          console.log(`  regression: ${top.unit} +${top.deltaSec?.toFixed?.(1) ?? '—'}s`);
        }
        for (const opt of (snapshot.boot.optimizations ?? []).slice(0, 3)) {
          console.log(`  tip: ${opt.unit} — ${opt.reason}`);
        }
        if (snapshot.boot.plot?.path) {
          console.log(`  plot: ${snapshot.boot.plot.path}`);
        }
      }

      if (snapshot?.storage) {
        console.log(`\n${bold}Storage / I/O${reset}`);
        console.log(`  fstrim.timer: ${snapshot.storage.fstrim?.healthy ? 'active' : 'inactive'}`);
        for (const dev of (snapshot.storage.suboptimalSchedulers ?? []).slice(0, 3)) {
          console.log(`  ${dev.name}: ${dev.scheduler} → ${dev.recommendation?.suggested} (${dev.deviceClass})`);
        }
        for (const sample of (snapshot.storage.ioLatency ?? []).slice(0, 3)) {
          console.log(`  ${sample.device}: util ${sample.utilPercent?.toFixed?.(1) ?? '—'}% q-lat ${sample.avgQueueLatencyMs?.toFixed?.(2) ?? '—'}ms`);
        }
      }

      console.log(`\n${dim}Commands: r refresh · Enter back${reset}`);
      const answer = (await this.ask(`${this.theme.primary}> ${reset}`)).toLowerCase();
      if (!this.running || answer === '') return;
      if (answer === 'r') continue;
    }
  }
};
