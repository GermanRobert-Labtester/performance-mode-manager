// TUI screen: memory management (OOM dashboard, timeline, tuning).
import linuxWide from '../../shared/monitoring/linux-wide-service.js';
import { printMemoryPanels, handleMemoryAction } from './memory-panels.js';

export const showMemoryMixin = {
  async showMemory() {
    while (this.running) {
      this.clear();
      this.printHeader();
      const { bold, dim, reset } = this.theme;
      console.log(`${bold}🧠 Memory Management${reset}`);
      console.log(`${dim}OOM score dashboard, kill timeline, swappiness and min_free_kbytes tuning.${reset}\n`);
      this.showLoading('Sampling memory');

      let mem = null;
      try {
        const snap = await linuxWide.getSnapshot();
        mem = snap?.subsystems?.memory ?? null;
        this.clearLoading();
      } catch (error) {
        this.clearLoading();
        this.showError(`Memory diagnostics unavailable: ${error.message}`);
      }

      printMemoryPanels(this.theme, mem);

      console.log(`\n${dim}Commands: p protect top PID · s apply swappiness · m min_free_kbytes · w protect pipewire · r refresh · Enter back${reset}`);
      const answer = (await this.ask(`${this.theme.primary}> ${reset}`)).toLowerCase();
      if (!this.running || answer === '') return;
      await handleMemoryAction(this, answer, mem);
    }
  },
};
