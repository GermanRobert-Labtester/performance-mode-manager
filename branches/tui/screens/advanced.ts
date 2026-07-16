// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
// TUI screen mixin: advanced
import { sensitiveAuth } from '../../shared/tuning/sensitive-auth.js';
import advancedTuning from '../../shared/monitoring/advanced-tuning-service.js';
import unifiedConfig from '../../shared/tuning/unified-config-service.js';
import { renderSparkline } from '../../shared/monitoring/advanced-tuning-intelligence.js';

export const showAdvancedMixin = {
  async showAdvanced() {
    while (this.running) {
      this.clear();
      this.printHeader();
      const { bold, dim, reset } = this.theme;
      const workload = unifiedConfig.getConfig().workload ?? 'desktop';
      console.log(`${bold}🔬 Advanced Tuning${reset}`);
      console.log(`${dim}Workload: ${workload} · THP, NUMA, realtime sched, modules, I/O, TCP, RPS${reset}\n`);
      this.showLoading('Sampling advanced tuning');

      let snapshot = null;
      try {
        snapshot = await advancedTuning.getAdvancedTuningSnapshot({ workload });
        this.clearLoading();
      } catch (error) {
        this.clearLoading();
        this.showError(`Advanced tuning unavailable: ${error.message}`);
      }

      if (snapshot?.realtime?.processes?.length) {
        console.log(`${bold}Realtime / audio${reset}`);
        for (const proc of snapshot.realtime.processes.slice(0, 6)) {
          const level = proc.policyName === 'SCHED_FIFO' ? 'healthy' : 'warning';
          const rec = proc.recommendation?.command ? ` → ${proc.recommendation.command}` : '';
          console.log(`  ${this.severityPrefix(level)} ${proc.comm} (pid ${proc.pid}) ${proc.policyName}${rec}`);
        }
      } else if (snapshot) {
        console.log(`${bold}Realtime / audio${reset}`);
        console.log(`  ${dim}No PipeWire/JACK/DAW processes detected${reset}`);
      }

      if (snapshot?.thp?.state) {
        const thp = snapshot.thp;
        const rec = thp.recommended ?? {};
        const level = thp.state.policy === rec.policy ? 'healthy' : 'warning';
        console.log(`\n${bold}Transparent Huge Pages${reset}`);
        console.log(`  ${this.severityPrefix(level)} policy ${thp.state.policy} · defrag ${thp.state.defragPolicy ?? '—'}`);
        console.log(`  recommended ${rec.policy ?? '—'} — ${rec.reason ?? ''}`);
      }

      if (snapshot?.numa) {
        console.log(`\n${bold}NUMA${reset}`);
        if (!snapshot.numa.relevant) {
          console.log(`  ${this.severityPrefix('info')} single-node CPU — panel hidden on Barcelo-class APUs`);
        } else {
          for (const node of (snapshot.numa.nodes ?? []).slice(0, 4)) {
            console.log(`  ${node.line ?? ''}`);
          }
        }
      }

      if (snapshot?.modules?.suggestions?.length) {
        console.log(`\n${bold}Module blacklist hints${reset}`);
        for (const row of snapshot.modules.suggestions.slice(0, 5)) {
          console.log(`  ${this.severityPrefix('suggestion')} ${row.module}: ${row.grubParam}`);
        }
      }

      if (snapshot?.blockIo?.devices?.length) {
        console.log(`\n${bold}Block I/O${reset}`);
        const spark = renderSparkline(
          (snapshot.blockIo.latency ?? []).map(s => s.avgQueueLatencyMs).filter(Number.isFinite),
          28
        );
        if (spark.trim()) console.log(`  q-lat ${spark}`);
        for (const dev of snapshot.blockIo.devices.slice(0, 4)) {
          const rec = dev.recommendation;
          console.log(`  ${dev.name} (${dev.class}) sched=${dev.scheduler ?? '—'} → ${rec?.scheduler ?? '—'}`);
        }
      }

      if (snapshot?.tcp) {
        console.log(`\n${bold}TCP congestion${reset}`);
        console.log(`  active ${snapshot.tcp.current ?? '—'}`);
        for (const row of (snapshot.tcp.ranked ?? []).slice(0, 4)) {
          const level = row.algorithm === snapshot.tcp.recommended ? 'healthy' : 'info';
          console.log(`  ${this.severityPrefix(level)} ${row.algorithm} RTT ${row.rttMs?.toFixed?.(1) ?? '—'}ms ~${row.throughputMbps ?? '—'} Mbps`);
        }
        if (snapshot.tcp.note) console.log(`  ${dim}${snapshot.tcp.note}${reset}`);
      }

      if (snapshot?.rps?.interfaces?.length) {
        console.log(`\n${bold}RPS / IRQ hints${reset}`);
        for (const iface of snapshot.rps.interfaces.slice(0, 3)) {
          console.log(`  ${iface.iface}: ${iface.recommendation?.note ?? ''}`);
        }
      }

      if (snapshot?.tiered?.hints?.length) {
        console.log(`\n${bold}Tiered storage${reset}`);
        for (const hint of snapshot.tiered.hints) {
          console.log(`  ${hint.tech}: ${hint.note}`);
        }
      }

      if (snapshot?.kernelHz) {
        const hz = snapshot.kernelHz;
        const level = hz.recommendation === 'desktop' ? 'healthy' : 'info';
        console.log(`\n${bold}Kernel HZ${reset}`);
        console.log(`  ${this.severityPrefix(level)} CONFIG_HZ ≈ ${hz.hz ?? 'unknown'} · nohz_full ${hz.nohzFull ? 'on' : 'off'}`);
      }

      console.log(`\n${dim}Commands: w workload · a apply THP · c apply TCP · r refresh · Enter back${reset}`);
      const answer = (await this.ask(`${this.theme.primary}> ${reset}`)).toLowerCase();
      if (!this.running || answer === '') return;
      if (answer === 'r') continue;
      if (answer === 'w') {
        const wl = (await this.ask('Workload (desktop/audio/realtime/database/vm/server): ')).toLowerCase();
        const valid = new Set(['desktop', 'audio', 'realtime', 'database', 'vm', 'server']);
        if (valid.has(wl)) {
          await unifiedConfig.saveConfig({ workload: wl });
          this.showSuccess(`Workload set to ${wl}`);
        } else {
          this.showWarning('Unknown workload');
        }
        await this.delay(1200);
        continue;
      }
      if (answer === 'a' && snapshot?.thp?.recommended?.policy) {
        const result = await advancedTuning.applyThpPolicy(snapshot.thp.recommended.policy, sensitiveAuth);
        if (result.success) this.showSuccess(`THP policy → ${snapshot.thp.recommended.policy}`);
        else this.showError(result.error || 'THP apply failed');
        await this.delay(1200);
        continue;
      }
      if (answer === 'c' && snapshot?.tcp?.recommended) {
        const result = await advancedTuning.applyTcpCongestion(snapshot.tcp.recommended);
        if (result.success) this.showSuccess(`TCP congestion → ${snapshot.tcp.recommended}`);
        else this.showError(result.error || 'TCP apply failed');
        await this.delay(1200);
        continue;
      }
    }
  }
};
