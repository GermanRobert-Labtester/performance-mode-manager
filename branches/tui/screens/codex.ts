// TUI screen: Codex deep diagnostics hub
import codexDiagnostics from '../../shared/codex/codex-diagnostics-service.js';
import { printCodexPanels, handleCodexAction } from './codex-panels.js';

export const showCodexMixin = {
  async showCodex() {
    while (this.running) {
      this.clear();
      this.printHeader();
      const { bold, dim, reset } = this.theme;
      console.log(`${bold}🔬 Codex Deep Diagnostics${reset}`);
      console.log(`${dim}Sensors, limits, drift, crashes, PMU, timers, network, plugins.${reset}\n`);
      this.showLoading('Sampling diagnostics');

      let snap = null;
      try {
        snap = await codexDiagnostics.getCodexSnapshot();
        this.clearLoading();
      } catch (error) {
        this.clearLoading();
        this.showError(`Codex diagnostics unavailable: ${error.message}`);
      }

      printCodexPanels(this.theme, snap);

      console.log(`\n${dim}[r] refresh  [b] baseline  [p] plugins  [t] bpftrace  [q] back${reset}`);
      const choice = String(await this.ask('> ') ?? '').toLowerCase();
      const cont = await handleCodexAction(
        this,
        choice,
        snap,
        () => codexDiagnostics.saveSysctlBaseline() as Promise<{ saved: number }>,
      );
      if (!cont) return;
    }
  },
};
