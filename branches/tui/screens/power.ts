// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
// TUI screen mixin: power
import monitor from '../../shared/monitoring/monitor-service.js';
import { powertop, isRunningAsRoot } from '../../shared/monitoring/powertop-service.js';

export const showPowerMixin = {
  async showPower() {
    while (this.running) {
      this.clear();
      this.printHeader();
      const { bold, dim, reset } = this.theme;

      console.log(`${bold}🔋 Per-Process Power${reset}`);
      console.log(`${dim}Estimated CPU/GPU power draw per process (proportional share, not true metering).${reset}\n`);
      this.showLoading('Sampling CPU/GPU power');

      let entries = [];
      let powertopEstimates = { available: false, byName: {} };
      try {
        entries = await monitor.getProcessPower();
        if (isRunningAsRoot()) {
          await powertop.refresh();
          powertopEstimates = powertop.getProcessEstimates();
        }
        this.clearLoading();
      } catch (error) {
        this.clearLoading();
        this.showError(`Failed to sample process power: ${error.message}`);
      }

      if (entries.length === 0) {
        console.log(`${dim}No active CPU/GPU consumers detected.${reset}`);
      } else {
        entries.slice(0, 15).forEach((entry, idx) => {
          const gpuLabel = entry.estGpuPowerW == null ? 'n/a' : `${entry.estGpuPowerW.toFixed(1)}W`;
          const powertopWatts = powertopEstimates.available
            ? powertopEstimates.byName[entry.name?.toLowerCase()]
            : undefined;
          const powertopLabel = powertopWatts != null ? ` ${dim}(powertop: ${powertopWatts.toFixed(2)}W)${reset}` : '';
          console.log(
            `${String(idx + 1).padStart(2)}. ${entry.name.substring(0, 20).padEnd(20)} ` +
            `${dim}CPU${reset} ${entry.cpuPercent.toFixed(1).padStart(5)}%  ` +
            `${dim}Est.${reset} ${entry.estCpuPowerW.toFixed(1)}W  ` +
            `${dim}GPU${reset} ${entry.gpuPercent.toFixed(1).padStart(5)}%  ` +
            `${dim}Est.${reset} ${gpuLabel}${powertopLabel}`
          );
        });
      }

      console.log(`\n${dim}Commands: r refresh · Enter back${reset}`);
      const answer = (await this.ask(`${this.theme.primary}> ${reset}`)).toLowerCase();
      if (!this.running || answer === '') return;
      if (answer === 'r') continue;
    }
  }
};
