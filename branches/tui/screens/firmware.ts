// TUI screen mixin: firmware
import firmwareService from '../../shared/monitoring/firmware-service.js';
import { printFirmwareProgress, printFirmwareSnapshot } from './firmware-panels.js';
import { handleFirmwareAction } from './firmware-actions.js';

export const showFirmwareMixin = {
  async showFirmware() {
    while (this.running) {
      this.clear();
      this.printHeader();
      const { bold, dim, reset } = this.theme;
      console.log(`${bold}📦 Firmware & Platform${reset}`);
      console.log(`${dim}fwupd/LVFS, policies, OEM channel, battery, adaptive thermal.${reset}\n`);
      const progressStarted = Date.now();
      this.showLoading('Sampling firmware');

      let snapshot = null;
      try {
        snapshot = await firmwareService.getFirmwareDashboard();
        this.clearLoading();
        printFirmwareProgress(progressStarted);
      } catch (error) {
        this.clearLoading();
        this.showError(`Firmware unavailable: ${error.message}`);
      }

      const { updates } = printFirmwareSnapshot(this.theme, snapshot);

      console.log(`\n${dim}Commands: e enable refresh · s stage · p pre-validate · o post-validate · b80 battery · # apply update · r refresh · Enter back${reset}`);
      const answer = (await this.ask(`${this.theme.primary}> ${reset}`)).toLowerCase();
      if (!this.running || answer === '') return;
      await handleFirmwareAction(this, answer, updates);
    }
  }
};
