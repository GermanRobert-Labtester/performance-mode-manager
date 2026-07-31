// TUI screen mixin: intelligence
import systemIntelligence from '../../shared/monitoring/system-intelligence-service.js';
import { printIntelligencePanels } from './intelligence-panels.js';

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

      printIntelligencePanels(this, snapshot);

      console.log(`\n${dim}Commands: r refresh · Enter back${reset}`);
      const answer = (await this.ask(`${this.theme.primary}> ${reset}`)).toLowerCase();
      if (!this.running || answer === '') return;
      if (answer === 'r') continue;
    }
  }
};
