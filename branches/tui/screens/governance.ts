// TUI screen mixin: governance
import governance from '../../shared/monitoring/governance-service.js';
import configSnapshots from '../../shared/tuning/config-snapshot-service.js';
import { printGovernancePanels, handleGovernanceAction } from './governance-panels.js';

export const showGovernanceMixin = {
  async showGovernance() {
    while (this.running) {
      this.clear();
      this.printHeader();
      const { bold, dim, reset } = this.theme;
      console.log(`${bold}⚖ Process & Resource Governance${reset}`);
      console.log(`${dim}Impact ranking, cgroup limits, Flatpak sandboxes, audit/SELinux overhead.${reset}\n`);
      this.showLoading('Sampling governance');

      let snapshot = null;
      let snapshots = [];
      try {
        [snapshot, snapshots] = await Promise.all([
          governance.getGovernanceSnapshot(),
          configSnapshots.listSnapshots(),
        ]);
        this.clearLoading();
      } catch (error) {
        this.clearLoading();
        this.showError(`Governance unavailable: ${error.message}`);
      }

      const ranked = printGovernancePanels(this.theme, snapshot, snapshots);

      console.log(`\n${dim}Commands: <n> limit process · b benchmark · h health report · r refresh · Enter back${reset}`);
      const answer = (await this.ask(`${this.theme.primary}> ${reset}`)).toLowerCase();
      if (!this.running || answer === '') return;
      await handleGovernanceAction(this, answer, ranked);
    }
  }
};
