// TUI screen mixin: health
import systemHealth from '../../shared/monitoring/system-health-service.js';
import { printHealthPanels, handleHealthAction } from './health-panels.js';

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

      printHealthPanels(this, snap);

      console.log(`\n${dim}Commands: v vacuum journal · p purge coredumps · m MOTD · c clean dnf · d DoT cloudflare · r refresh · Enter back${reset}`);
      const answer = (await this.ask(`${this.theme.primary}> ${reset}`)).toLowerCase();
      if (!this.running || answer === '') return;
      await handleHealthAction(this, answer, snap);
    }
  }
};
