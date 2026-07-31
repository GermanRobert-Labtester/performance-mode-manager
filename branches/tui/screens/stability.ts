// TUI screen mixin: stability
import desktopStability from '../../shared/monitoring/desktop-stability-service.js';
import { printStabilityPanels, handleStabilityAction } from './stability-panels.js';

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

      printStabilityPanels(this, snap);

      console.log(`\n${dim}Commands: z zen preset · w softlockup_panic=1 · s systemd watchdog · r refresh · Enter back${reset}`);
      const answer = (await this.ask(`${this.theme.primary}> ${reset}`)).toLowerCase();
      if (!this.running || answer === '') return;
      await handleStabilityAction(this, answer);
    }
  }
};
