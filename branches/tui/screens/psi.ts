// TUI screen mixin: psi
import psiService from '../../shared/monitoring/psi-service.js';
import { printPsiPanels, handlePsiAction } from './psi-panels.js';

export const showPsiMixin = {
  async showPsi() {
    while (this.running) {
      this.clear();
      this.printHeader();
      const { bold, dim, reset } = this.theme;
      console.log(`${bold}📊 PSI — Pressure Stall Information${reset}`);
      console.log(`${dim}CPU/memory/I/O stall %, slices, Flatpak, triggers, kernel correlation.${reset}\n`);
      this.showLoading('Sampling PSI');

      let snap = null;
      try {
        snap = await psiService.getPsiSnapshot();
        this.clearLoading();
      } catch (error) {
        this.clearLoading();
        this.showError(`PSI unavailable: ${error.message}`);
      }

      printPsiPanels(this, snap);

      console.log(`\n${dim}Commands: b baseline · d drop caches · o oomd kill · r refresh · Enter back${reset}`);
      const answer = (await this.ask(`${this.theme.primary}> ${reset}`)).toLowerCase();
      if (!this.running || answer === '') return;
      await handlePsiAction(this, answer);
    }
  }
};
