// TUI screen: SELinux / AppArmor MAC wizard.
import linuxWide from '../../shared/monitoring/linux-wide-service.js';
import { printSecurityPanels, handleSecurityAction } from './security-panels.js';

export const showSecurityMixin = {
  async showSecurity() {
    while (this.running) {
      this.clear();
      this.printHeader();
      const { bold, dim, reset } = this.theme;
      console.log(`${bold}🔒 Security / MAC${reset}`);
      console.log(`${dim}SELinux and AppArmor denial timeline with safe-fix ranking.${reset}\n`);
      this.showLoading('Sampling security');

      let surface = null;
      let extended = null;
      try {
        const snap = await linuxWide.getSnapshot();
        surface = snap?.surface ?? {};
        extended = snap?.subsystems?.security?.extended ?? null;
        this.clearLoading();
      } catch (error) {
        this.clearLoading();
        this.showError(`Security diagnostics unavailable: ${error.message}`);
      }

      printSecurityPanels(this.theme, surface, extended);

      console.log(`\n${dim}Commands: 1-6 apply ranked fix · r refresh · Enter back${reset}`);
      const answer = (await this.ask(`${this.theme.primary}> ${reset}`)).toLowerCase();
      if (!this.running || answer === '') return;
      await handleSecurityAction(this, answer, surface);
    }
  },
};
